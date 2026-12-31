'use strict';
// Exercise both real 8086 binaries. Simulated BIOS and packet driver.
// Forward the IOCTL payloads verbatim, including the temporary COM loan.
const fs=require('fs'),path=require('path'),Module=require('module'),assert=require('assert/strict');
function load(name,marker,items){
 const file=path.join(__dirname,name+'.js'),m=new Module(file,module);
 let code=fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
 const cut=code.indexOf(marker);assert.ok(cut>0);code=code.slice(0,cut);
 m.filename=file;m.paths=module.paths;m._compile(code+'\nmodule.exports={'+items+'};',file);return m.exports
}
const {run}=load('test-apply-exe190','const good=run();','run');
const {boot,issue,pos,syntheticKey,payload,buf}=load('test-apply190','{\n const b=make(),old15','boot,issue,pos,syntheticKey,payload,buf');
const binary=require('./build-rdpcon138').build(),key=' /KEY='+syntheticKey;
assert.equal(binary.out.readUInt16LE(40),138);
function start(line='/AUTO /IP=192.0.2.10'){
 const b=boot(line+' /COM1'+key);
 const m=b.mem;b.set=(n,x)=>m[pos(n)]=x;b.get=n=>m[pos(n)];
 b.set('lanOwner',2);b.set('lanSlot',0);b.set('pfAT',1);
 m.writeUInt32LE(b.ram.readUInt32LE(0x60*4),pos('lanVector'));
 assert.ok(b.limit>pos('tcpStore'));m.fill(0xcc,b.limit);
 b.cmd=(s)=>issue(b,Buffer.from(s));
 return b;
}
function apply(b,dhcp,scenario='allow',opts={}){
 const calls=[];
 const result=run({binary,dhcp,divisor:b.get('serialMode')>>1,...opts,
  readState:state=>{
   const r=issue(b,state,'reject',3);if(r.status!==0x100)return false;
   assert.equal(r.length,77);b.ram.copy(state,0,buf,buf+77);return true;
  },
  writeState:state=>{
   const r=issue(b,Buffer.from(state));return r.status===0x100&&r.length===77;
  },
  loan:data=>{calls.push(data.toString());return issue(b,data)},
  sys:data=>{assert.equal(b.get('skArmed'),0); return issue(b,data,scenario)}});
 assert.ok(b.mem.subarray(b.limit).every(x=>x===0xcc));
 return {...result,calls};
}
for(const line of ['/AUTO /IP=192.0.2.10','/AUTO=COM /DHCP','/WEB /DHCP /SAUTO','/AUTO /DHCP /BAUD=38400']){
 const b=start(line);
 for(const dhcp of [true,false,true,false]){
  const result=apply(b,dhcp);
  assert.deepEqual(result.calls,['RBM1ON','RBM1OF']);assert.equal(result.code,0,result.output);
  assert.equal(result.applies,1);assert.equal(b.get('skArmed'),1);
  assert.equal(b.get('tmLoaned'),0);assert.equal(b.get('vwApproved'),0);
  assert.equal(b.get('modeIP'),dhcp?68:83);assert.equal(b.get('leaseState'),dhcp?1:0);
  assert.equal(b.get('lanIP'),dhcp?0:192);assert.equal(b.get('leasePhase'),0);
  assert.ok(result.sent.some(s=>s.includes('|17|')));
  if(dhcp)assert.match(result.sent.find(s=>s.includes('|16|')),/\|000000000000000000000000C0000201\|D\|0000000000000000\|/);
 }
}
for(const scenario of ['esc','timeout','software','packetVector','clockStopped']){
 const b=start();const result=apply(b,true,scenario);assert.equal(result.code,1,scenario);
 assert.equal(b.get('leaseState'),0);assert.equal(b.get('lanIP'),192);
 assert.equal(b.get('skArmed'),1);assert.equal(b.get('tmLoaned'),0);
}
for(const opts of [{badCRC:true},{redirected:true},{noLAN:true}]){
 const b=start(),r=apply(b,true,'allow',opts);
 assert.equal(r.code,1);assert.equal(r.applies,0);assert.equal(b.get('skArmed'),1);
}
for(const k of ['uRxHead','slRxState','uFault','tcpState','skLive','idleLock','vwState','umMode','rx','fifoError']){
 const b=start();
 if(k==='rx'||k==='fifoError'){const old=b.cpu.bios.input;b.cpu.bios.input=p=>p===0x3fd?(k==='rx'?0x61:0xe0):old(p)}else b.set(k,1);
 const result=apply(b,true);assert.equal(result.code,1,k);assert.equal(result.applies,0);
 assert.equal(b.get('skArmed'),1,k);assert.equal(b.get('tmLoaned'),0,k);
}
{
 const b=start('/IP=192.0.2.10 /WEB');
 const r=apply(b,true);assert.equal(r.code,1,'Short legacy stack cannot start DHCP');
 assert.equal(b.get('lanIP'),192);assert.equal(b.get('skArmed'),0);assert.equal(b.get('leaseState'),0);
 assert.equal(apply(b,false).code,0);
}
{
 const b=start('/AUTO /DHCP');assert.equal(b.cmd('RBM1OF').status,0x8103);
 assert.equal(b.cmd('RBM1ON').status,0x100);
 assert.equal(b.cmd('RBM1ON').status,0x8103);
 const bad=payload();bad.write('RBD1');assert.equal(issue(b,bad).status,0x8103);
 assert.equal(b.cmd('RBM1OF').status,0x100);
 assert.equal(b.cmd('RBM1OF').status,0x8103);
}
// After a vector conflict the supervisor exposes a LAN-only snapshot.
// /APPLY must not borrow, reconfigure or transmit through the quarantined COM.
{
 const b=start();b.set('uFault',8);assert.equal(b.get('skArmed'),1);
 const n=b.io.length,old=b.ram.readUInt32LE(0x30);
 const r=apply(b,false);assert.equal(r.code,1);assert.equal(r.applies,0);
 assert.deepEqual(r.calls,[]);assert.deepEqual(r.sent,[]);
 assert.equal(b.get('skArmed'),1);assert.equal(b.get('tmLoaned'),0);
 assert.equal(b.ram.readUInt32LE(0x30),old);assert.equal(b.io.length,n);
 assert.equal(b.cmd('RBM1ON').status,0x8103);
}
console.log('RDPCON 1.38 + Full SYS 1.90D: COM handoff, static/DHCP transitions, local consent and recovery passed.');
