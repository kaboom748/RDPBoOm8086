'use strict';
// Linked SYS through the normal IRQ/screen fixture. No physical ports or LAN.
// Compare the stock one-byte 8250 with a pre-enabled 16-byte 16550A RX FIFO.
// The TX model signals THRE after each serialized byte. It does not predict
// throughput, cycle timings, a USB bridge or a particular physical adapter.
const assert=require('node:assert/strict');
const {setup}=require('./skvm181-fixture');

function attachFIFO(s,trigger){
 const {c,wire}=s,u=wire.uart,base=u.base,irq=base===0x3f8?4:3;
 const input=c.bios.input,output=c.bios.out;
 const log={reads:0,timeout:0,irq:0,causes:new Set(),largest:0};
 let timedOut=false;
 function cause(){
   if((u.ier&4)&&u.errors)return 0xc6;
   if((u.ier&1)&&u.pending.length>=trigger)return 0xc4;
   if((u.ier&1)&&u.pending.length&&timedOut)return 0xcc;
   if((u.ier&2)&&u.thre)return 0xc2;
   return 0xc1;
 }
 c.bios.input=function(port,cpu){
   if(port===base+2){
     const code=cause();log.causes.add(code);
     if(code===0xc2)u.thre=false;
     return code;
   }
   if(port===base&&!(u.lcr&128)){
     assert.ok(u.pending.length,'RBR read without data');
     timedOut=false;log.reads++;
   }
   return input.call(this,port,cpu);
 };
 c.bios.out=function(port,value,cpu){
   assert.notEqual(port,base+2,'Driver wrote FCR on an already configured UART');
   return output.call(this,port,value,cpu);
 };
 function service(){
   assert.ok(c.flags&512);assert.ok(u.mcr&8);assert.equal(u.pic&(1<<irq),0);
   assert.notEqual(cause(),0xc1);
   const {cs,ip,sp}=c,before=u.eoi;
   u.irqCount++;log.irq++;c.int(8+irq);
   for(let n=0;n<100000;n++){
     if(c.cs===cs&&c.ip===ip&&c.sp===sp){
       assert.equal(u.eoi,before+1,'One EOI per claimed IRQ');return;
     }
     c.step();
   }
   assert.fail('Simulated serial IRQ did not return');
 }
 function arrive(bytes){
   timedOut=false;
   for(const b of bytes){
     if(u.pending.length===16){u.errors|=2;u.overruns++}
     else u.pending.push(b);
   }
   log.largest=Math.max(log.largest,u.pending.length);
 }
 function idle(){
   // Advance by four character times per sub-threshold timeout. An RBR
   // read clears the timeout latch, even if other bytes are still pending.
   for(let guard=0;u.pending.length;guard++){
     assert.ok(guard<16,'FIFO not drained');
     if(cause()===0xc1){timedOut=true;log.timeout++;assert.equal(cause(),0xcc)}
     service();
   }
 }
 function group(bytes){
   const timeouts=log.timeout;
   for(let i=0;i<bytes.length;){
     const n=Math.min(bytes.length-i,16-u.pending.length);
     assert.ok(n>0,'Undrained FIFO at next group');
     arrive(bytes.subarray(i,i+n));i+=n;
     if(cause()!==0xc1)service();
   }
   idle();
   assert.ok(log.timeout-timeouts<=1,'A short FIFO tail needed multiple timeouts');
 }
 wire.rx=bytes=>{
   const before=log.reads;
   if(bytes.length===47){
     // Two full groups, 14 more bytes and a deliberately late final byte.
     group(bytes.subarray(0,46));group(bytes.subarray(46));
   }else group(bytes);
   assert.equal(log.reads-before,bytes.length,'Each input byte consumed once');
 };
 function overrun(){
   assert.equal(u.pending.length,0);
   arrive(Buffer.alloc(17,0x55));assert.equal(cause(),0xc6);service();idle();
   assert.equal(u.overruns,1);assert.ok(s.get('uLine')&2);
   assert.ok(log.causes.has(0xc6));
 }
 return {log,overrun};
}

