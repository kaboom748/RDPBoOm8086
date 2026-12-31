'use strict';
// Exercise the actual driver request chain and the RDPCON /MENU state reader.
// The port & interrupts here are virtual. No application writes to a real DOS PC.
const fs=require('node:fs'),Module=require('node:module'),assert=require('node:assert/strict');
const {CPU}=require('../lab/cpu');
function fixture(compact,delayed=false){
 const f=require.resolve('./test-boot181');
 let s=fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');
 s=s.slice(0,s.indexOf('const val=(b,k)=>'));
 if(compact)s=s.replace('VIEW181.ASM','COM190.ASM');
 if(delayed)s=s.replace('c.ax=638','c.ax=641').replace('request(0,','ram.writeUInt16LE(641,0x413);request(0,')
  .replace('if(limit && symbols.has','ram.writeUInt16LE(638,0x413);if(limit && symbols.has');
 s=s.replace('return {mem,limit,','return {mem,ram,cpu,call,regs,startTimer,limit,');
 const mod=new Module(f,module);mod.filename=f;mod.paths=module.paths;
 mod._compile(s+'\nmodule.exports={boot,pos,seg,req,buf,syntheticKey,guest};',f);
 return mod.exports;
}
function exercise(compact,app){
 const {boot,pos,seg,req,buf,syntheticKey,guest}=fixture(compact);
 const get=(m,k)=>m.readUInt16LE(pos(k));
 function ioctl(b,op,data){
  const {ram:r,cpu:c,call}=b;
  r.fill(0,req,req+32);r[req]=22;r[req+2]=op;
  r.writeUInt16LE(buf>>4,req+16);r.writeUInt16LE(data.length,req+18);
  data.copy(r,buf);c.es=req>>4;c.bx=0;call('strategy');call('driver');
  const status=r.readUInt16LE(req+3),count=r.readUInt16LE(req+18);
  if(op===3&&status===0x100)r.copy(data,0,buf,buf+count);
  return {status,count};
 }
 function menu(b,expected){
  let calls=0;
  const exeSeg=0x3900,cpu=new CPU({interrupt(n,c){
   assert.equal(n,0x21);
   if(c.ax===0x3d02){c.ax=12;c.flag(1,false);return}
   if(c.ax===0x4400){c.dx=0x8080;c.flag(1,false);return}
   if(c.ax===0x4402){
    assert.equal(c.cx,77);calls++;const p=c.ds*16+c.dx;
    const r=ioctl(b,3,c.mem.subarray(p,p+c.cx));
    c.flag(1,r.status!==0x100);c.ax=r.count;return;
   }
   if(c.ah===0x3e){c.flag(1,false);return}
   assert.fail('Unexpected caller '+c.state);
  }});
  const st=k=>{assert.ok(app.symbols.has(k),k);return app.symbols.get(k)};
  const m=cpu.mem.subarray(exeSeg*16,exeSeg*16+65536);app.image.copy(m);
  m[st('cmd')]=5;cpu.mem.writeUInt16LE(0x3f8,0x400);
  cpu.cs=cpu.ds=cpu.es=cpu.ss=exeSeg;cpu.sp=app.out.readUInt16LE(16);cpu.ip=st('openState');cpu.push(0xfffe);
  while(cpu.ip!==0xfffe){assert.ok(cpu.steps<10000);cpu.step()}
  assert.equal(calls,1);
  assert.equal((cpu.flags&1)===0,expected,'Unexpected /MENU state admission');
  if(expected)assert.equal(m.readUInt16LE(st('uart')),1);
 }
 const b=boot('/COMONLY /COM1 /KEY='+syntheticKey);
 assert.equal(b.mem[pos('skArmed')],1);
 menu(b,false);b.echo('SOFF');assert.match(b.screen,/COM released/);
 menu(b,true);b.echo('SCOM');assert.equal(b.mem[pos('skArmed')],1);menu(b,false);
 console.log((compact?'COM':'FULL')+' RDPCON '+app.out.readUInt16LE(40)+' /MENU: reserved, released, reserved again.');
 if(!guest.symbols.has('idleStackTop'))return;
 const stack=pos('idleStackTop'),lo=stack-768;
 assert.ok(lo>=pos('serialReady'));assert.ok(pos('wireEnd')<=lo);
 for(const mode of ['/AUTO /DHCP','/AUTO=COM /IP=192.0.2.44','/LANONLY','/COMONLY','/OFF']){
  const s=boot(mode+' /COM1 /KEY='+syntheticKey);s.startTimer();
  assert.equal(s.limit,pos('kvmRunEnd'),mode);
  assert.equal(get(s.mem,'lanStackTop'),stack,mode);
  // Destroy all discarded code and the entire private stack. The EXE
  // snapshot and enabled local commands must remain independently live.
  s.mem.fill(0xcc,s.limit);s.mem.fill(0xa7,lo,stack);
  const queues=s.mem.subarray(pos('uRxBuf'),pos('uTxBuf')+128);
  assert.equal(queues.length,256);assert.equal(pos('uTxBuf')+128,s.limit);
  assert.equal(pos('uRxBuf'),pos('kvmStoreEnd'));
  // Parser contents are no longer executable or live, even in /OFF.
  queues.fill(0x9a);
  const original=Buffer.from(s.mem.subarray(pos('wire'),pos('wireEnd')));
  const guard=Buffer.from(s.mem.subarray(lo-8,lo));
  const step=s.cpu.step.bind(s.cpu);let low=stack;
  s.cpu.step=function(){
   if(this.cs===seg){
    assert.ok(this.ip<lo||this.ip>=stack,'Executed overwritten legacy code');
    assert.ok(this.ip<pos('tcpStore'),'Executed overlaid INIT');
   }
   if(this.ss===seg&&this.sp<=stack){assert.ok(this.sp>=lo,'Stack overflow');low=Math.min(low,this.sp)}
   return step();
  };
  for(const cmd of ['TSTA','REPORT','RAPPORT','WSTD','DMD0','DIAG','SSTA','TLAN','AUTO','ACOM','TCOM','SOFF','SCOM','TOFF','AUTO','STOP','IP','TSTA']){
   s.echo(cmd);s.call(0x28);s.call(8);
   assert.equal(get(s.mem,'lanStackTop'),stack,cmd);
   assert.deepEqual(s.mem.subarray(pos('wire'),pos('wireEnd')),original,cmd);
   assert.deepEqual(s.mem.subarray(lo-8,lo),guard,cmd);
   assert.equal(s.mem[pos('driverBusy')],0);assert.equal(s.mem[pos('idleLock')],0);
  }
  assert.ok(low<stack&&low>lo);assert.ok(s.mem.subarray(lo,low).every(x=>x===0xa7));
  assert.ok(s.mem.subarray(s.limit).every(x=>x===0xcc));
  assert.equal(get(s.mem,'modeCount'),mode==='/OFF'?0:2);
 }
 for(const mode of ['/AUTO /LOG','/AUTO=COM /LOG','/LANONLY /LOG','/COMONLY /LOG','/OFF /LOG','/WEB /DHCP /TX']){
  const s=boot(mode+' /COM1 /KEY='+syntheticKey);
  assert.equal(s.limit,pos('kvmRunEnd')+768,mode);
  assert.equal(get(s.mem,'lanStackTop'),s.limit);
  const code=Buffer.from(s.mem.subarray(pos('serialReady'),pos('serialOpen')));
  assert.equal(s.limit-768,pos('uTxBuf')+128);
  const stackBytes=s.mem.subarray(s.limit-768,s.limit);
  const guard=Buffer.from(stackBytes);
  s.mem.fill(0x79,pos('uRxBuf'),pos('uTxBuf')+128);
  if(s.mem[pos('skArmed')]){
   s.echo('SOFF');
   assert.ok(s.mem.subarray(pos('uRxBuf'),pos('uTxBuf')+128).every(x=>!x));
   assert.deepEqual(stackBytes,guard,'Queue reset spilled into appended stack');
  }
  s.echo('TSTA');s.echo('AUTO');s.echo('SSTA');s.echo('TSTA');
  assert.deepEqual(s.mem.subarray(pos('serialReady'),pos('serialOpen')),code,mode);
 }
 const high=fixture(false,true);
 for(const mode of ['/AUTO','/AUTO=COM','/LANONLY','/COMONLY','/OFF']){
  const s=high.boot(mode+' /COM1 /KEY='+syntheticKey);
  assert.equal(s.limit,pos('kvmRunEnd')+768,mode);
  s.startTimer();s.call(0x28);s.call(8);
  s.echo('TSTA');s.echo('REPORT');s.echo('AUTO');s.echo('RAPPORT');
  assert.equal(get(s.mem,'lanStackTop'),s.limit);
 }
 console.log('Stack overlay and separate /LOG or DHCP stack, guards and mode transitions passed.');
}
for(const compact of [false,true])for(const build of ['build-rdpcon138','build-rdpcon139','build-rdpcon140'])exercise(compact,require('./'+build).build());
