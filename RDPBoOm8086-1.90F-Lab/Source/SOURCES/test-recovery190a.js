'use strict';
// Exercise the assembled Full SYS, a modeled UART and a packet driver whose
// DHCP requests always fail. No host port, network or real credentials.
const assert=require('node:assert/strict');
const {serial181Codec,serial181Frames,serial190Order}=require('./serial-console181');
const {key}=require('./view-fixture');
const {setup}=require('./skvm181-fixture');
const first=0xf123cdef,second=0x78abc432,seed=0xfffe;
const timer={fg:false},ignore={fg:false,onTx(){}};
const keyBytes=Uint8Array.of(109,50);
function approved(){
 const s=setup({dhcp:true,dual:true,allowNetwork:true,at:true,keys:[],lineBudget:52,session:first,seed});
 let failed=0;
 const original=s.c.bios.interrupt;
 s.c.bios.interrupt=(n,r)=>{
   if(n===0x60&&r.ah===4){failed++;r.flag(1,true);return}
   return original(n,r);
 };
 s.put('leaseState',1);
 s.mem.fill(0,s.p('lanIP'),s.p('lanIP')+4);
 assert.match(s.command('SCOM'),/COM listening/);
 s.hello();s.until('WAIT',30,timer);
 for(let i=0;i<40;i++)s.tick(timer);
 assert.equal(s.get('popArmed'),1);assert.equal(s.get('vwApproved'),0);
 assert.equal(s.v.stats.videoBytes,0);
 s.localKey(0x44);s.localKey(0xc4);
 s.until('READY',36,timer);s.until('screen',280,timer);s.until('K0',45,timer);s.tick(timer);
 assert.equal(s.get('vwApproved'),1);
 assert.deepEqual(Buffer.from(s.rt.front.bytes),s.v.pixels);
 assert.ok(failed>0);assert.equal(s.mem.readUInt32LE(s.p('lanIP')),0);
 return s;
}
function revoked(s){
 for(const name of ['skLive','vwApproved','tdAccess','rkMode','pfActive'])assert.equal(s.get(name),0,name);
 assert.equal(s.getWord('rkWord'),0,'A pending action survived disconnect');
 assert.deepEqual(s.v.stats.keyStores,[]);
}
function rejoin(s){
 // Delayed traffic, including a duplicate initial request, must not
 // reinstate a grant or re-open the old prompt after a quiet interval.
 for(let i=0;i<40;i++)s.tick(ignore);
 revoked(s);
 assert.equal(s.get('uFault'),0);
 s.hello();s.send(3,seed+1,keyBytes);
 for(let i=0;i<20;i++)s.tick(ignore);
 revoked(s);
 // New client and parser, deliberately reusing the same sequence number
 // under a different session ID. No fragmented video crosses the fault.
 const peer=serial181Codec(second),order=serial190Order(seed,second),frames=serial181Frames(),messages=[];
 s.rt.reset();
 function send(kind,n,payload){s.wire.rx(peer.pack(kind,n,payload))}
 function onTx(chunk){
   for(const raw of peer.push(chunk)){
     assert.equal(raw.session,second);
     for(const {env,duplicate} of order.accept(raw)){
       send(2,env.seq);
       if(duplicate)continue;
       for(const msg of frames.push(env.payload,env.kind)){
         assert.ok(!msg.close);
         if(typeof msg.data==='string')messages.push(msg.data);
         else{
           assert.ok(s.rt.push(new Uint8Array(msg.data))&&s.rt.finish(),'Fresh page failed stream validation');
           messages.push('screen');
         }
       }
     }
   }
 }
 const advance=(fg=false)=>s.tick({fg,onTx});
 function until(msg,limit,fg=false){
   for(let i=0;i<limit&&!messages.includes(msg);i++)advance(fg);
   assert.ok(messages.includes(msg),'No '+msg+' on fresh session');
 }
 send(1,seed,Buffer.from(key));until('WAIT',36);
 for(let i=0;i<40;i++)advance();
 assert.equal(s.get('popArmed'),1);assert.equal(s.get('vwApproved'),0);
 assert.deepEqual(messages,['WAIT']);
 s.localKey(0x44);s.localKey(0xc4);
 until('READY',36);until('screen',280);until('K0',45);advance();
 assert.equal(s.get('vwApproved'),1);
 assert.deepEqual(Buffer.from(s.rt.front.bytes),s.v.pixels);
 s.send(3,seed+1,keyBytes);
 for(let i=0;i<6;i++)advance(true);
 assert.deepEqual(s.v.stats.keyStores,[],'Old action executed on new session');
 send(3,seed+1,Uint8Array.of(97,30));until('A0',36,true);
 assert.deepEqual(s.v.stats.keyStores,[0x1e61]);
}
for(const fault of ['overrun','ring']){
 const s=approved(),vector=s.ram.readUInt32LE(0x30);
 // Begin a long foreground delta, then interrupt it with an unprocessed key.
 for(let i=0;i<s.v.pixels.length;i+=2)s.v.pixels.writeUInt16LE(0x1e41+i%20,i);
 for(let t=0;t<12&&s.get('txState')!==2;t++)s.tick({timer:false});
 assert.equal(s.get('txState'),2);assert.equal(s.get('tcpState'),5);
 s.input(keyBytes);s.tick(timer);assert.equal(s.getWord('rkWord'),0x326d);
 if(fault==='overrun'){
   // An application delays the modeled IRQ past a second incoming byte.
   const flags=s.c.flags;
   s.c.flags&=~0x200;s.wire.rx([0xa5,0x5a]);s.c.flags=flags;
   s.wire.rx([2]);
   assert.ok(s.wire.uart.overruns>0);assert.equal(s.get('uFault')&1,1);
 }else{
   s.wire.rx(Buffer.alloc(128));
   assert.equal(s.get('uFault')&2,2);
 }
 s.tick(ignore);revoked(s);
 assert.equal(s.get('skArmed'),1,'Recoverable error disabled listening');
 assert.equal(s.get('uActive'),1);
 assert.equal(s.ram.readUInt32LE(0x30),vector);
 assert.equal(s.wire.uart.pic&16,0);assert.equal(s.wire.uart.ier&5,5);
 rejoin(s);
 console.log('Unleased DHCP, 9600 bps, '+fault+': consent revoked, fresh local F10, new screen and no old input.');
}
for(const action of ['STOP','chord','vector']){
 const s=approved();
 if(action==='vector'){
   const {pic,ier,mcr}=s.wire.uart;
   s.ram.writeUInt32LE(0xe0001234,0x30);
   s.tick(ignore);
   assert.equal(s.ram.readUInt32LE(0x30),0xe0001234);
   assert.equal(s.get('uFault')&8,8);
   assert.deepEqual([s.wire.uart.pic,s.wire.uart.ier,s.wire.uart.mcr],[pic,ier,mcr]);
 }else{
   if(action==='STOP')assert.match(s.command('STOP'),/COM released/);
   else{s.ram[0x417]=7;s.tick(ignore);s.ram[0x417]=0}
   assert.equal(s.get('skArmed'),0);
   assert.equal(s.get('uActive'),0);
 }
 for(let i=0;i<24;i++)s.tick(ignore);
 revoked(s);
 assert.equal(s.get('skArmed'),action==='vector'?1:0);
 console.log('Safe shutdown after '+action+' passed.');
}
