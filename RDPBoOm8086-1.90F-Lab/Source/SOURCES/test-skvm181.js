'use strict';
const assert=require('node:assert/strict'),{setup}=require('./skvm181-fixture');
const {key,ESC}=require('./view-fixture'),{serial181Codec}=require('./serial-console181');
if(!process.argv.includes('--slow-only')){
 const s=setup();s.start();s.until('READY');s.v.restored();s.until('screen');s.until('K0');
 assert.equal(s.get('vwApproved'),1);assert.deepEqual(Buffer.from(s.rt.front.bytes),s.v.pixels);
 s.input([109,50]);s.until('A0');assert.equal(s.v.stats.keyStores.length,1);
 s.input(Array(8).fill(255));s.until('mouse');
 s.send(4,s.seed);s.tick();s.tick();assert.equal(s.get('skLive'),0);
 assert.match(s.command('SOFF'),/COM released/);assert.equal(s.get('uActive'),0);
 console.log('Serial-only consent + full RT + locks + M + mouse status + disconnect and release passed.');
}
function live(opts={}){
 const s=setup(opts);s.start();s.until('READY');s.until('screen');s.until('K0');s.tick();
 return s;
}
function sweep(s,n,opts){for(let i=0;i<n;i++)s.tick(opts)}
function words(...ns){return ns.flatMap(n=>[n&255,n>>>8])}
if(!process.argv.includes('--slow-only')){
for(const [base,mode,page,dual] of [[0x2f8,1,2,false],[0x3f8,7,0,false],[0x3f8,3,1,true]]){
 if(dual&&process.argv.includes('--com-only'))continue;
 const s=live({base,mode,page,dual});
 assert.equal(s.rt.front.page,page);assert.deepEqual(Buffer.from(s.rt.front.bytes),s.v.pixels);
 assert.ok(s.v.stats.prompt.includes('COM TEXT'),'Wrong transport label');
 s.v.pixels.writeUInt16LE(0xf041,4);s.until('screen');
 assert.deepEqual(Buffer.from(s.rt.front.bytes),s.v.pixels);
 s.ram[0x417]=0x20;s.until('K2',120,{fg:false});
 s.input([109,50]);s.until('A2');assert.equal(s.v.stats.keyStores.length,1);
 s.input(words(320,96,120,48));s.until('mouse');assert.deepEqual(s.v.stats.mouseMoves,[[120,48]]);
 s.input(words(120,48,0x8001,0xffff));s.until('mouse');
 assert.equal(s.v.applicationMouse(3).bx&1,1);
 assert.equal(s.v.applicationMouse(3).bx&1,0);
 assert.match(s.command('STOP'),/COM released/);assert.equal(s.get('vwApproved'),0);
 assert.equal(s.get('skLive'),0);assert.equal(s.get('uActive'),0);
 console.log('COM, mode, page, LAN, delta, lock change, mouse move/click and STOP',base.toString(16),mode,page,dual);
}
{
 const s=setup({keys:[[47,ESC]]});s.start();s.until('DENIED');s.tick();s.v.restored();
 assert.equal(s.get('skLive'),0);assert.equal(s.v.stats.videoBytes,0);
 assert.equal(s.v.stats.keyStores.length,0);assert.equal(s.get('skArmed'),1);
}
{
 const s=setup();s.command('SCOM');s.hello('A'.repeat(32));sweep(s,5);
 assert.equal(s.get('skLive'),0);assert.deepEqual(s.replies,[]);
 const damaged=serial181Codec().pack(1,s.seed,Buffer.from(key));damaged[12]^=1;s.wire.rx(damaged);
 sweep(s,3);assert.equal(s.get('skLive'),0);assert.ok(s.mem.subarray(s.p('slData'),s.p('slData')+32).every(b=>!b));
 s.hello();s.until('WAIT');s.send(3,(s.seed+1)&65535,[109,50]);
 s.tick({fg:false});s.tick({fg:false});assert.equal(s.get('skLive'),0);assert.equal(s.v.stats.videoBytes,0);
}
{
 const s=setup();s.command('SCOM');s.hello();s.until('WAIT',30,{ack:false});sweep(s,190,{ack:false});
 assert.equal(s.get('skLive'),0);assert.equal(s.get('vwApproved'),0);
 assert.equal(s.v.stats.ticks,0);assert.equal(s.v.stats.videoBytes,0);
 s.hello();sweep(s,3);assert.equal(s.get('skLive'),0,'Stale HELLO reopened the prompt');
 s.hello(key,0x9876);s.until('WAIT');s.until('READY');s.until('K0');s.tick();
 assert.equal(s.v.stats.taken.length,1);
}
{
 const s=live();s.ram[0x52032]=1;s.input([109,50]);s.until('B0');
 s.ram[0x52032]=0;sweep(s,25);assert.equal(s.v.stats.keyStores.length,0);
 assert.equal(s.getWord('rkWord'),0);
 s.send(3,(s.seed+1)&65535,[109,50]);sweep(s,3);
 assert.equal(s.get('skLive'),1);assert.equal(s.v.stats.keyStores.length,0);
}
{
 const s=live();s.ram[0x449]=0x13;s.until('PAUSE',60,{fg:false});
 assert.equal(s.get('tdAccess'),0);s.input([109,50]);sweep(s,4,{fg:false});
 s.ram[0x449]=3;s.rt.reset();s.until('READY',60,{fg:false});s.until('screen',200,{fg:false});s.until('K0',30,{fg:false});
 s.input([255,255]);s.until('K0');s.tick();assert.equal(s.get('rkMode'),2);
 assert.equal(s.v.stats.keyStores.length,0);s.ram[0x417]=7;s.tick({fg:false});
 assert.equal(s.get('skArmed'),0);assert.equal(s.get('vwApproved'),0);
}
console.log('Serial refusals, CRC and key checks, no WAIT ACK, reconnection, expiry, duplicate, PAUSE/barrier and physical STOP passed.');


for(const [p,b] of [[3,0x3f8],[2,0x3f8],[1,0x2f8],[4,0x2f8]]){
 const s=setup({dual:true,base:b});s.word('uart',p);assert.match(s.command('SCOM'),/COM unavailable/);
 assert.equal(s.get('uActive'),0);assert.equal(s.get('skArmed'),0);
}
for(const outcome of ['allow','esc','close','idle']){
 const s=setup({at:true,keys:[]}),opts={fg:false};
 const before=Buffer.from(s.ram.subarray(0xa0000,0xc0000));
 const prior=s.ram.readUInt32LE(0x54);
 s.start();sweep(s,36,opts);
 assert.equal(s.get('pfActive'),1);assert.equal(s.get('popArmed'),1);
 assert.equal(s.get('vwApproved'),0);
 assert.ok(!s.ram.subarray(0xa0000,0xc0000).equals(before));
 assert.ok(s.replies.every(r=>r==='WAIT'));
 if(outcome==='allow'||outcome==='esc'){
   const scan=outcome==='allow'?0x44:1;s.localKey(scan);if(outcome==='allow')s.localKey(scan|128);
 }else if(outcome==='close')s.send(4,s.seed);
 if(outcome==='allow')s.until('READY',45,opts);
 else if(outcome==='close')sweep(s,4,opts);
 else s.until('DENIED',560,opts);
 assert.ok(s.ram.subarray(0xa0000,0xc0000).equals(before),'Popup restoration '+outcome);
 assert.equal(s.ram.readUInt32LE(0x54),prior);assert.equal(s.get('pfActive'),0);
 if(outcome==='allow'){
   s.until('screen',220,opts);s.until('K0',60,opts);
   assert.deepEqual(Buffer.from(s.rt.front.bytes),s.v.pixels);
 }else{
   s.tick(opts);assert.equal(s.get('skLive'),0);assert.equal(s.get('vwApproved'),0);
   assert.ok(!s.replies.includes('screen'));
 }
 assert.equal(s.v.stats.keyStores.length,0);
 console.log('Timer-only popup on simulated AT',outcome);
}
}

