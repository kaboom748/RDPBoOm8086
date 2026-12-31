'use strict';
// Synthetic Ethernet peer. All protocol routines, including IP and TCP
// checksums, execute in the linked 8086 guest. The optional idle path
// models vector lookup and packet transmission in the same private CPU.
// No serial port, socket or host adapter.
const assert=require('node:assert/strict');
const {CPU}=require('../lab/cpu');
const {build}=require('./build-keys');
const ours=Buffer.from([192,0,2,92]),peer=Buffer.from([192,0,2,93]);
const oursMac=Buffer.from([2,14,96,1,8,9]),peerMac=Buffer.from([2,15,3,4,5,6]);
const port=46463,images=new Map();
const upgrade=Buffer.from(['GET /live HTTP/1.1','Host: 192.0.2.92:8086','Connection: Upgrade',
  'Upgrade: websocket','Origin: null','Sec-WebSocket-Version: 13',
  'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==','',''].join('\r\n'));
const answer=Buffer.from(['HTTP/1.1 101 Switching Protocols','Upgrade: websocket',
  'Connection: Upgrade','Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=','',''].join('\r\n'));
const add=(a,b)=>(a+b)>>>0;
function checksum(buf){
  let sum=0;
  for(let i=0;i<buf.length;i+=2)sum+=buf[i]*256+(buf[i+1]||0);
  while(sum>65535)sum=(sum&65535)+(sum>>>16);
  return (~sum)&65535;
}
const pseudo=(a,b,s)=>Buffer.concat([a,b,Buffer.from([0,6,s.length>>>8,s.length&255]),s]);
// Optional synthetic master PIC. Status checks must select ISR, read it
// with IRQs masked and put IRR back, including when another IRQ is busy.
function statusPIC(cpu){
  const pic={isr:0,phase:0,checks:0},{input,out}=cpu.bios;
  cpu.bios.out=(p,n,c)=>{
    if(p!==0x20)return out(p,n,c);
    assert.equal(c.flags&512,0);
    if(pic.phase===0){assert.equal(n,11);pic.phase=1}
    else{assert.equal(n,10);assert.equal(pic.phase,2);pic.phase=0;pic.checks++}
  };
  cpu.bios.input=(p,c)=>{
    if(p!==0x20)return input(p,c);
    assert.equal(c.flags&512,0);assert.equal(pic.phase,1);
    pic.phase=2;return pic.isr;
  };
  return pic;
}
function fixture(lean=true,options={}){
  if(!options.guest&&!images.has(lean))images.set(lean,build(true,true,lean,true,true).guest);
  const {symbols,bytes}=options.guest??images.get(lean),devices=options.devices;
  const pos=k=>{const v=symbols.get(k);assert.ok(Number.isInteger(v),'Missing '+k);return v};
  const unexpected=()=>assert.fail('Unexpected device access');
  const service=!!options.service;
  const foreground=!!options.foreground;
  const clockOnly=service&&!foreground&&symbols.has('clockOnly');
  const entry=foreground?'ltPoll':clockOnly?'lanPump':'lanIdle';
  let application=null,polls=0;
  function interrupt(n,c){
    if(foreground){
      assert.notEqual(n,0x21,'DOS service during foreground poll');
      if(n===0x16&&c.ss===0x5800){
        assert.ok(application&&!application.chained,'Broken INT 16h chain');
        application.chained=true;
        const expected=application.caller.slice();
        expected[4]-=6;expected[9]=0xf000;expected[12]=0x1058;
        assert.deepEqual(c.r,expected,'Changed arguments to original BIOS handler');
        const key=devices.status(c.ah);
        c.ax=key??0x5aa5;c.flags=(c.flags&~0x8d5)|(key===undefined?0x44:0x895);
        application.caller[0]=c.ax;application.caller[13]=c.flags;
        return;
      }
    }
    if(service&&n===0x21&&c.ax===0x3560){c.es=0xf000;c.bx=0x1180;return}
    if(service&&n===0x60){capture();return}
    if(devices&&(n===0x10||n===0x16||n===0x33))return devices.interrupt(n,c);
    unexpected();
  }
  const cpu=new CPU({interrupt,input:devices?.input??unexpected,out:devices?.out??unexpected});
  const seg=0x2400,base=seg*16,mem=cpu.mem.subarray(base,base+65536);
  const store=pos('tcpStore'),scratch=pos('lanBuf'),resume=pos(options.fixed?'leaseEnd':'pingEnd');
  const compact=symbols.has('pfArena')&&!symbols.has('tcpEmit');
  const storeEnd=symbols.has('kvmStoreEnd')?pos('kvmStoreEnd'):store+1536;
  const buf=mem.subarray(scratch,pos('pingEnd')-(compact?768:0)),tx=pos('lanCall');
  // Static IP reclaims the DHCP code for its stack. DHCP leaves the stack
  // immediately after the retained TCP buffer, with no scratch space between.
  const runEnd=symbols.has('kvmRunEnd')?pos('kvmRunEnd'):storeEnd;
  const oldTop=runEnd+(options.fixed||options.bootStack?0:768);
  const top=oldTop+(symbols.has('ovWorkspace')&&!symbols.has('pfArena')?848:0);
  const sp=options.bootStack?pos('idleStackTop'):options.fixed?resume:oldTop;
  const get=k=>mem[pos(k)],set=(k,v)=>{mem[pos(k)]=v};
  const word=(k,v)=>mem.writeUInt16LE(v,pos(k));
  const long=(k,v)=>mem.writeUInt32LE(v>>>0,pos(k));
  const replies=[],frames=[];
  let now=(options.now??options.clock??1)>>>0,seq=(options.seq??0xfffffff7)>>>0,ack=0,depth=0;
  // A blocking local prompt can span many simulated timer ticks inside
  // the same idle visit. Keep its clock and the peer's clock in sync.
  function elapse(n=1){now=add(now,n);long('lanTicks',now);return now}
  if(devices?.watch)cpu.watch=(c,pc)=>devices.watch(c,pc,elapse);
  mem.fill(0xcc);bytes.copy(mem,0,0,store);mem.fill(0xa5,store,storeEnd);
  if(options.bootStack){
    // Simulated FULL /AUTO after INIT. Destroy the legacy serial, log
    // and banner bytes before the first visit. The private stack is the
    // only owner left there, even while a UART interrupt is executing.
    assert.ok(!options.fixed&&!compact);
    assert.equal(get('enableLog'),0);assert.equal(get('pendingKB'),0);
    set('trMode',1);
    const first=pos('serialReady'),floor=sp-768;
    assert.ok(first<=floor&&sp<=pos('tryIP'));
    mem.fill(0xcc,first,sp);
    const begin=base+first,end=base+sp,rd=cpu.rd.bind(cpu),wr=cpu.wr.bind(cpu),watch=cpu.watch;
    function access(a,w){
      if(a>=end||a+w<=begin)return;
      assert.equal(cpu.ss,seg,'Non-stack access to retired boot bytes');
      assert.ok(cpu.sp>=floor&&a>=base+cpu.sp&&a+w<=end,'Access outside the live stack');
      depth=Math.max(depth,sp-cpu.sp);
    }
    cpu.rd=(a,w=2)=>{access(a,w);return rd(a,w)};
    cpu.wr=(a,x,w=2)=>{access(a,w);wr(a,x,w)};
    cpu.watch=(c,pc)=>{
      assert.ok(pc<begin||pc>=end,'Execution in overwritten boot code');
      if(watch)watch(c,pc);
    };
  }
  if(options.fixed)mem.fill(0xcc,pos('pingEnd'),sp);
  mem.fill(0xa7,sp-768,sp);buf.fill(0xc7);buf.writeUInt16LE(0xa55a,buf.length-2);
  mem.set(ours,pos('lanIP'));mem.set(oursMac,pos('lanMAC'));
  set('lanOwner',2);set('lanWeb',1);set('idleLock',1);set('lanSlot',3);
  word('residentCount',top);word('lanStackTop',sp);word('driverSeg',seg);
  if(symbols.has('ovWorkspace')&&!symbols.has('pfArena'))word('ovWorkspace',oldTop);
  if(symbols.has('tcpNonce'))word('tcpNonce',options.nonce??0);long('lanTicks',now);
  if(!options.fixed){set('leaseState',6);long('leaseTick',now);long('leaseLimit',0x7fffffff)}
  if(options.bootStack){set('leasePhase',1);long('leaseNext',0x40000000)}
  if(service){
    set('idleLock',0);set('lanSlot',0);word('lanHandleIP',0x1202);
    if(!compact)word('packetEntry',pos('packetTable'));long('lanVector',0xf0001180);
    cpu.wr(0x28*4,pos('lanIdle'));cpu.wr(0x28*4+2,seg);
    long('idleOld',0xe0000230);cpu.mem[0xe0230]=0xcf; // Previous handler, IRET.
  }
  const pic=foreground?statusPIC(cpu):undefined;
  if(foreground){
    assert.ok(service&&devices?.status);
    long('ltOld',cpu.mem.readUInt32LE(0x58));long('ltDos',0x52000032);
    word('ltWhen',now&65535);
    cpu.mem.writeUInt32LE(seg*65536+pos('ltPoll'),0x58);
  }
  cpu.ds=cpu.cs=cpu.es=cpu.ss=seg;cpu.sp=sp;cpu.flags=0xf202;
  const guard=Buffer.alloc(65536-top,0xcc),unused=Buffer.alloc(768,0xa7);
  function capture(){
    assert.equal(cpu.ax,0x0400);assert.equal(cpu.ds,seg);assert.equal(cpu.si,scratch);
    assert.ok(cpu.cx>=60&&cpu.cx<=1514);
    const frame=Buffer.from(buf.subarray(0,cpu.cx)),n=frame.readUInt16BE(16);
    assert.deepEqual(frame.subarray(0,6),peerMac);assert.deepEqual(frame.subarray(6,12),oursMac);
    assert.equal(frame.readUInt16BE(12),0x800);
    assert.equal(frame[14],0x45);assert.equal(frame[23],6);
    assert.ok(n>=40&&n<=1500);assert.equal(frame.length,Math.max(60,n+14));
    assert.equal(checksum(frame.subarray(14,34)),0,'IPv4 checksum');
    assert.deepEqual(frame.subarray(26,30),ours);assert.deepEqual(frame.subarray(30,34),peer);
    assert.ok(frame.subarray(14+n).every(b=>b===0),'Ethernet padding');
    const s=frame.subarray(34,14+n);
    assert.equal(checksum(pseudo(ours,peer,s)),0,'TCP checksum');
    assert.equal(s.readUInt16BE(0),8086);assert.equal(s.readUInt16BE(2),port);
    assert.equal(s[12],0x50);assert.equal(s.readUInt16BE(18),0);
    frames.push(frame);
    replies.push({seq:s.readUInt32BE(4),ack:s.readUInt32BE(8),flags:s[13],win:s.readUInt16BE(14),payload:s.subarray(20)});
    cpu.flag(1,false);
  }
  function step(label){
    assert.ok(cpu.sp<=sp&&cpu.sp>=sp-768,'Stack bounds at '+label);
    if(cpu.ss===seg)depth=Math.max(depth,sp-cpu.sp);
    else assert.ok(service&&cpu.ss===0x5800,'Unexpected stack segment');
    if(cpu.cs===seg){
      assert.ok(cpu.ip<store&&(cpu.ip<scratch||cpu.ip>=resume),'Guest bounds at '+label);
      if(foreground){
        assert.notEqual(cpu.ip,pos('lanIdle'),'INT 28h entered during foreground poll');
        if(cpu.ip===pos('lanVisit')){
          assert.ok(application&&!application.visited,'Nested foreground service');
          application.visited=true;
        }
      }
      if(!service&&cpu.ip===tx){capture();cpu.ip=cpu.pop();return}
    }else{
      const device=devices&&(cpu.pc===0xf1040||cpu.pc===0xf1058||cpu.pc===0xf10cc);
      assert.ok(service&&(cpu.pc===0xf1084||cpu.pc===0xf1180||cpu.pc===0xe0230||device),'Unexpected handler');
    }
    cpu.step();
  }
  let irqStep;
  function setTimer(handler){irqStep=handler}
  function call(label){
    const count=replies.length,end=cpu.steps+(devices?2500000:250000);
    if(irqStep&&label===entry)return irqStep();
    if(foreground&&label==='ltPoll'){
      // Alternate regular/enhanced availability checks from another segment.
      // Keep the normal packet callback, private stack and canaries in force.
      const saved=cpu.r.slice(),lock=get('idleLock');
      const fn=(polls++&1)?0x11:1;
      cpu.r.set([fn*256+0xd2,0x2211,0x4312,0x5899,sp,0x7531,0x1357,0x2345,
        0x6100,0x3300,0x5800,0x4400,0x1610,0xf6d7]);
      const caller=cpu.r.slice();
      application={caller,visited:false,chained:false};
      cpu.int(0x16);
      while(cpu.cs!==caller[9]||cpu.ip!==caller[12]){
        assert.ok(cpu.steps<end,'Guest timeout during foreground poll');
        if(cpu.ss===0x5800)assert.ok(cpu.sp>=sp-64,'Application stack exhausted');
        step(label);
      }
      assert.ok(application.chained);assert.deepEqual(cpu.r,caller,'Wrong INT 16h return');
      assert.equal(get('idleLock'),lock);assert.equal(pic.phase,0);
      assert.equal(cpu.isr[0x21],0);assert.equal(cpu.isr[0x28],0);
      cpu.r.set(saved);application=null;
    }else if(clockOnly&&label==='lanPump'){
      // A normal visit on the clock-driven guest is a near call. Keep
      // the caller's stack separate from the resident callback stack.
      const saved=cpu.r.slice(),lock=get('idleLock'),idle=cpu.isr[0x28],dos=cpu.isr[0x21];
      cpu.ss=0x5800;cpu.sp=sp;cpu.cs=cpu.ds=cpu.es=seg;
      cpu.flags=0xf6d7;cpu.ip=0xffff;
      const caller=cpu.r.slice();
      cpu.push(cpu.ip);cpu.ip=pos(label);
      while(cpu.ip!==0xffff){
        assert.ok(cpu.steps<end,'Guest timeout during clock service');
        if(cpu.ss===0x5800)assert.ok(cpu.sp>=sp-64,'Interrupted stack exhausted');
        step(label);
      }
      assert.deepEqual(cpu.r,caller,'Changed interrupted registers or flags');
      assert.equal(get('idleLock'),lock);
      assert.equal(cpu.isr[0x28],idle);assert.equal(cpu.isr[0x21],dos);
      cpu.r.set(saved);
    }else if(service&&label==='lanIdle'){
      // Start on a separate foreground stack with DF set. Check every
      // register after the previous INT 28h handler returns to the caller.
      const saved=cpu.r.slice();
      cpu.ss=0x5800;cpu.ds=0x4400;cpu.es=0x6100;cpu.flags=0xf6d7;
      cpu.cs=0x3300;cpu.ip=0x1610;
      const caller=cpu.r.slice();
      cpu.int(0x28);
      while(cpu.cs!==caller[9]||cpu.ip!==caller[12]){
        assert.ok(cpu.steps<end,'Guest timeout during idle');
        step(label);
      }
      assert.deepEqual(cpu.r,caller);
      cpu.r.set(saved);
    }else{
      cpu.ip=pos(label);cpu.push(0xffff);
      while(cpu.ip!==0xffff){
        assert.ok(cpu.steps<end,'Guest timeout at '+label);
        step(label);
      }
    }
    assert.equal(cpu.sp,sp);assert.equal(cpu.ds,seg);assert.equal(cpu.es,seg);
    assert.equal(cpu.flags&0x400,0);assert.equal(buf.readUInt16LE(1514),0xa55a);
    assert.ok(mem.subarray(sp-768,sp-depth).equals(unused.subarray(depth)),'Write into unused stack');
    assert.ok(mem.subarray(top).equals(guard),'Write past resident end');
    assert.ok(replies.length-count<=1,'More than one segment per routine');
    return replies[count];
  }
  // A synthetic driver first requests the receive buffer, then confirms
  // completion. The callback, including all lock decisions, is guest code.
  function receive(stage,length){
    assert.ok(service);
    const saved=cpu.r.slice(),end=cpu.steps+64;
    cpu.ax=stage;cpu.bx=0x1202;cpu.cx=length;cpu.es=0x7777;cpu.di=0x9999;
    cpu.push(cpu.cs);cpu.push(cpu.ip);cpu.cs=seg;cpu.ip=pos('lanReceive');
    do{
      assert.ok(cpu.steps<end,'Receive callback timeout');
      step('lanReceive');
    }while(cpu.cs!==saved[9]||cpu.ip!==saved[12]);
    assert.equal(cpu.sp,saved[4]);assert.equal(cpu.flags,saved[13]);
    const accepted=stage===0?cpu.es===seg:get('lanSlot')===2;
    if(stage===0){assert.equal(cpu.es,accepted?seg:0);assert.equal(cpu.di,accepted?scratch:0)}
    cpu.r.set(saved);
    return accepted;
  }
  // Raw packets do not move either client counter. client() consumes
  // outgoing data, advance() accepts a response before the next ACK.
  function send(o={}){
    const data=Buffer.from(o.payload??''),extra=o.extra??o.options??0;
    assert.ok(Number.isInteger(extra)&&extra>=0&&extra<=40&&extra%4===0);
    const len=40+extra+data.length;
    assert.ok(len<=1500);
    const ip=Buffer.from(o.ip??peer),mac=Buffer.from(o.mac??peerMac);
    assert.equal(ip.length,4);assert.equal(mac.length,6);
    const size=Math.max(60,14+len);
    if(service)assert.ok(receive(0,size),'Receive buffer busy');
    buf.fill(0,0,service?size:1514);
    buf.set(oursMac);buf.set(mac,6);buf.writeUInt16BE(0x800,12);
    buf[14]=0x45;buf.writeUInt16BE(o.ipSize??len,16);buf[22]=64;buf[23]=6;
    buf.set(ip,26);buf.set(ours,30);
    buf.writeUInt16BE(checksum(buf.subarray(14,34)),24);
    if(o.badIP)buf[24]^=1;
    const s=buf.subarray(34,14+len);
    s.writeUInt16BE(o.port??port);s.writeUInt16BE(o.dest??8086,2);
    s.writeUInt32BE((o.seq??seq)>>>0,4);s.writeUInt32BE((o.ack??ack)>>>0,8);
    s[12]=o.dataOffset??(20+extra)*4;s[13]=o.flags??0x10;s.writeUInt16BE(o.win??64240,14);
    s.fill(1,20,20+extra);if(o.synOpts)s.set(o.synOpts,20);data.copy(s,20+extra);
    s.writeUInt16BE(checksum(pseudo(ip,ours,s)),16);
    if(o.bad)s[17]^=1;
    if(service){assert.ok(receive(1,size));return call(entry)}
    word('lanCount',size);
    word('pktGot',(mem.readUInt16LE(pos('pktGot'))+1)&65535);
    return call('processFrame');
  }
  function start(){
    ack=0;
    const synOpts=options.synOptions??(options.mss?Buffer.from([2,4,options.mss>>8,options.mss&255]):Buffer.alloc(0));
    const syn=send({flags:2,synOpts,extra:synOpts.length});
    seq=add(seq,1);assert.ok(syn);assert.equal(syn.flags,0x12);
    assert.equal(syn.ack,seq);assert.equal(syn.payload.length,0);ack=add(syn.seq,1);
    return syn;
  }
  function open(){
    start();assert.equal(send(),undefined);assert.equal(get('tcpState'),2);
  }
  function client(payload,flags=0x18){
    const data=Buffer.from(payload),r=send({payload:data,flags});
    seq=add(seq,data.length+(flags&1));
    if(r){assert.equal(r.ack,seq);assert.equal(r.seq,ack)}
    return r;
  }
  function advance(r){
    assert.equal(r.ack,seq);assert.equal(r.seq,ack);
    ack=add(ack,r.payload.length+(r.flags&1));
  }
  function live(){
    assert.equal(get('tcpState'),0);
    open();
    const r=client(upgrade);
    assert.ok(r);assert.equal(r.flags,0x18);assert.equal(get('tcpState'),5);
    assert.deepEqual(r.payload.subarray(0,answer.length),answer);
    assert.equal(r.payload.length,answer.length+109+33);
    assert.equal(r.payload.readUInt16BE(answer.length),0x816b);
    assert.equal(r.payload.readUInt16BE(answer.length+109),0x811f);
    assert.equal(r.payload.subarray(-31,-25).toString(),'@LV06|');
    advance(r);assert.equal(send(),undefined);assert.equal(get('tcpState'),6);
    return r;
  }
  function tick(n=0){
    elapse(n);
    if(service)return call(entry);
    buf.fill(0xd1,0,1514);
    return call('tcpPoll');
  }
  return {cpu,mem,pos,pic,setTimer,call,send,client,start,open,live,advance,tick,elapse,receive,replies,frames,
    get state(){return get('tcpState')},get now(){return now},get ack(){return ack},get seq(){return seq},
    get goal(){return mem.readUInt32BE(pos('tcpGoal'))},observeStack(n){assert.ok(n>=0&&n<=768);depth=Math.max(n,depth)},get peak(){return depth}};
}
module.exports={fixture,statusPIC};
