'use strict';
// Functional 8086 model only. All UART bytes are synthetic, no I/O devices.
const assert=require('node:assert/strict');
const {CPU}=require('../lab/cpu');
const assemble=require('./source/assemble');
const source=`%define APP190\n%include "CRCSPAN.INC"\ncpu 8086\nbits 16\norg 0\nuGet:\n int 0xf1\n ret\nuPut:\n int 0xf2\n ret\n%include "SLINK181.INC"\n`;
const {bytes,symbols}=assemble(source);
const at=n=>{assert.ok(symbols.has(n),n);return symbols.get(n)};
const seg=0x2400, base=seg<<4;
let incoming=[],sent=[],capacity=0,getCalls=0,putCalls=0;
const cpu=new CPU({interrupt(n,c){
  if(n===0xf1){getCalls++;if(!incoming.length)c.flag(1,true);else{c.al=incoming.shift();c.flag(1,false)}return}
  if(n===0xf2){putCalls++;if(capacity===0)c.flag(1,true);else{sent.push(c.al);capacity--;c.flag(1,false)}return}
  throw Error('Unexpected interrupt '+n);
}});
const m=cpu.mem.subarray(base,base+65536);bytes.copy(m);
cpu.cs=cpu.ds=cpu.es=cpu.ss=seg;cpu.sp=0xf000;cpu.bp=0x3456;
function call(name,initialIF=true){
  cpu.flag(512,initialIF);cpu.flag(1024,false);
  const old={sp:cpu.sp,bp:cpu.bp,es:cpu.es,ss:cpu.ss};cpu.push(0xffff);cpu.ip=at(name);
  const limit=cpu.steps+1000000;
  while(cpu.ip!==0xffff){if(cpu.steps>limit)throw Error('Timeout '+name+' '+cpu.state);cpu.step()}
  assert.equal(cpu.sp,old.sp);assert.equal(cpu.bp,old.bp);assert.equal(cpu.es,old.es);assert.equal(cpu.ss,old.ss);
  assert.equal(!!(cpu.flags&512),initialIF,name+' changed IF');
  return !!(cpu.flags&1);
}
function crc(a){let c=65535;for(const b of a){c^=b;for(let j=0;j<8;j++)c=c&1?(c>>>1)^0xa001:c>>>1}return c}
function wire(kind,seq,data){const h=Buffer.alloc(13);h[0]=0xa5;h[1]=0x5a;h[2]=kind;h.writeUInt16LE(seq,3);h.writeUInt16LE(data.length,5);const b=Buffer.concat([h,data]);const t=Buffer.alloc(2);t.writeUInt16LE(crc(b.subarray(2)));return Buffer.concat([b,t])}
function read(){getCalls=0;const fail=call('slRead');assert.ok(getCalls<=48);return !fail}
function tx(kind,seq,data,initialIF=true){
  const ptr=0x8000;data.copy(m,ptr);cpu.al=kind;cpu.dx=seq;cpu.si=ptr;cpu.cx=data.length;
  assert.equal(call('slStart',initialIF),false);sent=[];
  for(let n=0;n<100&&m[at('slBusy')];n++){
    capacity=n%5===0?0:n%5===1?1:200;putCalls=0;call('slPump',initialIF);assert.ok(putCalls<=64);
  }
  assert.equal(m[at('slBusy')],0);return Buffer.from(sent);
}
call('slReset');
for(const n of [0,1,2,31,32,64,127,512,540]){
 const data=Buffer.alloc(n);for(let i=0;i<n;i++)data[i]=(i*71+13)&255;
 const out=tx(0x81,0x42a5,data,!!(n&1));assert.deepEqual(out,wire(0x81,0x42a5,data),'wire length '+n);
 if(n<=32){incoming=Array.from(out);assert.equal(read(),true);assert.equal(m[at('slKind')],0x81);assert.equal(m.readUInt16LE(at('slSeq')),0x42a5);assert.equal(m.readUInt16LE(at('slLen')),n);assert.deepEqual(m.subarray(at('slData'),at('slData')+n),data)}
}
// Full TX queue makes no progress; no replay when capacity returns.
call('slReset');cpu.al=3;cpu.dx=4;cpu.si=0x8000;cpu.cx=4;assert.equal(call('slStart'),false);
const saved=Buffer.from(m.subarray(at('slTxHead'),at('slTxHead')+5));
assert.equal(call('slStart'),true);assert.deepEqual(m.subarray(at('slTxHead'),at('slTxHead')+5),saved);
capacity=0;sent=[];call('slPump');assert.equal(m.readUInt16LE(at('slTxPos')),0);assert.equal(m[at('slBusy')],1);
capacity=100;call('slPump');assert.equal(m[at('slBusy')],0);assert.deepEqual(Buffer.from(sent),wire(3,4,m.subarray(0x8000,0x8004)));
cpu.cx=541;assert.equal(call('slStart'),true);cpu.cx=2;cpu.si=0xffff;assert.equal(call('slStart'),true);
// A payload ending exactly at the segment boundary is valid.
cpu.al=0x66;cpu.dx=0x2468;cpu.si=0xfffe;cpu.cx=2;m[0xfffe]=0x42;m[0xffff]=0x77;
assert.equal(call('slStart'),false);sent=[];capacity=100;call('slPump');
assert.equal(m[at('slBusy')],0);assert.deepEqual(Buffer.from(sent),wire(0x66,0x2468,Buffer.from([0x42,0x77])));
// Oversized frame and corrupt CRC do not deliver; following good frame does.
call('slReset');const bad=wire(4,5,Buffer.from([1,2,3]));bad[bad.length-1]^=1;
const oversized=Buffer.from([0xa5,0x5a,1,0,0,33,0,0,0,0,0,0,0]);
const good=wire(9,0x1234,Buffer.from([0xa5,0x5a,0,255]));
incoming=[0x99,0xa5,0xa5,...oversized,...bad,...good];assert.equal(read(),false);assert.equal(read(),true);
assert.equal(m[at('slKind')],9);assert.equal(m.readUInt16LE(at('slSeq')),0x1234);
assert.deepEqual(m.subarray(at('slData'),at('slData')+4),Buffer.from([0xa5,0x5a,0,255]));
call('slErase');assert.ok(m.subarray(at('slData'),at('slData')+32).every(x=>x===0));
// Work budget limits synchronization scanning and partial input can resume.
call('slReset');incoming=[...Array(60).fill(0),...good];assert.equal(read(),false);assert.equal(getCalls,48);assert.equal(read(),true);
call('slReset');incoming=Array.from(good.subarray(0,5));assert.equal(read(),false);incoming=Array.from(good.subarray(5));assert.equal(read(),true);
// A CRC high byte equal to the sync first byte can start a new frame.
call('slReset');incoming=[...bad.subarray(0,-1),0xa5,...good.subarray(1)];assert.equal(read(),true);
console.log('SLINK181: 8086 binary RX/TX, CRC, budgets, backpressure, recovery and IF passed. No hardware or network.');
