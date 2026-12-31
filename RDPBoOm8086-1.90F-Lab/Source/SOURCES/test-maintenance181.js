'use strict';
// Linked 8086 device INIT/strategy/driver entries with synthetic BIOS/UART.
// No real ports, packet driver, network, credentials, or filesystem writes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const filename=path.join(__dirname,'test-boot181.js');
let src=fs.readFileSync(filename,'utf8');
const cut=src.indexOf('const val=(b,k)=>');assert.ok(cut>0);src=src.slice(0,cut);
const old='return {mem,limit,io,vectors,echo,get screen(){return screen}};';
assert.equal(src.split(old).length,2);
src=src.replace(old,'return {mem,ram,cpu,call,limit,io,vectors,echo,get screen(){return screen}};');
src+='\nmodule.exports={boot,pos,syntheticKey};\n';
const mod=new Module(filename,module);mod.filename=filename;mod.paths=module.paths;mod._compile(src,filename);
const {boot,pos,syntheticKey}=mod.exports;
const req=0x32000,buf=0x41000;
function ioctl(b,op,input){
 const {ram,cpu,call}=b;ram.fill(0,req,req+32);ram[req]=22;ram[req+2]=op;
 ram.fill(0xa7,buf,buf+77);if(input){assert.equal(input.length,77);input.copy(ram,buf)}
 ram.writeUInt16LE(buf>>4,req+16);ram.writeUInt16LE(77,req+18);
 cpu.es=req>>4;cpu.bx=0;call('strategy');call('driver');
 return {status:ram.readUInt16LE(req+3),length:ram.readUInt16LE(req+18),data:Buffer.from(ram.subarray(buf,buf+77))};
}
function goodRead(b){const r=ioctl(b,3);assert.equal(r.status,0x100);assert.equal(r.length,77);assert.equal(r.data.toString('ascii',0,4),'RB11');return r.data}
function verify(label,options,lan){
 const b=boot(options),{mem,ram}=b,read=()=>goodRead(b);
 assert.ok(b.limit>0);assert.equal(mem[pos('skOnly')],lan?0:1);
 assert.equal(mem[pos('lanOwner')],lan?1:0);
 const before=read(),oldVector=ram.readUInt32LE(0x0c*4),beforePIC=b.io.filter(x=>x[0]==='out'&&x[1]===0x21).length;
 assert.equal(before.readUInt16LE(8),1,'Selected BIOS COM1');
 // Add a synthetic already-bound LAN state in the dual profile. This checks
 // ownership preservation, not packet-driver connectivity.
 if(lan){mem[pos('lanOwner')]=2;mem[pos('lanSlot')]=0}
 const beforeOwner=mem[pos('lanOwner')],ip=Buffer.from(mem.subarray(pos('lanIP'),pos('lanIP')+4));
 b.echo('SCOM');assert.match(b.screen,/COM listening/);assert.equal(mem[pos('skArmed')],1);assert.equal(mem[pos('uActive')],1);
 assert.equal(mem[pos('lanOwner')],beforeOwner);assert.deepEqual(mem.subarray(pos('lanIP'),pos('lanIP')+4),ip);
 const proposed=Buffer.from(before);proposed.writeUInt16LE(0x1234,18);proposed.set([192,0,2,77],34);
 for(const op of [3,12]){
  const r=ioctl(b,op,op===12?proposed:undefined);assert.equal(r.status,0x8103,'Armed IOCTL must fail '+op);assert.equal(r.length,0);
 }
 b.echo('SOFF');assert.match(b.screen,/COM released/);assert.equal(mem[pos('skArmed')],0);assert.equal(mem[pos('uActive')],0);
 assert.equal(ram.readUInt32LE(0x0c*4),oldVector,'IRQ vector restored');
 assert.ok(b.io.filter(x=>x[0]==='out'&&x[1]===0x21).length>=beforePIC+2,'PIC masked on release');
 assert.equal(b.io.filter(x=>x[0]==='out'&&x[1]===0x21).at(-1)[2],255,'Initial PIC mask restored');
 assert.equal(mem[pos('lanOwner')],beforeOwner);assert.deepEqual(mem.subarray(pos('lanIP'),pos('lanIP')+4),ip);
 const after=read();assert.equal(after.readUInt16LE(18),before.readUInt16LE(18),'Blocked write changed counters');
 const w=ioctl(b,12,proposed);assert.equal(w.status,0x100);assert.equal(w.length,77);
 const stored=read();assert.equal(stored.readUInt16LE(18),0x1234,'Maintenance counter write after release');
 if(lan)assert.deepEqual(stored.subarray(34,38),after.subarray(34,38),'Bound LAN settings remain owned by SYS');
 else assert.deepEqual(stored.subarray(34,38),Buffer.from([192,0,2,77]),'Standalone diagnostic profile saved');
 console.log(label+': local SCOM blocks maintenance IOCTL, SOFF restores it; LAN ownership preserved.');
}
verify('Serial-only','/SCOM /COM1 /BAUD=9600 /KEY='+syntheticKey,false);
verify('Dual /WEB','/TX /COM1 /BAUD=9600 /IP=192.0.2.10 /WEB /KEY='+syntheticKey,true);
{
 const b=boot('/SCOM /COM1 /BAUD=9600 /KEY='+syntheticKey);goodRead(b);b.echo('SCOM');
 assert.equal(b.mem[pos('skArmed')],1);b.ram.writeUInt16LE(0x1234,0x0c*4);
 const ioBefore=b.io.length;b.echo('SOFF');assert.match(b.screen,/COM unavailable/);
 assert.equal(b.mem[pos('skArmed')],1,'Conflict must not report release');
 assert.equal(b.mem[pos('uActive')],1);assert.equal(b.ram.readUInt16LE(0x0c*4),0x1234);
 assert.ok(!b.io.slice(ioBefore).some(x=>x[0]==='out'),'Conflict must not write UART or PIC');
 const r=ioctl(b,3);assert.equal(r.status,0x8103);assert.equal(r.length,0);
 console.log('Changed IRQ vector: SOFF refuses release and maintenance remains blocked.');
}
console.log('Actual DOS hardware and complete RDPCON network diagnostics were not exercised.');
