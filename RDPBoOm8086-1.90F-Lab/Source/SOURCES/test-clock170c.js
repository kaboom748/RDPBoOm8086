'use strict';
// Synthetic IRQ0, master PIC, packet driver and DOS caller. All LAN
// traffic remains inside the emulated 8086. No real devices or keys.
const assert=require('node:assert/strict');
const {viewFixture,key,request,textFrame,collect}=require('./view-test-peer');
const guest=require('./source/assemble')('%include "VIEW170E.ASM"');
let ticks=0,tx=0,peak=0,caller=0,updates=0,echo=0,arp=0,dispatch=0,nested=0,waits=0;
const peer=Buffer.from([2,15,3,4,5,6]),local=Buffer.from([2,14,96,1,8,9]);
const ip=Buffer.from([192,0,2,92]),remote=Buffer.from([192,0,2,93]);
function sum(b){let s=0;for(let i=0;i<b.length;i+=2)s+=b[i]*256+(b[i+1]||0);while(s>65535)s=(s&65535)+(s>>>16);return 65535-s}
function frame(isArp,id){
 const b=Buffer.alloc(60);
 if(isArp){
   b.fill(255,0,6);b.set([...peer,8,6,0,1,8,0,6,4,0,1,...peer,...remote,0,0,0,0,0,0,...ip],6)
 }else{
   b.set([...local,...peer,8,0,0x45,0,0,31,0,0,0,0,64,1,0,0,...remote,...ip,8,0,0,0,65,65,id>>8,id&255,97,98,99]);
   b.writeUInt16BE(sum(b.subarray(14,34)),24);b.writeUInt16BE(sum(b.subarray(34,45)),36);
 }
 return b;
}
function wire(v){
 const {f,get,ram,stats}=v,{mem,pos,cpu}=f,seg=cpu.cs,sp=mem.readUInt16LE(pos('lanStackTop'));
 const tail=mem.readUInt16LE(pos('residentCount')),guard=Buffer.from(mem.subarray(tail));
 const prior=0xe0290,oldWatch=cpu.watch,oldIO=cpu.bios.interrupt,oldIn=cpu.bios.input,oldOut=cpu.bios.out;
 const no=new Set(['lanIdle','ltIndicate','ltPoll','rkPoll','rmPoll','vtSame','vtPrepare','popRun','vwPrompt','benchVisit'].map(pos));
 ram.set([0xcd,0x1c,0x50,0xb0,0x20,0xe6,0x20,0x58,0xcf],prior);
 ram.writeUInt32LE(seg*65536+pos('ltTick'),8*4);
 ram.writeUInt32LE(seg*65536+pos('lanTimer'),0x1c*4);
 mem.writeUInt32LE(0xe0000290,pos('ltPrior'));
 mem.writeUInt32LE(0xe0000230,pos('lanPriorTimer'));ram[0xe0230]=0xcf;
 let depth=0,record,ports,mask,frames=[],again=false;
 function fire(m=0,advance=true,reenter=false){
   const saved=cpu.r.slice(),isr=cpu.isr.slice(),issued=f.replies.length,base=cpu.steps;
   const before=frames.length,now=f.now,lock=get('idleLock'),busy=get('driverBusy');
   const snap={record,ports,mask,again};depth++;ports=[];mask=m;again=reenter;
   mem.writeUInt32LE(advance?0xe0000290:0xe0000292,pos('ltPrior'));
   if(depth===1)cpu.r.set([0xabcd,0x3433,0xbeef,0x512a,0x3f0,0xae01,0xecc2,0x1e11,0x7413,0x3400,0x5800,0x1214,0x4567,0xf6d7]);
   const orig=cpu.r.slice();record=orig;
   cpu.int(8);
   while(cpu.cs!==orig[9]||cpu.ip!==orig[12]){
     assert.ok(cpu.steps-base<800000,'IRQ0 timeout');
     if(cpu.ss===seg&&cpu.sp>0x400){assert.ok(cpu.sp>=sp-768&&cpu.sp<=sp);f.observeStack(sp-cpu.sp);peak=Math.max(peak,sp-cpu.sp)}
     else if(cpu.ss===seg||cpu.sp>0x400){assert.equal(cpu.flags&512,0,'Stack switch with IF set')}else{assert.equal(cpu.ss,0x5800);caller=Math.max(caller,0x3f0-cpu.sp);assert.ok(caller<=64)}
     cpu.step();
   }
   assert.deepEqual(cpu.r,orig,'IRQ0 must preserve registers and flags');
   assert.equal(get('idleLock'),lock);assert.equal(get('driverBusy'),busy);
   assert.deepEqual(mem.subarray(tail),guard,'Memory above resident stack');assert.ok(mem.subarray(sp-768,sp-f.peak).every(x=>x===0xa7));
   assert.equal(ports[0],32,'Previous IRQ0 handler must issue EOI first');
   if(ports.length>1)assert.deepEqual(ports,[32,11,'ISR',10]);
   for(const n of [0x10,0x12,0x14,0x16,0x21,0x28,0x33])assert.equal(cpu.isr[n],isr[n],'Unexpected INT '+n.toString(16));
   assert.ok(frames.length-before<=1);assert.ok(f.replies.length-issued<=1);
   if(advance)f.elapse(1);
   assert.equal(mem.readUInt32LE(pos('lanTicks')),f.now);
   ({record,ports,mask,again}=snap);depth--;ticks++;
   cpu.r.set(saved);
   return f.replies[issued];
 }
 cpu.watch=(c,pc)=>{
   if(depth&&c.cs===seg){
     assert.ok(!no.has(c.ip),'Foreground service on IRQ0 '+c.ip);
     assert.ok(c.ip<pos('tcpStore')&&(c.ip<pos('lanBuf')||c.ip>=pos(get('leaseState')?'pingEnd':'leaseEnd')));
     if(c.ip===pos('serviceLAN')){assert.equal(get('ltIRQ'),1);assert.equal(get('idleLock'),1);assert.equal(mask,0);dispatch++}
     if(c.ip===pos('lanSend')&&again){again=false;fire();nested++}
   }
   if(oldWatch)oldWatch(c,pc);
 };
 cpu.bios.out=(p,b,c)=>{
   if(!depth)return oldOut(p,b,c);
   assert.equal(p,32);assert.equal(c.flags&512,0);
   if(!ports.length)assert.equal(c.cs,0xe000);ports.push(b)
 };
 cpu.bios.input=(p,c)=>{
   if(!depth)return oldIn(p,c);
   assert.equal(p,32);assert.equal(c.flags&512,0);assert.deepEqual(ports,[32,11]);ports.push('ISR');return mask
 };
 cpu.bios.interrupt=(n,c)=>{
   if(!depth)return oldIO(n,c);
   assert.equal(n,0x60);assert.equal(c.ax,0x400);assert.equal(get('idleLock'),1);assert.equal(get('ltIRQ'),1);
   const b=Buffer.from(mem.subarray(c.si,c.si+c.cx));frames.push(b);tx++;
   if(b[13]===0&&b[23]===6)return oldIO(n,c);
   c.flag(1,false)
 };
 function queue(b){assert.ok(f.receive(0,b.length));mem.set(b,pos('lanBuf'));assert.ok(f.receive(1,b.length));assert.equal(get('lanSlot'),2)}
 function verify(isArp,id,delay=false){
   const before=frames.length,p=frame(isArp,id);queue(p);
   if(delay){
     for(const m of [1,2,4,8,16,32,64,128,255])fire(m);
     for(const k of ['idleLock','driverBusy']){mem[pos(k)]=1;fire();mem[pos(k)]=0}
     mem[pos('lanSlot')]=1;fire();mem[pos('lanSlot')]=2;
     fire(0,false);assert.equal(get('lanSlot'),2);assert.equal(frames.length,before);
   }
   fire(0,true,delay);assert.equal(frames.length,before+1);assert.equal(get('lanSlot'),0);
   const b=frames.at(-1);assert.deepEqual(b.subarray(0,6),peer);
   if(isArp){assert.equal(b.readUInt16BE(20),2);arp++}
   else{assert.equal(b[34],0);assert.equal(sum(b.subarray(14,34)),0);assert.equal(sum(b.subarray(34,45)),0);assert.deepEqual(b.subarray(38,45),p.subarray(38,45));echo++}
 }
 f.setTimer(()=>fire());
 return {fire,frames,queue,verify,foreground:()=>f.setTimer(null),timer:()=>f.setTimer(()=>fire())}
}
module.exports={wire};
if(require.main===module){
for(const fixed of [false,true]){
 const create=(o={})=>viewFixture({guest,fixed,lean:false,route:'text',keyStore:0,mouse:{},now:0xffffffe0,...o});
 {
   const v=create(),{f,get,stats}=v,w=wire(v);
   assert.equal(f.mem.readUInt32LE(f.pos('ltDos')),0);
   for(let i=0;i<300;i++){w.verify(true,i,i%30===0);w.verify(false,i,i%30===0);for(let j=0;j<16;j++)w.fire()}
   const hello=v.open();assert.equal(v.ack(hello),undefined);
   for(let i=0;i<14;i++)assert.equal(w.fire(),undefined);
   assert.equal(stats.modeQueries,0);assert.equal(stats.ticks,0);assert.equal(stats.videoBytes,0);
   assert.equal(get('vwState'),1);assert.equal(get('vwApproved'),0);waits++;
   f.elapse(182);w.fire();assert.equal(f.state,0);assert.equal(stats.ticks,0);
   assert.equal(f.cpu.isr[0x28],0);
 }
 {
   const v=create(),{f,get}=v,w=wire(v);
   f.open();const response=f.client(request(key,'live'));
   assert.ok(response.payload.includes(Buffer.from('@LV06|')));v.ack(response);
   f.elapse(55);const second=w.fire();assert.ok(second.payload.includes(Buffer.from('@LV06|')));
   v.ack(second);assert.equal(f.cpu.isr[0x28],0);
 }
 {
   const v=create(),{f,get,stats}=v,w=wire(v);
   const r=v.open();assert.equal(v.ack(r),undefined);assert.equal(stats.ticks,0);
   w.foreground();const ready=f.tick();assert.deepEqual(ready.payload,textFrame('READY'));
   const last=collect(v,v.ack(ready),true);
   let k=v.ack(last);for(let i=0;!k&&i<20;i++)k=f.tick();assert.deepEqual(k.payload,textFrame('K0'));v.ack(k);
   const initial=stats.videoBytes;
   w.timer();f.elapse(55);const beat=w.fire();assert.deepEqual(beat.payload,textFrame('LIVE'));v.ack(beat);
   const input=Buffer.from([130,130,33,71,3,0,0x61^33,0x1e^71]);
   f.client(input);assert.equal(get('rkWord'),0x61);assert.equal(stats.videoBytes,initial);
   assert.deepEqual(stats.keyStores,[]);f.mem[f.pos('vwStop')]=1;w.fire();
   assert.equal(get('vwState'),0);assert.equal(get('vwApproved'),0);assert.equal(f.mem.readUInt16LE(f.pos('rkWord')),0);
   assert.deepEqual(stats.keyStores,[]);assert.equal(f.cpu.isr[0x28],0);
 }
 {
   const v=create(),{f,get}=v,w=wire(v);
   const {mem,pos,cpu}=f;
   function ioctl(s){
     const req=pos('lanBuf')+64,ptr=pos('lanBuf')+512;
     cpu.al=s?12:3;cpu.bx=req;cpu.di=ptr;cpu.cx=s?4:512;
     mem.writeUInt16LE(cpu.ds,req+16);mem.writeUInt16LE(cpu.cx,req+18);
     if(s)mem.write(s,ptr,'ascii');f.call('umIO');return mem.subarray(ptr,ptr+512);
   }
   ioctl('U122');assert.equal(get('umMode'),1);
   f.open();const reply=f.client(request(key,'maj'));assert.equal(reply.payload.subarray(-4).toString(),'RBU1');v.ack(reply);
   for(let i=0;i<33;i++){
     const data=Buffer.alloc(512,i+1),packet=Buffer.alloc(520);
     packet.set([130,254,2,0,7,9,12,21]);
     for(let j=0;j<512;j++)packet[j+8]=data[j]^packet[4+j%4];
     const ack=f.client(packet);assert.deepEqual(ack.payload,Buffer.from([129,1,43]));assert.equal(get('umMode'),3);
     w.fire();assert.equal(get('umMode'),3);assert.deepEqual(ioctl(null),data);v.ack(ack);updates++;
   }
   ioctl('X122');assert.equal(f.state,0);assert.equal(get('umMode'),0);assert.equal(cpu.isr[0x28],0)
 }
 if(!fixed){
   const v=create(),{f,get}=v,w=wire(v);
   f.mem.writeUInt32LE(3,f.pos('leaseLimit'));w.fire();w.fire();w.fire();
   assert.equal(get('lanIP'),0);assert.equal(get('leaseState'),2);
   const b=w.frames.at(-1);assert.equal(b[23],17);assert.equal(b.readUInt16BE(36),67);
   assert.equal(f.cpu.isr[0x28],0);
 }
}
console.log({ticks,dispatch,tx,echo,arp,updates,nested,waits,peak,caller});
console.log('Timer-only networking passed. No BIOS service, DOS, KVM input or INT 28h on IRQ0.');
}
