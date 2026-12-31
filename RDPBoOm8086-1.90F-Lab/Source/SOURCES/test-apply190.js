'use strict';
// Functional 8086 model only. No real UART, packet driver, files or network.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const file=path.join(__dirname,'test-boot181.js');let src=fs.readFileSync(file,'utf8');
const cut=src.indexOf('const val=(b,k)=>');assert.ok(cut>0);src=src.slice(0,cut);
const marker='return {mem,limit,io,vectors,echo,get screen(){return screen}};';assert.equal(src.split(marker).length,2);
src=src.replace(marker,'return {mem,ram,cpu,call,limit,io,vectors,echo,get screen(){return screen}};');
src+='\nmodule.exports={boot,pos,syntheticKey};\n';
const mod=new Module(file,module);mod.filename=file;mod.paths=module.paths;mod._compile(src,file);
const {boot,pos,syntheticKey}=mod.exports,req=0x32000,buf=0x41000,seg=0x1800;
const addr=Buffer.from([192,0,2,77]),mask=Buffer.from([255,255,255,0]);
function make(){
 const b=boot('/TX /COM1 /BAUD=9600 /IP=192.0.2.10 /WEB /KEY='+syntheticKey);
 const m=b.mem;m[pos('lanOwner')]=2;m[pos('lanSlot')]=0;m[pos('pfAT')]=1;
 m.writeUInt32LE(b.ram.readUInt32LE(0x60*4),pos('lanVector'));
 return b;
}
function payload(ip=addr,netmask=mask){const p=Buffer.alloc(28);p.write('RBA1');ip.copy(p,4);netmask.copy(p,8);return p}
function issue(b,p,scenario='reject',op=12,offset=0){
 const {cpu:c,ram:r,mem:m}=b;r.fill(0,req,req+32);r[req]=22;r[req+2]=op;p.copy(r,buf+offset);r.writeUInt16LE(offset,req+14);r.writeUInt16LE(buf>>4,req+16);r.writeUInt16LE(p.length,req+18);
 let stage=0,hardware=false;const origInput=c.bios.input,origInt=c.bios.interrupt;
 c.bios.input=port=>port===0x20&&hardware?2:port===0x21&&scenario!=='masked'?(origInput(port)&0xfd):origInput(port);
 c.bios.interrupt=(n,x)=>{if(n===0x15&&x.ah===0x4f){x.flag(1,true);return}return origInt(n,x)};
 function event(scan,real=true){
  const oldAX=c.ax,oldFlags=c.flags,oldIP=c.ip,oldCS=c.cs;hardware=real;c.ax=0x4f00|scan;c.flag(1,true);c.int(0x15);
  let limit=10000;while(c.cs!==oldCS||c.ip!==oldIP){assert.ok(limit--,'keyboard hook did not return');c.step()}
  c.ax=oldAX;c.flags=oldFlags;hardware=false;
 }
 c.watch=()=>{
  if(c.cs!==seg||c.ip!==pos('apWait'))return;
  assert.equal(m[pos('lanSlot')],3,'LAN buffer must be reserved while waiting');assert.equal(m[pos('idleLock')],1);
  assert.equal(c.ss,seg,'Confirmation must use private stack');assert.ok(c.sp>=m.readUInt16LE(pos('lanStackTop'))-768&&c.sp<=m.readUInt16LE(pos('lanStackTop')));
  if(stage===0){
   if(scenario==='clockStopped'){c.cx=1;c.di=1;stage=2;return}
   if(scenario==='early'){event(0x44);event(0xc4);m.writeUInt32LE((m.readUInt32LE(pos('lanTicks'))+546)>>>0,pos('lanTicks'));stage=2;return}
   m.writeUInt32LE((m.readUInt32LE(pos('lanTicks'))+22)>>>0,pos('lanTicks'));stage++;return
  }
  if(stage===1&&m[pos('popArmed')]===1){
   stage++;
   if(scenario==='allow'){event(0x44);event(0xc4)}
   else if(scenario==='held'){event(0x44);m.writeUInt32LE((m.readUInt32LE(pos('lanTicks'))+546)>>>0,pos('lanTicks'))}
   else if(scenario==='esc')event(1);
   else if(scenario==='software'){event(0x44,false);event(0xc4,false);m.writeUInt32LE((m.readUInt32LE(pos('lanTicks'))+546)>>>0,pos('lanTicks'))}
   else if(scenario==='lost'){event(0x44);event(0xc4);r.writeUInt16LE(0x7777,0x15*4)}
   else if(scenario==='packetVector'){event(0x44);event(0xc4);r.writeUInt16LE(0x7777,0x60*4)}
   else if(scenario==='timeout')m.writeUInt32LE((m.readUInt32LE(pos('lanTicks'))+546)>>>0,pos('lanTicks'));
   else assert.fail('Unexpected wait '+scenario);
  }
 };
 c.es=req>>4;c.bx=0;b.call('strategy');b.call('driver');c.watch=null;c.bios.input=origInput;c.bios.interrupt=origInt;
 return {status:r.readUInt16LE(req+3),length:r.readUInt16LE(req+18),stage};
}
{
 const b=make(),old15=b.ram.readUInt32LE(0x15*4),oldMask=b.ram[0x421];
 const x=issue(b,payload(),'allow');assert.equal(x.status,0x100);assert.equal(x.length,28);assert.equal(x.stage,2);
 assert.deepEqual(b.mem.subarray(pos('lanIP'),pos('lanIP')+4),addr);
 assert.deepEqual(b.mem.subarray(pos('savedIP'),pos('savedIP')+8),Buffer.concat([addr,mask]));
 assert.equal(b.ram.readUInt32LE(0x15*4),old15);assert.equal(b.ram[0x421],oldMask);
 assert.equal(b.mem[pos('lanSlot')],0);assert.equal(b.mem[pos('idleLock')],0);assert.equal(b.mem[pos('leaseState')],0);
}
for(const scenario of ['esc','timeout','clockStopped','early','held','software','lost','packetVector']){
 const b=make(),before=Buffer.from(b.mem.subarray(pos('lanIP'),pos('lanIP')+4));
 const x=issue(b,payload(),scenario);assert.equal(x.status,0x8103,scenario);assert.equal(x.length,0,scenario);
 assert.deepEqual(b.mem.subarray(pos('lanIP'),pos('lanIP')+4),before,scenario);
 assert.equal(b.mem[pos('lanSlot')],0);assert.equal(b.mem[pos('idleLock')],0);
}
for(const name of ['tcpState','skArmed','umMode','leaseState','vwState','pfActive','leState']){
 const b=make();b.mem[pos(name)]=1;assert.equal(issue(b,payload()).status,0x8103,name);
}
for(const slot of [1,2,3]){
 const b=make();b.mem[pos('lanSlot')]=slot;const before=Buffer.from(b.mem.subarray(pos('lanBuf'),pos('lanBuf')+128));
 assert.equal(issue(b,payload()).status,0x8103,'Occupied receive slot '+slot);
 assert.equal(b.mem[pos('lanSlot')],slot);assert.deepEqual(b.mem.subarray(pos('lanBuf'),pos('lanBuf')+128),before);
}
{
 const b=make();b.mem[pos('pfAT')]=0;assert.equal(issue(b,payload()).status,0x8103,'No BIOS certification');
}
{
 const b=make();assert.equal(issue(b,payload(),'masked').status,0x8103,'Masked keyboard IRQ must refuse');
}
{
 const b=make();b.cpu.flags&=~0x200;assert.equal(issue(b,payload()).status,0x8103,'IF-clear caller must refuse');assert.equal(b.cpu.flags&0x200,0);
}
{
 const b=make();b.ram.writeUInt16LE(2,0x41a);b.ram.writeUInt16LE(4,0x41c);
 assert.equal(issue(b,payload()).status,0x8103,'A previously queued BIOS word must block approval');
}
for(const [ip,nm] of [[[0,0,0,0],[255,255,255,0]],[[127,0,0,1],[255,255,255,0]],[[192,0,2,0],[255,255,255,0]],[[192,0,2,255],[255,255,255,0]],[[192,0,2,77],[255,0,255,0]],[[192,0,2,77],[255,255,255,255]]]){
 const b=make();assert.equal(issue(b,payload(Buffer.from(ip),Buffer.from(nm))).status,0x8103,'Invalid address/mask');
}
{
 const b=make();assert.equal(issue(b,payload(),'reject',3).status,0x8103,'Read request cannot apply');
}
{
 const b=make(),bad=payload();bad[0]^=1;assert.equal(issue(b,bad).status,0x8103,'Invalid IOCTL magic');
}
{
 const b=make();assert.equal(issue(b,payload(),'allow',12,65508).status,0x100,'Exact segment end is valid');
 const x=make();assert.equal(issue(x,payload(),'reject',12,65509).status,0x8103,'Cross-segment range must fail');
}
{
 const b=boot('/TX /COM1 /BAUD=9600 /IP=192.0.2.10');b.mem[pos('lanOwner')]=2;
 b.mem.fill(0xcc,b.limit);assert.equal(issue(b,payload()).status,0x8103,'Non-WEB profile');
 assert.ok(b.mem.subarray(b.limit).every(x=>x===0xcc),'Non-WEB touched discarded memory');
}
console.log('SYS 1.90 static apply: physical F10 and safe failures simulated. No actual LAN, BIOS or serial used.');
