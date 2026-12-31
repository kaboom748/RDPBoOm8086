'use strict';
// Simulated USB serial bridge faults. No device, key file or host network.
const assert=require('node:assert/strict');
const {serial181Codec,serial190Order,serial181Frames,serial190Expand}=require('./serial-console181');
const {setup}=require('./skvm181-fixture');
const sid=0x894512ab,codec=serial181Codec(sid);
const data=(...bytes)=>Uint8Array.from(bytes);
const read=a=>serial181Codec().push(a)[0];
const make=(n,text='',kind=0x81)=>read(codec.pack(kind,n,Buffer.from(text)));
for(const first of [3,65534,0xfffffffe]){
 const order=serial190Order(first,sid),a=make(first,'A'),b=make(first+1,'B'),c=make(first+2,'C'),d=make(first+3,'D');
 assert.deepEqual(order.accept(d),[]);assert.deepEqual(order.accept(b),[]);assert.deepEqual(order.accept(b),[]);
 assert.deepEqual(order.accept({...a,session:1}),[]);
 assert.deepEqual(order.accept(a).map(x=>x.env),[a,b]);assert.ok(order.accept(b)[0].duplicate);
 assert.deepEqual(order.accept(c).map(x=>x.env),[c,d]);
 assert.throws(()=>order.accept({...c,payload:data(9)}),/Conflicting/);
 assert.throws(()=>order.accept(make(first+8)),/window/);
}
for(const bad of [[],[0,1],[255,0],[255,0,0,255,0,0],[0,0,1]])assert.throws(()=>serial190Expand(data(...bad)),/compressed/);
const p=codec.pack(0x81,0x12345678,data(0x81,2,65,48));
for(let i=0;i<=p.length;i++){
 const f=serial181Codec();
 assert.deepEqual([...f.push(p.slice(0,i)),...f.push(p.slice(i))],[read(p)]);
}
for(const i of [2,4,7,10,11,12,13,14,p.length-1]){
 const bad=p.slice();bad[i]^=4;assert.throws(()=>serial181Codec().push(bad),/checksum/);
}
console.log('Browser ordering across 16/32-bit wrap, duplicates, conflict, split boundaries and CRC passed.');
function live(){
 const s=setup({seed:65535,session:sid,lineBudget:52});s.start();s.until('READY');s.until('screen');s.until('K0');s.tick();return s;
}
{
 const s=live();
 s.send(1,s.seed,Buffer.from(require('./view-fixture').key));s.tick();assert.equal(s.get('skLive'),1,'Duplicate HELLO displaced approved viewer');
 assert.equal(s.getWord('slTxHi'),1);
 assert.equal(s.getWord('skInHi'),1);
 const delivered=codec.pack(3,65536,data(109,50));
 s.wire.rx(serial181Codec(sid-1).pack(3,65536,data(97,30)));
 s.tick();assert.equal(s.v.stats.keyStores.length,0);
 s.wire.rx(codec.pack(3,0,data(97,30)));s.tick();assert.equal(s.v.stats.keyStores.length,0);
 s.wire.rx(delivered);s.until('A0');s.wire.rx(delivered);
 s.send(2,65535);s.tick();s.tick();assert.deepEqual(s.v.stats.keyStores,[0x326d]);
 assert.equal(s.get('skLive'),1);
 s.wire.rx(codec.pack(3,65538,data(98,48)));s.tick();
 assert.equal(s.get('skLive'),0);assert.deepEqual(s.v.stats.keyStores,[0x326d]);
}
{
 // Input can beat the ACK of the first lock status across a USB bridge.
 const s=setup({session:sid,seed:65535});
 s.start();s.until('READY');s.until('screen');s.until('K0',30,{ack:false});
 const k=s.getWord('skOut')+65536;
 s.input([109,50]);s.tick();
 assert.equal(s.v.stats.keyStores.length,0);
 s.send(2,k);s.until('A0');assert.deepEqual(s.v.stats.keyStores,[0x326d]);
}
{
 // Lose the ACK of a key receipt. All responses must be identical.
 const s=live(),sent=[],peer=serial181Codec();
 function step(){s.tick({onTx:chunk=>sent.push(...peer.push(chunk))})}
 s.input([109,50]);for(let i=0;i<55&&sent.length<2;i++)step();
 assert.equal(sent.length,2);assert.deepEqual(sent[0],sent[1]);assert.deepEqual(s.v.stats.keyStores,[0x326d]);
 s.send(2,sent[1].seq);step();assert.equal(s.get('skLive'),1);
 assert.equal(s.get('rkMode'),2);
}
{
 // Loss during an incompletely published screen and later ACK duplicate.
 const s=live(),wire=serial181Codec(),seen=[],frames=serial181Frames();
 for(let i=0;i<s.v.pixels.length;i+=2)s.v.pixels.writeUInt16LE(0x1f41+(i%20),i);
 const order=serial190Order(s.getWord('skOut')+65536,sid);
 let first,resent=false,complete=false,wireSize=0,decoded=0;
 const onTx=bytes=>{for(const env of wire.push(bytes)){
   if(!first){first=env;continue}
   if(!resent){assert.deepEqual(env,first);resent=true}
   for(const {env:e,duplicate} of order.accept(env)){
     s.send(2,e.seq);
     if(duplicate)continue;
     if(!seen.length)s.send(2,e.seq);
     seen.push(e);wireSize+=e.payload.length;decoded+=e.kind===0x83?serial190Expand(e.payload).length:e.payload.length;
     for(const msg of frames.push(e.payload,e.kind)){
       if(msg.data instanceof ArrayBuffer){assert.ok(s.rt.push(new Uint8Array(msg.data))&&s.rt.finish());complete=true}
     }
   }
 }};
 for(let i=0;i<270&&!complete;i++)s.tick({timer:false,onTx});
 assert.ok(complete&&resent&&wireSize<decoded);
 assert.ok(Buffer.from(s.rt.front.bytes).equals(s.v.pixels));
 console.log('Slow synthetic 80x25 delta, verified: '+decoded+' payload bytes reduced to '+wireSize+' before headers.');
}
console.log('8086 ordering, stale connections, reversed ACK/input, lost block and lost receipt passed.');

for(const [base,irq,conflict] of [[0x3f8,4,true],[0x2f8,3,true],[0x3f8,3,false],[0x2f8,4,false]]){
 const s=setup({base,mouse:{type:2,irq}});
 s.start();s.until('READY');s.until('screen');s.until('K0');s.tick();
 s.input(Array(8).fill(255));
 if(conflict){
   for(let i=0;i<20&&s.get('skArmed');i++)s.tick();
   assert.equal(s.get('skArmed'),0);assert.equal(s.get('vwApproved'),0);
   assert.equal(s.get('uActive'),0);assert.deepEqual(s.v.stats.mouseCalls,[0x24]);
   assert.match(s.command('SCOM'),/IRQ in use/);
 }else{
   s.until('mouse');assert.equal(s.get('skLive'),1);assert.equal(s.get('skMouseConflict'),0);
 }
}
console.log('Synthetic INT 33h serial mouse conflicts and two independent IRQ pairs passed.');
