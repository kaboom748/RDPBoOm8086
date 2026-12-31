'use strict';
// Run the real INIT routine against the existing 8086 test machine. No host
// COM port, network socket or personal configuration participates in this test.
const assert=require('node:assert/strict'),fs=require('node:fs');
const path=require('node:path'),Module=require('node:module');
const file=path.join(__dirname,'test-boot181.js');
function initFixture(compact){
 const input=fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
 const cutoff=input.indexOf('const val=(b,k)=>');assert.ok(cutoff>0);
 let code=input.slice(0,cutoff);
 function replace(a,b){assert.equal(code.split(a).length,2,'Changed INIT fixture: '+a);code=code.replace(a,b)}
 if(compact)replace('VIEW181.ASM','COM190.ASM');
 replace('com2=0x2f8){','com2=0x2f8,irq=255){\n let probes=0;');
 replace('[0x21,255]','[0x21,irq]');
 replace('c.ax=0x4443','c.ax=com1||com2?0x4443:0x4043');
 replace('if(n===0x14){c.ah=0;return}',"if(n===0x14)assert.fail('Unexpected BIOS COM access');");
 replace('cpu.step()',"if(cpu.cs===seg&&cpu.ip===symbols.get('packetProbe'))probes++;cpu.step()");
 replace('return {mem,limit,','return {mem,limit,probes,');
 const m=new Module(file,module);m.filename=file;m.paths=module.paths;
 m._compile(code+'\nmodule.exports={boot,pos,syntheticKey};',file);
 return m.exports;
}
let count=0;
for(const compact of [false,true]){
 const {boot,pos,syntheticKey}=initFixture(compact),key='/KEY='+syntheticKey;
 const get=(b,k)=>b.mem[pos(k)];
 function start(mode,line,...params){
  const b=boot(line,...params);count++;
  assert.ok(b.limit>=pos('kvmRunEnd'),line+' did not start');
  assert.equal(get(b,'trMode'),mode,line);
  assert.equal(get(b,'lanWeb'),1,line);
  assert.equal(get(b,'skLive'),0,line);
  assert.equal(get(b,'vwApproved'),0,line);
  assert.ok(b.vectors.includes(8),line);
  assert.ok(!b.screen.includes(syntheticKey));
  if(mode===3||mode===5){
   assert.equal(b.io.length,0,'Unexpected COM access '+line);
   assert.equal(get(b,'skArmed'),0);assert.equal(get(b,'uActive'),0);
  }
  if(compact||mode===4||mode===5)assert.equal(b.probes,0,'Unexpected packet probe '+line);
  else assert.equal(b.probes,mode<3?2:1,line); // AUTO also runs the deferred timer probe.
  return b;
 }
 const bad=['/AUTO /LANONLY','/OFF /OFF','/OFF /SAUTO','/LANONLY /SAUTO','/OFF /SCOM',
  '/SCOM /COMONLY','/COMONLY /WEB','/DHCP /COMONLY','/COMONLY /IP=192.0.2.12',
  '/COMONLY /PKT=60','/COMONLY /LAN','/COMONLY /BIOS','/COMONLY /COM3','/AUTO /COM4',
  '/AUTO /BIOS','/AUTO=LAN','/AUTO=COM1','/AUTO=','/AUT','/LANON','/COMON','/OFFLINE',
  '/AUTO /IP=192.0.2.1 /DHCP','/OFF /BIOS','/LANONLY /COMONLY','/OFF /COMONLY',
  '/AUTO /AUTO=COM','/COMONLYX','/LANONLYX','/OFF'+(' '.repeat(128))];
 if(compact)bad.push('/AUTO','/AUTO=COM','/LANONLY','/OFF /DHCP','/OFF /WEB','/OFF /IP=192.0.2.1');
 for(const line of [...bad.map(x=>key+' '+x),'/AUTO','/AUTO=COM','/LANONLY','/COMONLY','/OFF']){
  const b=boot(line);count++;
  assert.equal(b.limit,0,'Invalid profile '+line);assert.equal(b.io.length,0);
  assert.equal(b.probes,0);assert.equal(b.vectors.length,0);
 }
 for(const port of [1,2]){
  const b=start(4,'/comonly/com'+port+'/baud=9600'+key);
  assert.equal(get(b,'skOnly'),compact?1:0);assert.equal(get(b,'skArmed'),1);
  assert.equal(get(b,'lanOwner'),compact?0:1);assert.match(b.screen,/COM only/);
  assert.equal(b.mem.readUInt16LE(pos('serialBase')),port===1?0x3f8:0x2f8);
  const off=start(5,key+' /OfF /COM='+port);
  assert.match(off.screen,/Transports off/);
  assert.equal(get(off,'skOnly'),compact?1:0);
  assert.equal(get(off,'lanOwner'),compact?0:1);
  assert.equal(get(off,'leaseState'),compact?0:1);
 }
 for(const mode of [4,5]){
  const b=start(mode,(mode===4?'/COMONLY ':'/OFF ')+key,0,0);
  assert.equal(get(b,'skArmed'),0);assert.equal(b.io.length,0);
 }
 if(compact)continue;
 for(const [id,name] of [[1,'/AUTO'],[2,'/AUTO=COM'],[3,'/LANONLY'],[5,'/OFF']]){
  for(const addr of ['','/DHCP','/IP=192.0.2.10']){
   for(const options of [key+name+addr,'/WEB /TX /COM1 /BAUD=9600 /LOG '+addr+' '+name.toLowerCase()+' '+key]){
    const b=start(id,options);
    assert.equal(get(b,'lanOwner'),1);assert.equal(get(b,'skOnly'),0);
    assert.equal(get(b,'leaseState'),addr.startsWith('/IP=')?0:1);
    assert.equal(get(b,'skArmed'),id<3?1:0);
    if(id===1)assert.match(b.screen,/Prefer LAN/);
    if(id===2)assert.match(b.screen,/Prefer COM/);
    if(id===3)assert.match(b.screen,/LAN only/);
   }
  }
  for(const hw of [[0,0],[0,0x2f8],[0x3f8,0x2f8,0xef]]){
   const b=start(id,name+' '+key,...hw);
   assert.equal(get(b,'skArmed'),0);assert.equal(get(b,'lanOwner'),1);
   assert.equal(b.io.filter(x=>x[0]==='out').length,0);
  }
 }
}
console.log('Transport profiles: '+count+' FULL and COM INIT cases passed. No real I/O.');
