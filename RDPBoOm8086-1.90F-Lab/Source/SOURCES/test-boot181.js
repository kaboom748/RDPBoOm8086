'use strict';
// Actual assembled 8086 INIT/device entries, simulated BIOS/DOS/UART only.
// No host COM port, LAN, signing key or real DOS machine is accessed.
const assert=require('node:assert/strict'),{CPU}=require('../lab/cpu');
const guest=require('./source/assemble')('%include "VIEW181.ASM"');
const {bytes,symbols}=guest,pos=k=>{assert.ok(symbols.has(k),k);return symbols.get(k)};
const seg=0x1800,base=seg*16,req=0x32000,buf=0x41000,syntheticKey='AB'.repeat(16);
function boot(options,com1=0x3f8,com2=0x2f8){
 const io=[],vectors=[],regs=new Map([[0x21,255],[0x3fb,3],[0x3f9,0],[0x3fd,0x60],[0x3fc,0],
   [0x2fb,3],[0x2f9,0],[0x2fd,0x60],[0x2fc,0]]);let screen='';
 const timerIO=[];
 const hooks={0x1c:'lanTimer',0x28:'lanIdle',8:'csSafeTick',0x16:'ltPoll'};
 const cpu=new CPU({
  input(port){if(port===0x20){timerIO.push(["in",port]);return 0}io.push(['in',port]);return regs.get(port)??0},
  out(port,v){if(port===0x20){timerIO.push(["out",port,v]);return}io.push(['out',port,v]);regs.set(port,v)},
  interrupt(n,c){
   if(n===0x10&&c.ah===15){c.ax=0x5003;c.bh=1;return}
   if(n===0x10&&c.ah===14){screen+=String.fromCharCode(c.al);return}
   if(n===0x11){c.ax=0x4443;return}if(n===0x12){c.ax=638;return}
   if(n===0x13&&c.ah===8){c.dl=2;c.flag(1,false);return}
   if(n===0x15&&c.ah===0xc0){c.flag(1,true);return}
   if(n===0x14){c.ah=0;return}if(n===0x16&&c.ah===2){c.al=0;return}
   if(n===0x21){
    if(c.ah===0x30){c.ax=0x1606;return}
    if(c.ah===9){const p=c.ds*16+c.dx,end=c.mem.indexOf(36,p);assert.ok(end>=p);screen+=c.mem.toString('ascii',p,end);return}
    if(c.ah===0x34){c.bx=0x200;c.es=0x1080;return}
    if(c.ah===0x35){if(hooks[c.al]){c.bx=0x1000+c.al*4;c.es=(c.al===8||c.al===0x1c)?0xe000:0xf000;if(c.al===0x28){c.es=0xe000;c.bx=0x230;c.mem[0xe0230]=0xcf}}else{c.bx=0;c.es=0}return}
    if(c.ah===0x25){assert.equal(c.ds,seg);assert.equal(c.dx,pos(hooks[c.al]),'hook '+c.al.toString(16));vectors.push(c.al);c.wr(c.al*4,c.dx);c.wr(c.al*4+2,c.ds);return}
   }
   assert.fail('Unexpected simulated interrupt '+n.toString(16)+' '+c.state);
  }
 });
 const ram=cpu.mem,mem=ram.subarray(base,base+65536);mem.fill(0xa5);bytes.copy(mem);
 ram.writeUInt16LE(com1,0x400);ram.writeUInt16LE(com2,0x402);ram.writeUInt16LE(0x3e8,0x404);ram.writeUInt16LE(0x2e8,0x406);
 cpu.cs=0x5900;cpu.ip=0x1234;cpu.ds=0x7200;cpu.ss=0x5400;cpu.sp=0x4080;let limit=bytes.length;
 function call(entry){const prev=cpu.r.slice(),end=cpu.steps+200000;
  if(typeof entry==='number')cpu.int(entry);
  else{cpu.push(cpu.cs);cpu.push(cpu.ip);cpu.cs=seg;cpu.ip=pos(entry)}
  while(cpu.cs!==prev[9]||cpu.ip!==prev[12]){assert.ok(cpu.steps<end,'Guest timeout '+entry);assert.ok(cpu.cs!==seg||cpu.ip<limit,'Executed past retained code');cpu.step()}
  assert.deepEqual(cpu.r,prev,'Clobbered registers from '+entry);
 }
 function request(op,data=''){
  ram.fill(0,req,req+32);ram[req]=22;ram[req+2]=op;ram.write(data,buf,'ascii');
  if(op===0)ram.writeUInt16LE(buf>>4,req+20);else{ram.writeUInt16LE(buf>>4,req+16);ram.writeUInt16LE(data.length,req+18)}
  cpu.es=req>>4;cpu.bx=0;call('strategy');call('driver');assert.equal(ram.readUInt16LE(req+3),0x100);
 }
 request(0,'RDPBOOM.SYS '+options+'\r\n');limit=ram.readUInt16LE(req+14);
 // Exercise the installed idle and timer vectors. The simulated old IRQ0
 // advances the BIOS tick and chains INT 1Ch. No physical I/O is involved.
 function startTimer(){
  ram.set([0x50,0x1e,0xb8,0x40,0,0x8e,0xd8,0xff,0x06,0x6c,0,0x1f,0x58,0xcd,0x1c,0xcf],0xe1020);
  ram[0xe1070]=0xcf;
 }
 if(limit && symbols.has('skBootWait') && mem[pos('skBootWait')]===1){
  startTimer();
  call(0x28);call(8);call(8);
 }
 function echo(text){request(13);request(8,text+'\r\n');request(14)}
 return {mem,limit,io,vectors,echo,get screen(){return screen}};
}
const val=(b,k)=>b.mem[pos(k)];
// Previous resident profiles remain viable. BIOS fixture returns success.
const small=boot('/TX /BIOS');assert.equal(small.limit,pos('residentEnd'));assert.deepEqual(small.vectors,[]);
const ip=boot('/TX /BIOS /IP=192.0.2.10');assert.ok(ip.limit>=pos('pingEnd'));assert.equal(val(ip,'lanWeb'),0);
const web=boot('/TX /BIOS /IP=192.0.2.10 /WEB /KEY='+syntheticKey);assert.ok(web.limit>=pos('tcpStore')+1536);assert.equal(val(web,'lanWeb'),1);
const dhcp=boot('/TX /BIOS /DHCP /WEB /KEY='+syntheticKey);assert.ok(dhcp.limit>=pos('tcpStore')+1536);assert.equal(val(dhcp,'lanWeb'),1);
for(const options of ['/SCOM /KEY='+syntheticKey,'/SCOM /COM1 /BAUD=9600 /KEY='+syntheticKey,'/SCOM /COM2 /TX /KEY='+syntheticKey]){
 const b=boot(options);assert.ok(b.limit>=pos('tcpStore')+1536,options);assert.equal(val(b,'skOnly'),1);assert.equal(val(b,'skArmed'),0);assert.equal(val(b,'uActive'),0);
 assert.equal(b.io.length,0,'UART touched during INIT '+options);assert.ok(b.vectors.includes(8));
 b.mem.fill(0xcc,b.limit);
 b.echo('SCOM');assert.equal(val(b,'skArmed'),1,'Explicit SCOM did not arm '+options);assert.equal(val(b,'uActive'),1);assert.ok(b.io.length>0);
 b.echo('SOFF');assert.equal(val(b,'skArmed'),0);assert.equal(val(b,'uActive'),0);
 assert.ok(b.mem.subarray(b.limit).every(x=>x===0xcc),'Command accessed discarded resident memory');
}
for(const options of ['/SCOM','/SCOM /KEY=012345','/SCOM /COM0 /KEY='+syntheticKey,'/SCOM /BAUD=12345 /KEY='+syntheticKey,'/SCOM /COM3 /KEY='+syntheticKey,'/SCOM /COM4 /KEY='+syntheticKey,
 '/SCOM /BIOS /KEY='+syntheticKey,'/SCOM /IP=192.0.2.10 /KEY='+syntheticKey,'/SCOM /WEB /KEY='+syntheticKey]){
 const b=boot(options);assert.equal(b.limit,0,'Invalid options started '+options);assert.equal(b.io.length,0,'Invalid options touched UART '+options);
}
for(const [options,a,b] of [['/SCOM /COM1 /KEY='+syntheticKey,0,0x2f8],['/SCOM /COM1 /KEY='+syntheticKey,0x2f8,0x2f8],
 ['/SCOM /COM2 /KEY='+syntheticKey,0x3f8,0],['/SCOM /COM2 /KEY='+syntheticKey,0x3f8,0x3f8]]){
 const x=boot(options,a,b);assert.equal(x.limit,0,'Invalid BIOS COM mapping started');assert.equal(x.io.length,0);
}
console.log('1.81 simulated INIT: legacy/IP/WEB, serial-only consent, UART activation/release, invalid options and COM mappings passed.');
