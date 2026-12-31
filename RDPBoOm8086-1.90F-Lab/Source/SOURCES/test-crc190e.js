'use strict';
// Exercise the actual SYS bytes against the bitwise CRC-16/MODBUS reference.
const assert=require('node:assert/strict'),{CPU}=require('../lab/cpu');
const {build}=require('./build-view181');
function next(b,x){b^=x;for(let i=0;i<8;i++)b=(b>>>1)^((b&1)?0xa001:0);return b}
for(const compact of [false,true]){
 const {guest:g}=build(compact),cpu=new CPU({}),seg=0x1800;
 g.bytes.copy(cpu.mem,seg*16);cpu.cs=cpu.ds=cpu.es=cpu.ss=seg;
 cpu.sp=0xec00;cpu.si=0x9000;cpu.di=0x8888;cpu.cx=0x4321;
 const invoke=k=>{
   cpu.push(0xffff);cpu.ip=g.symbols.get(k);
   const limit=cpu.steps+500000;
   while(cpu.ip!==0xffff){assert.ok(cpu.steps<limit);cpu.step()}
   assert.equal(cpu.sp,0xec00);
 };
 for(let seed=0;seed<65536;seed++){
  const x=(seed>>>8)^0x5a;
  cpu.ax=0x3600+x;cpu.bx=seed;invoke('slCrcByte');
  assert.equal(cpu.bx,next(seed,x));assert.equal(cpu.ax,0x3600+x);assert.equal(cpu.cx,0x4321);assert.equal(cpu.si,0x9000);
 }
 const m=cpu.mem.subarray(seg*16,seg*16+65536);
 for(const size of [1,2,9,13,80,128,255,384,512,1536]){
   const data=Buffer.from(Array.from({length:size},(_,i)=>(i*37+51)&255));
   if(size===9)data.write('123456789');
   data.copy(m,0x9000);
   const expected=data.reduce(next,0xffff);
   if(size===9)assert.equal(expected,0x4b37);
   cpu.si=0x9000;cpu.cx=size;cpu.bx=0xffff;invoke('crcSpan');
   assert.equal(cpu.si,0x9000+size);assert.equal(cpu.cx,0);assert.equal(cpu.bx,expected);
   cpu.si=0x9000;cpu.di=cpu.si+size;invoke('frameCRC');
   assert.equal(m.toString('ascii',0x9000+size,0x9005+size),'*'+expected.toString(16).padStart(4,'0').toUpperCase());
 }
}
console.log('Full and COM 8086 CRC, 65536 states per build, record lengths and inventory formatting passed.');
