'use strict';
// Late serial IRQ handoff and maintenance isolation in a private 8086 CPU.
// Only synthetic RAM, packet state and I/O callbacks. No DOS files, ports,
// credentials, update delivery or external network operations.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const filename=path.join(__dirname,'test-boot181.js');
function fixture(compact){
 let src=fs.readFileSync(filename,'utf8').replace(/\r\n/g,'\n');
 const cut=src.indexOf('const val=(b,k)=>');assert.ok(cut>0);src=src.slice(0,cut);
 if(compact)src=src.replace('VIEW181.ASM','COM190.ASM');
 assert.ok(src.includes('return {mem,limit,'));
 src=src.replace('return {mem,limit,','return {mem,ram,cpu,call,limit,');
 const m=new Module(filename,module);m.filename=filename;m.paths=module.paths;
 m._compile(src+'\nmodule.exports={boot,pos,syntheticKey,seg,req,buf};',filename);
 return m.exports;
}
function rig(port,compact=false){
 const {boot,pos,syntheticKey,seg,req,buf}=fixture(compact);
 const profile=compact?'/COMONLY':'/AUTO /IP=192.0.2.10';
 const b=boot(profile+' /COM'+port+' /BAUD=9600 /KEY='+syntheticKey);
 const {mem,ram,cpu,call}=b;
 const get=k=>mem[pos(k)],set=(k,x)=>mem[pos(k)]=x;
 const vec=port===1?0x30:0x2c,successor=0x0f8a0087;
 assert.ok(b.limit>0,'No resident image');
 if(!compact){
  // Represent an already bound, idle Packet Driver after static boot.
  set('lanOwner',2);set('lanSlot',0);
  mem.writeUInt32LE(ram.readUInt32LE(get('pktInt')*4),pos('lanVector'));
  assert.deepEqual(mem.subarray(pos('lanIP'),pos('lanIP')+4),Buffer.from([192,0,2,10]));
 }
 // Supply the old BIOS tick path. It raises INT 1Ch and returns. The
 // simulated PIC reports no IRQ in service after chaining that handler.
 ram.set([0xcd,0x1c,0xcf],0xe0290);ram[0xe0230]=0xcf;
 mem.writeUInt32LE(0xe0000290,pos('ltPrior'));mem.writeUInt32LE(0xe0000230,pos('lanPriorTimer'));
 const input=cpu.bios.input;
 cpu.bios.input=function(p,c){return p===0x20?0:input.call(this,p,c)};
 function interrupt(n){
  const before=cpu.r.slice(),end=cpu.steps+200000;
  cpu.int(n);
  while(cpu.cs!==before[9]||cpu.ip!==before[12]){assert.ok(cpu.steps<end,'Stuck interrupt '+n);cpu.step()}
  assert.deepEqual(cpu.r,before,'Clobbered caller on interrupt '+n);
 }
 // Some boot fixtures stop after CONFIG.SYS. In that case let DOS go
 // idle and two actual timer visits finish the deferred listener startup.
 if(get('skBootWait')!==0){
  interrupt(0x28);interrupt(8);interrupt(8);
 }
 assert.equal(get('skArmed'),1,'Arm before introducing late vector');
 assert.equal(get('uActive'),1);
 assert.equal(ram.readUInt32LE(vec),(seg<<16)+pos('uISR'));
 const marker=b.io.length;
 ram.writeUInt32LE(successor,vec);
 function untouched(){
  assert.equal(ram.readUInt32LE(vec),successor,'Unknown successor overwritten');
  assert.deepEqual(b.io.slice(marker).filter(([,p])=>p===0x21||(p>=0x2f8&&p<0x300)||(p>=0x3f8&&p<0x400)),[],'UART or IRQ mask touched after vector loss');
 }
 function tick(){interrupt(8);untouched()}
 function echo(key){const n=b.screen.length;b.echo(key);untouched();return b.screen.slice(n)}
 function io(op,input){
  const n=typeof input==='number'?input:input.length;
  ram.fill(0,req,req+32);ram[req]=22;ram[req+2]=op;
  ram.fill(0xa7,buf-1,buf+n+1);
  if(typeof input!=='number')Buffer.from(input).copy(ram,buf);
  ram.writeUInt16LE(buf>>4,req+16);ram.writeUInt16LE(n,req+18);
  cpu.es=req>>4;cpu.bx=0;call('strategy');call('driver');
  const status=ram.readUInt16LE(req+3),length=ram.readUInt16LE(req+18);
  assert.equal(ram[buf-1],0xa7);assert.equal(ram[buf+n],0xa7);
  untouched();
  return {status,length,data:Buffer.from(ram.subarray(buf,buf+n))};
 }
 return {tick,echo,get,set,io,mem,pos,untouched};
}
function accept(s,op,input,length){
 const r=s.io(op,input);
 assert.equal(r.status,0x100,'Denied IOCTL '+op+' / '+(input.length??input));
 assert.equal(r.length,length);
 return r.data;
}
function reject(s,op,input){
 const r=s.io(op,input);
 assert.equal(r.status,0x8103,'Unexpected IOCTL '+op+' / '+(input.length??input));
 assert.equal(r.length,0);
}
function masked(s){
 const data=accept(s,3,77,77);
 assert.equal(data.toString('ascii',0,4),'RB11');
 assert.equal(data.readUInt16LE(8),0,'RDPCON would select COM');
 assert.equal(data[10],0,'COM count must be masked');
 assert.equal(data[14],2,'Packet Driver must remain bound');
 return data;
}
for(const compact of [false,true])for(const port of [1,2]){
 const s=rig(port,compact),{get,set,mem,pos,echo,tick}=s;
 tick();
 assert.equal(get('uFault')&8,8);assert.equal(get('skLastFault'),8);
 assert.equal(get('skLive'),0);assert.equal(get('vwApproved'),0);
 assert.match(echo('SSTA'),/COM status 3 .*Last fault 08 LSR 00/);
 const t=echo('TSTA');assert.match(t,/COM fault/i);assert.doesNotMatch(t,/COM listening/i);
 if(!compact)assert.match(t,/LAN IP ready/);
 for(const cmd of ['SOFF','SCOM','SCLR']){
  assert.doesNotMatch(echo(cmd),/COM listening|COM released/);
  tick();
  assert.equal(get('skLive'),0);
 }
 assert.match(echo('TSTA'),/COM fault/i);
 reject(s,12,'RBM1ON');reject(s,12,'RBM1OF');
 reject(s,12,Buffer.alloc(28));reject(s,3,24);reject(s,12,'ZZZZ');
 if(compact){
  reject(s,3,77);reject(s,12,'U122');reject(s,3,512);
  console.log('COM-only COM'+port+' late IRQ replacement: fault visible, no LAN recovery or serial access.');
  continue;
 }
 // Selecting a broken COM-only route must not remove the last good link.
 assert.equal(get('trMode'),1);
 assert.doesNotMatch(echo('TCOM'),/COM only/i);
 assert.equal(get('trMode'),1,'TCOM dropped LAN despite COM fault');
 assert.match(echo('TSTA'),/LAN IP ready.*COM fault/i);
 const resident=()=>Buffer.from(mem.subarray(pos('control'),pos('control')+77));
 const before=resident();
 assert.equal(before.readUInt16LE(8),port);
 const snapshot=masked(s);
 assert.deepEqual(resident(),before,'Mask leaked back to resident state');
 for(const byte of [0,3,8,9,10]){
  const changed=Buffer.from(snapshot);
  changed[byte]^=1;changed[18]^=0x40;
  reject(s,12,changed);
  assert.deepEqual(resident(),before,'Invalid write changed settings or counters');
 }
 // Transfer setup, a zero-length poll, one synthetic block and teardown
 // are the operations used by RDPCON /MAJ. No actual package or disk I/O.
 reject(s,3,512);
 set('lanOwner',1);reject(s,12,'U122');set('lanOwner',2);
 accept(s,12,'U122',4);assert.equal(get('umMode'),1);
 reject(s,12,'U122');
 tick();accept(s,3,512,0);
 const block=Buffer.from(Array.from({length:512},(_,n)=>(n*19+71)&255));
 block.copy(mem,pos('tcpStore')+392);set('umMode',3);
 assert.deepEqual(accept(s,3,512,512),block);assert.equal(get('umMode'),2);
 accept(s,12,'X122',4);assert.equal(get('umMode'),0);reject(s,3,512);
 // RDPCON merges its diagnostic counters into a fresh 77-byte read on exit.
 const update=masked(s),expected=resident();
 update.fill(0x5a,18,34);expected.fill(0x5a,18,34);
 update.fill(0x6d,34);
 accept(s,12,update,77);
 assert.deepEqual(resident(),expected,'Only the diagnostic counters may change');
 assert.equal(get('lanOwner'),2);
 assert.deepEqual(mem.subarray(pos('lanIP'),pos('lanIP')+4),Buffer.from([192,0,2,10]));
 tick();s.untouched();
 console.log('FULL COM'+port+' late IRQ replacement: no UART or mask I/O, COM fault, masked IOCTL and LAN U122/read/X122 passed.');
}
{
 // An existing serial session can also lose the line while the original
 // IRQ vector is still installed. Trigger the ISR's DLAB check itself.
 const s=require('./skvm181-fixture').setup(),u=s.wire.uart;
 s.start();s.until('READY');s.until('screen');s.until('K0');s.tick();
 assert.equal(s.get('vwApproved'),1);assert.equal(s.get('skLive'),1);
 s.input([109,50]); // Queued but not yet dispatched to the guest BIOS.
 assert.notEqual(s.get('uRxHead'),s.get('uRxTail'));
 const prior=s.ram.readUInt32LE(0x30),was=u.irqCount;
 u.lcr|=0x80;
 s.wire.rx([0x55]);
 assert.equal(u.irqCount,was+1);assert.equal(s.get('uFault')&8,8);
 // The ISR skipped the receiver. Let the other virtual owner clear it
 // so tick() cannot synthesize a new pending hardware interrupt.
 assert.deepEqual(u.pending.splice(0),[0x55]);
 const {input,out}=s.c.bios;
 function guard(p){assert.ok(p!==0x21&&(p<u.base||p>=u.base+8),'UART or PIC mask touched during quarantine')}
 s.c.bios.input=(p,c)=>{guard(p);return input(p,c)};
 s.c.bios.out=(p,b,c)=>{guard(p);return out(p,b,c)};
 s.tick({fg:false});
 for(const name of ['skLive','vwApproved','tdAccess','rkMode','tcpState','pfActive']){
  assert.equal(s.get(name),0,'DLAB fault left '+name+' active');
 }
 assert.equal(s.getWord('rkWord'),0);
 assert.equal(s.get('skLastFault')&8,8);
 assert.equal(s.get('skArmed'),1);assert.equal(s.get('uActive'),1);
 for(let i=0;i<12;i++)s.tick();
 assert.equal(s.get('uFault')&8,8);assert.equal(s.get('skLive'),0);
 assert.equal(s.ram.readUInt32LE(0x30),prior);
 assert.match(s.command('SSTA'),/COM status 3 .*Last fault 08/);
 assert.match(s.command('TSTA'),/COM fault/i);
 assert.deepEqual(s.v.stats.keyStores,[],'Unprocessed key leaked from revoked session');
 console.log('DLAB during approved session: revoked on next timer visit, queued input discarded, listener quarantined.');
}
