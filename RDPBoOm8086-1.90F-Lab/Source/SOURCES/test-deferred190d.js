'use strict';
// Synthetic 8086. Keep CONFIG.SYS, DOS idle and each BIOS tick separate.
// No real port, network, credentials, installation or signature.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),assert=require('node:assert/strict');
const name=path.join(__dirname,'test-boot181.js');
function fixture(compact){
 let s=fs.readFileSync(name,'utf8').replace(/\r\n/g,'\n');
 s=s.slice(0,s.indexOf('const val=(b,k)=>'));
 if(compact)s=s.replace('VIEW181.ASM','COM190.ASM');
 const entry='call(0x28);call(8);call(8);';
 assert.ok(s.includes(entry));s=s.replace(entry,'/* step installed vectors explicitly */');
 s=s.replace('return {mem,limit,','return {mem,limit,ram,cpu,call,regs,timerIO,');
 s=s.replace('if(n===0x14){c.ah=0;return}',"if(n===0x14)assert.fail('INT 14h invoked');");
 const m=new Module(name,module);m.filename=name;m.paths=module.paths;
 m._compile(s+'\nmodule.exports={boot,pos,syntheticKey,seg,req};',name);return m.exports;
}
let count=0;
for(const compact of [false,true]){
 const {boot,pos,syntheticKey,seg,req}=fixture(compact);
 const mode=compact?'/COMONLY':'/AUTO /DHCP';
 function start(profile=mode,port=1,rate=9600){
  const b=boot(profile+' /COM'+port+' /BAUD='+rate+' /KEY='+syntheticKey);
  assert.ok(b.limit>0,profile);b.mem.fill(0xcc,b.limit);
  const get=k=>b.mem[pos(k)],set=(k,x)=>b.mem[pos(k)]=x;
  const irq=port===1?0x30:0x2c,bit=port===1?16:8,base=port===1?0x3f8:0x2f8;
  const read=()=>b.ram.readUInt32LE(irq),change=n=>b.ram.writeUInt32LE(n,irq);
  const tick=()=>b.call(8),idle=()=>b.call(0x28);
  const say=cmd=>{const z=b.screen.length;b.echo(cmd);return b.screen.slice(z)};
  const untouched=()=>{
    assert.equal(get('skArmed'),0);assert.equal(get('uActive'),0);
    assert.deepEqual(b.io,[],'COM or PIC mask access before admission');
    assert.equal(b.regs.get(0x21),255);
  };
  function intact(){
    assert.equal(get('driverBusy'),0);assert.equal(get('idleLock'),0);
    assert.equal(get('vwApproved'),0);assert.equal(get('skLive'),0);
    assert.ok(b.mem.subarray(b.limit).every(n=>n===0xcc),'Discarded INIT memory changed');
  }
  assert.equal(get('skBootWait'),1);untouched();assert.match(b.screen,/pending DOS idle/);
  assert.equal(read(),0xf0001000+irq,'INIT took IRQ vector');
  assert.doesNotMatch(b.screen,/KVM listening/);
  change(0xf0001020);count++;
  return {...b,get,set,irq,bit,base,read,change,tick,idle,say,untouched,intact};
 }
 for(const profile of compact?['/COMONLY','/SCOM /SAUTO']:['/AUTO /DHCP','/AUTO=COM /IP=192.0.2.20','/COMONLY','/SCOM /SAUTO','/WEB /SAUTO /DHCP']){
  for(const port of [1,2])for(const rate of [9600,19200,38400,57600,115200])for(const fifo of [0,0xc0]){
   const b=start(profile,port,rate);
   b.regs.set(b.base+2,fifo);b.tick();b.tick();b.untouched();
   assert.equal(b.get('skBootWait'),1);
   assert.match(b.say('TSTA'),/COM pending/);assert.match(b.say('SSTA'),/COM pending/);
   b.change(0x0f8a0087); // DOS DEBUG observation from the 286
   b.idle();b.idle();b.untouched();assert.equal(b.get('skBootWait'),2);
   b.tick();b.untouched();assert.equal(b.get('skBootWait'),3);
   if(rate!==9600){ // either half of the vector can change on its own
    for(const v of [0x0f8a0088,0x0f8b0088,0x0f8a0087]){
     b.change(v);b.tick();b.untouched();assert.equal(b.read(),v);
    }
   }
   b.tick();assert.equal(b.get('skBootWait'),0);assert.equal(b.get('skArmed'),1);
   assert.equal(b.get('uActive'),1);assert.equal(b.get('uFault'),0);
   assert.equal(b.get('uFifo'),fifo);assert.equal(b.read(),seg*65536+pos('uISR'));
   assert.equal(b.mem.readUInt32LE(pos('uPrev')),0x0f8a0087);
   assert.ok(b.io.some(([op,p,v])=>op==='out'&&p===b.base&&v===115200/rate));
   assert.equal(b.regs.get(0x21),255-b.bit);
   assert.match(b.say('TSTA'),/COM listening/);assert.match(b.say('SSTA'),/COM status 1.*Last fault 00/);
   assert.match(b.say('SOFF'),/COM released/);assert.equal(b.read(),0x0f8a0087);
   assert.equal(b.regs.get(0x21),255);b.idle();b.tick();b.tick();b.intact();
   assert.equal(b.get('uActive'),0);assert.equal(b.read(),0x0f8a0087);
  }
 }
 for(const cmd of (compact?['SOFF','STOP','TOFF']:['SOFF','STOP','TOFF','TLAN'])){
  for(const phase of [1,2,3]){
   const b=start();if(phase>=2)b.idle();if(phase===3)b.tick();
   assert.equal(b.get('skBootWait'),phase);
   b.say(cmd);assert.equal(b.get('skBootWait'),0,cmd);
   b.idle();b.tick();b.tick();b.untouched();b.intact();
  }
 }
 for(const cmd of compact?['SCOM','TCOM']:['SCOM','AUTO','ACOM','TCOM']){
  const b=start();b.change(0x0f8a0087);assert.match(b.say(cmd),/COM listening/);
  assert.equal(b.get('skBootWait'),0);b.idle();b.tick();b.tick();
  assert.match(b.say('SOFF'),/COM released/);assert.equal(b.read(),0x0f8a0087);b.intact();
 }
 for(const port of [1,2]){
  const b=start(mode,port);b.regs.set(0x21,255-b.bit);
  b.idle();b.tick();b.tick();assert.equal(b.get('skBootWait'),0);
  assert.match(b.say('TSTA'),/COM off.*IRQ in use/);assert.equal(b.get('uReason'),2);
  assert.ok(b.io.every(([op,p])=>op==='in'&&p===0x21));
  const n=b.io.length;b.regs.set(0x21,255);b.idle();b.tick();b.tick();b.tick();
  assert.equal(b.io.length,n,'Unexpected retry after IRQ refusal');
  assert.match(b.say('SCOM'),/COM listening/);b.say('SOFF');b.intact();
  const d=start(mode,port);d.regs.set(d.base+5,0x61);d.idle();d.tick();d.tick();
  assert.match(d.say('TSTA'),/COM off.*Data pending/);assert.equal(d.get('uStale'),1);assert.equal(d.get('skArmed'),0);
  assert.ok(!d.io.some(([op,p])=>op==='out'||p===d.base),'Consumed a pending RX byte');
  d.intact();
 }
 for(const field of ['driverBusy','idleLock','umMode','tcpState']){
  const b=start();b.idle();b.set(field,1);b.tick();b.tick();b.untouched();
  b.set(field,0);b.tick();b.tick();assert.equal(b.get('skArmed'),1,field);b.intact();
 }
 { // Do not lend an endpoint that a timer is about to claim.
  const b=start();b.ram.fill(0,req,req+32);b.ram[req]=22;b.ram[req+2]=3;
  b.ram.writeUInt16LE(77,req+18);b.ram.writeUInt16LE(0x4100,req+16);
  b.cpu.es=req>>4;b.cpu.bx=0;b.call('strategy');b.call('driver');
  assert.equal(b.ram.readUInt16LE(req+3),0x8103);b.untouched();b.intact();
 }
}
console.log(count+' staged 1.90F boots passed. IRQ3/4, 8250 and FIFO, five speeds, idle, timer, cancellations, conflicts and vector restoration.');