// Limit the transmitter to approximately 9600 8N1 per BIOS tick.
// This models line capacity, not instruction timings or a USB bridge.
for(const action of ['key','mouse','busy']){
 const s=live({lineBudget:52}),opts={timer:false};
 assert.equal(s.getWord('vwWindow'),196);
 for(let j=0;j<s.v.pixels.length;j+=2)s.v.pixels.writeUInt16LE(0x1e41+j%20,j);
 for(let t=0;t<10&&s.get('txState')!==2;t++)s.tick(opts);
 assert.equal(s.get('txState'),2,'A nonfinal foreground video record');
 assert.equal(s.get('tcpState'),5,'Not yet acknowledged');
 const n=s.replies.length;
 if(action==='busy')s.ram[0x52032]=1;
 s.input(action==='mouse'?Array(8).fill(255):[109,50]);
 const receipt=action==='mouse'?'mouse':action==='busy'?'B0':'A0';
 s.until(receipt,action==='busy'?20:9,action==='busy'?{fg:false}:undefined);
 assert.equal(s.replies[n],receipt,'Independent reply ahead of full delta');
 assert.equal(s.get('txState'),2);s.ram[0x52032]=0;
 assert.equal(s.v.stats.keyStores.length,Number(action==='key'));
 s.until('screen',240,opts);
 assert.ok(Buffer.from(s.rt.front.bytes).equals(s.v.pixels),'Bad image after '+action);
 console.log('9600 bps simulated line limit, between fragments:',action);
}

{
 const s=setup();s.command('SCOM');
 const bytes=serial181Codec().pack(1,s.seed,Buffer.from(key));
 s.wire.rx(bytes.subarray(0,20));s.tick();
 assert.notEqual(s.get('slRxState'),0);sweep(s,40);
 assert.ok(s.mem.subarray(s.p('slData'),s.p('slData')+32).every(b=>!b));
 assert.equal(s.get('skLive'),0);s.hello();s.until('WAIT');s.until('K0');s.tick();
 const damaged=serial181Codec().pack(3,s.seed+1,Uint8Array.of(109,50));damaged[8]^=1;
 s.wire.rx(damaged);s.input([109,50]);sweep(s,3);
 assert.equal(s.get('skLive'),0);assert.equal(s.v.stats.keyStores.length,0);
 assert.equal(s.get('vwApproved'),0);assert.equal(s.get('skArmed'),1);
}
{
 const s=live();s.ram.writeUInt32LE(0xe0001234,0x30);
 s.tick({fg:false});assert.equal(s.get('skLive'),0);assert.equal(s.get('vwApproved'),0);
 assert.equal(s.get('uFault')&8,8);assert.equal(s.get('skArmed'),1);
 assert.equal(s.ram.readUInt32LE(0x30),0xe0001234);assert.equal(s.v.stats.keyStores.length,0);
}
console.log('Partial HELLO expiry, corrupted command and IRQ conflict passed.');
