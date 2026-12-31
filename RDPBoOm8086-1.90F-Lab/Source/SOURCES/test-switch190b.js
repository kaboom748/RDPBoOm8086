'use strict';
// Exercise DOS commands through the real character device and timer service.
// All ports, BIOS state and addresses are simulated.
const fs=require('fs'),path=require('path'),assert=require('assert/strict'),Module=require('module');
const file=path.join(__dirname,'test-boot181.js');
function fixture(compact){
 let code=fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
 code=code.slice(0,code.indexOf('const val=(b,k)=>'));
 if(compact)code=code.replace('VIEW181.ASM','COM190.ASM');
 code=code.replace('return {mem,limit,','return {mem,ram,cpu,call,regs,limit,');
 const m=new Module(file,module);m.filename=file;m.paths=module.paths;
 m._compile(code+'\nmodule.exports={boot,pos,syntheticKey};',file);return m.exports;
}
let count=0;
for(const compact of [false,true]){
 const {boot,pos,syntheticKey}=fixture(compact);
 function start(profile,...args){
  const b=boot(profile+' /COM1 /KEY='+syntheticKey,...args);
  assert.ok(b.limit>0,profile);b.mem.fill(0xcc,b.limit);
  b.set=(k,x)=>b.mem[pos(k)]=x;b.get=k=>b.mem[pos(k)];
  b.info=(key,mode,armed,pattern)=>{
   const before=b.screen.length;b.echo(key);
   assert.equal(b.get('trMode'),mode,key+' mode '+b.screen.slice(before));
   assert.equal(b.get('skArmed'),armed,key+' UART');
   assert.equal(b.get('uActive'),armed,key+' active');
   assert.match(b.screen.slice(before),pattern,key);
   assert.ok(b.mem.subarray(b.limit).every(x=>x===0xcc),'Discarded area touched by '+key);
   assert.equal(b.get('vwApproved'),0);assert.equal(b.get('driverBusy'),0);count++;
  };
  return b;
 }
 const b=start('/OFF'),oldIRQ=b.ram.readUInt32LE(0x30);
 b.info('TSTA',5,0,/Off.*LAN off.*COM off/);
 b.info('SCOM',5,0,/COM unavailable/);
 b.info('SCLR',5,0,/COM unavailable/);b.echo('REPORT');assert.equal(b.io.length,0);
 if(!compact){
  b.info('TLAN',3,0,/LAN only.*LAN waiting/);
  b.info('SCOM',3,0,/COM unavailable/);b.echo('REPORT');assert.equal(b.io.length,0);
  b.info('auto',1,1,/LAN first.*COM listening/);
  b.info('acom',2,1,/COM first.*COM listening/);
  b.info('TLAN',3,0,/LAN only/);
  b.info('TOFF',5,0,/Off/);
 }else for(const cmd of ['TLAN','AUTO','ACOM'])b.info(cmd,5,0,/unavailable/);
 for(let i=0;i<8;i++){
   b.info('TCOM',4,1,/COM only.*LAN off.*COM listening/);
   b.info('TSTA',4,1,/COM only/);
   b.info('toff',5,0,/Off/);
 }
 assert.equal(b.ram.readUInt32LE(0x30),oldIRQ);
 const s=start('/COMONLY');
 if(compact){s.info('TLAN',4,1,/unavailable/);s.info('AUTO',4,1,/unavailable/)}
 else{
  s.info('TLAN',3,0,/LAN waiting/);s.info('AUTO',1,1,/LAN first/);
  assert.equal(s.get('leaseState'),1);
  const short=start('/SCOM /SAUTO');short.info('AUTO',0,1,/unavailable/);
 }
 s.info('TOFF',5,0,/Off/);s.info('TCOM',4,1,/COM only/);
 if(compact)continue;
 for(const key of ['idleLock','tcpState','skLive','umMode','vwState','pfActive','lanSlot']){
  const v=start('/AUTO');v.set(key,1);
  for(const cmd of ['TLAN','TCOM','TOFF','ACOM'])v.info(cmd,1,1,/Busy/);
 }
 {
  const t=start('/AUTO');t.set('lanOwner',2);t.set('lanSlot',2);
  t.set('lanIP',192);t.set('leaseState',6);t.set('leasePhase',4);
  t.info('TCOM',4,1,/LAN off/);assert.equal(t.get('lanSlot'),3);
  t.info('ACOM',2,1,/LAN DHCP/);
  assert.equal(t.get('lanSlot'),0);assert.equal(t.get('leaseState'),1);
  assert.equal(t.get('lanIP'),0);assert.equal(t.get('leasePhase'),0);
 }
 {
  const t=start('/IP=192.0.2.10 /WEB /LOG');t.set('lanOwner',2);t.set('lanSlot',0);
  t.info('AUTO',1,1,/LAN IP ready/);t.info('TOFF',5,0,/Off/);
  t.info('TLAN',3,0,/LAN IP ready/);assert.equal(t.get('lanIP'),192);
  assert.equal(t.get('leaseState'),0);
 }
 {
  const t=start('/LANONLY');t.regs.set(0x21,0xef);
  t.info('TCOM',3,0,/unavailable/);t.info('AUTO',1,0,/LAN first.*COM off/);
  t.info('TSTA',1,0,/LAN waiting/);
  t.regs.set(0x21,255);t.info('ACOM',2,1,/COM listening/);
 }
}
console.log(count+' runtime profile transitions, refusals and status checks passed.');