const timer={fg:false};
let reference;
for(const profile of ['8250','16550A FIFO off',1,4,8,14]){
 const trigger=typeof profile==='number'?profile:0;
 const base=trigger===4||trigger===14?0x2f8:0x3f8;
 const s=setup({base,at:true,keys:[],lineBudget:52,session:0x90001234,seed:65534});
 const u=s.wire.uart,vector=base===0x3f8?0x30:0x2c;
 const original=s.ram.readUInt32LE(vector),pic=u.pic;
 // No FIFO-enabled bits in either single-byte mode. In particular no
 // write to FCR may turn the 16550A FIFO on, even during initial setup.
 const fifo=trigger?attachFIFO(s,trigger):null;
 if(!trigger){
  const out=s.c.bios.out,inp=s.c.bios.input;
  s.c.bios.out=function(port,value,cpu){
   assert.notEqual(port,base+2,'No FCR writes allowed in compatibility mode');
   return out.call(this,port,value,cpu);
  };
  s.c.bios.input=function(port,cpu){
   const value=inp.call(this,port,cpu);
   if(port===base+2)assert.equal(value&0xc0,0);
   return value;
  };
 }
 const receive=s.wire.rx,lengths=[];
 s.wire.rx=bytes=>{lengths.push(bytes.length);receive(bytes)};
 assert.match(s.command('SCOM'),/COM listening/);
 const status=s.command('SSTA');
 assert.match(status,/COM status 1/);
 assert.match(status,trigger?/FIFO mode ON/:/FIFO mode OFF/);
 assert.equal(s.get('uFifo'),trigger?0xc0:0);
 s.hello();
 assert.deepEqual(lengths,[47]);
 const helloIRQs=u.irqCount;
 if(fifo){
   assert.equal(helloIRQs,4,'One IRQ per scheduled 16, 16, 14, 1 byte group');
   assert.equal(fifo.log.timeout,trigger>1?1:0);
   assert.equal(fifo.log.largest,16);assert.equal(fifo.log.reads,47);
   assert.ok(fifo.log.causes.has(0xc4));
   assert.equal(fifo.log.causes.has(0xcc),trigger>1);
 }else assert.equal(helloIRQs,47);
 s.until('WAIT',36,timer);
 for(let i=0;i<40;i++)s.tick(timer);
 assert.equal(s.get('popArmed'),1);assert.equal(s.get('vwApproved'),0);
 assert.equal(s.v.stats.videoBytes,0);
 s.localKey(0x44);s.localKey(0xc4);
 s.until('READY',36,timer);s.until('screen',280,timer);s.until('K0',45,timer);
 s.tick(timer);
 assert.equal(s.get('vwApproved'),1);assert.equal(s.get('uFault'),0);
 assert.equal(u.overruns,0);assert.ok(lengths.length>4);
 assert.ok(lengths.slice(1).every(n=>n===15),'Expected ACKs after HELLO');
 assert.match(s.command('SSTA'),/COM status 2.*Last fault 00 LSR 00/);
 const screen=Buffer.from(s.rt.front.bytes);
 assert.deepEqual(screen,s.v.pixels);
 if(!trigger){if(reference)assert.deepEqual(screen,reference);else reference=screen;}
 else{
   assert.deepEqual(screen,reference,'FIFO and 8250 must reconstruct the same screen');
   assert.ok(fifo.log.causes.has(0xc2)&&fifo.log.causes.has(0xc1));
 }
 // Confirm the return path is live, then interrupt a fresh screen update.
 s.input([97,30]);s.until('A0',30);s.tick();
 assert.deepEqual(s.v.stats.keyStores,[0x1e61]);
 if(fifo){
   for(let i=0;i<s.v.pixels.length;i+=2)s.v.pixels.writeUInt16LE(0x1e41+i%20,i);
   for(let t=0;t<12&&s.get('txState')!==2;t++)s.tick({timer:false});
   assert.equal(s.get('txState'),2);
   fifo.overrun();
   s.tick({fg:false,onTx(){}});
   assert.equal(s.get('skLive'),0);assert.equal(s.get('vwApproved'),0);
   assert.equal(s.get('skArmed'),1);assert.equal(s.get('uActive'),1);
   assert.equal(s.get('skLastFault'),1);assert.ok(s.get('skLastLine')&2);
   assert.match(s.command('SSTA'),/COM status 1.*Last fault 01 LSR /);
   assert.deepEqual(s.v.stats.keyStores,[0x1e61]);
 }
 assert.match(s.command('SOFF'),/COM released/);
 assert.match(s.command('SSTA'),/COM status 0/);
 assert.equal(s.get('uActive'),0);assert.equal(s.get('skArmed'),0);
 assert.equal(u.pic,pic);assert.equal(u.ier,0);assert.equal(u.mcr,0);
 assert.equal(s.ram.readUInt32LE(vector),original);
 assert.equal(u.eoi,u.irqCount);assert.equal(u.pending.length,0);
 console.log(trigger?'16550A trigger '+trigger:profile, 'HELLO IRQs',helloIRQs,
   'timeout IRQs (session)',fifo?fifo.log.timeout:0,'F10, screen, key, SOFF passed.');
}
