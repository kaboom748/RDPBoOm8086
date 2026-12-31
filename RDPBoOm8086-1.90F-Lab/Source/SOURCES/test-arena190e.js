'use strict';
// Verify the transitions between occupants of the 1.90F shared workspace.
// Run normally, with --com-only and with --boot-stack. All peers are models.
const assert=require('node:assert/strict');
const {setup}=require('./skvm181-fixture');
const {request,key,handshake,textFrame,fragment}=require('./view-test-peer');
const compact=process.argv.includes('--com-only');
const bootStack=process.argv.includes('--boot-stack');
assert.ok(!compact||!bootStack,'--boot-stack requires FULL');
let peak=0;
const zero=bytes=>bytes.every(b=>b===0);
const video=s=>s.ram.subarray(0xa0000,0xc0000);
const arena=s=>s.mem.subarray(s.p('pfArena'),s.p('kvmStoreEnd'));
const store=s=>s.mem.subarray(s.p('tcpStore'),s.p('kvmStoreEnd'));
function guard(s){
  if(bootStack){
    const top=s.p('idleStackTop');
    assert.equal(s.getWord('lanStackTop'),top);
    assert.equal(s.get('trMode'),1);
    assert.equal(s.get('leaseState'),6);
    assert.equal(s.get('leasePhase'),1);
    assert.ok(s.f.peak>0&&s.f.peak<=768);
    peak=Math.max(peak,s.f.peak);
    assert.ok(s.mem.subarray(s.p('serialReady'),top-768).every(b=>b===0xcc));
    assert.ok(s.mem.subarray(top-768,top-s.f.peak).every(b=>b===0xa7));
  }
  assert.equal(s.getWord('ovWorkspace'),s.p('pfArena'));
  assert.equal(arena(s).length,848);
  assert.equal(store(s).length,compact?1280:1536);
  assert.equal(s.getWord('residentCount'),s.p('kvmRunEnd'));
  assert.ok(s.mem.subarray(s.p('kvmRunEnd')).every(b=>b===0xcc),'Overrun into discarded INIT');
}
function prompt(s,before){
  guard(s);
  assert.equal(s.get('pfActive'),1);
  assert.equal(s.get('popArmed'),1);
  assert.equal(s.get('vwApproved'),0);
  assert.equal(s.get('ntActive'),0);
  assert.equal(s.getWord('ntSource'),0);
  assert.equal(s.v.stats.videoBytes,0);
  assert.equal(arena(s).readUInt16LE(2),0xb800);
  assert.equal(arena(s).readUInt16LE(4),s.v.origin);
  assert.equal(arena(s).readUInt16LE(10),s.v.cols+256*s.v.rows);
  assert.ok(!video(s).equals(before),'Panel was never painted');
}
function retired(s,before){
  guard(s);
  assert.equal(s.get('pfActive'),0);
  assert.ok(video(s).equals(before),'Panel did not restore the original page');
  assert.ok(zero(arena(s)),'Retained panel data after approval or cancellation');
  assert.deepEqual(s.v.stats.keyStores,[]);
}
function dropped(s){
  guard(s);
  for(const name of ['pfActive','skLive','vwApproved','tdAccess','ntActive','tcpState'])
    assert.equal(s.get(name),0,name);
  assert.ok(zero(store(s)),'Previous session still present in the shared workspace');
}
if(!compact)for(const accept of [false,true]){
  const s=setup({dual:true,allowNetwork:true,at:true,keys:[],mss:1460,rows:60,page:1,bootStack});
  const {f,v}=s,before=Buffer.from(video(s));
  assert.match(s.command('AUTO'),/COM listening/);
  // A maximum length HTTP request occupies the entire future panel first.
  const req=request(key,'text');
  const filler='X-Pad: '+'x'.repeat(1536-req.length-9)+'\r\n\r\n';
  const data=Buffer.concat([req.subarray(0,-2),Buffer.from(filler)]);
  assert.equal(data.length,1536);
  f.open();
  assert.equal(f.client(data.subarray(0,1460)).flags,0x10);
  assert.ok(store(s).subarray(0,1460).equals(data.subarray(0,1460)));
  const wait=f.client(data.subarray(1460));
  assert.deepEqual(wait.payload,Buffer.concat([handshake(key),textFrame('WAIT')]));
  assert.equal(s.get('pfActive'),0);
  assert.equal(v.ack(wait),undefined);
  for(let i=0;i<36;i++)assert.equal(f.tick(1),undefined);
  prompt(s,before);

  // Masked 125-byte PING. Receive all but the final byte, then make the
  // local decision while the peer and a competing serial HELLO are pending.
  const body=Buffer.from(Array.from({length:125},(_,i)=>(i*37+91)&255));
  const mask=[3,21,253,44];
  const ping=Buffer.from([0x89,0xfd,...mask,...body.map((b,i)=>b^mask[i&3])]);
  const gap=store(s).subarray(515,688);
  gap.fill(0x79);
  s.hello();
  assert.equal(f.client(ping.subarray(0,130)).flags,0x10);
  assert.equal(s.get('skLive'),0);
  assert.equal(s.getWord('tcpCtlUsed'),130);
  assert.deepEqual(store(s).subarray(384,514),ping.subarray(0,130));
  prompt(s,before);
  if(!accept){
    s.localKey(1);
    assert.equal(f.tick(1).flags,0x14,'Partial control must be reset on Esc');
    retired(s,before);
    dropped(s);
    assert.equal(v.stats.videoBytes,0);
    continue;
  }
  s.localKey(0x44);s.localKey(0xc4);
  assert.equal(f.tick(1),undefined);
  prompt(s,before);
  const pong=f.client(ping.subarray(130));
  assert.deepEqual(pong.payload,Buffer.concat([Buffer.from([0x8a,125]),body]));
  assert.equal(s.getWord('tcpCtlUsed'),0);
  assert.equal(s.get('vwApproved'),0,'Approval raced ahead of the PONG ACK');
  const ready=v.ack(pong);
  assert.deepEqual(ready.payload,textFrame('READY'));
  retired(s,before);
  assert.ok(gap.every(b=>b===0x79),'Control or popup wrote beyond its own bytes');
  // The same tail must now hold both a long RT fragment and 60 row hashes.
  const parts=[];
  let r=v.ack(ready);
  assert.ok(r.payload.length>1200,'Expected a payload crossing the former panel');
  for(let i=0;i<v.rows;i++){
    const {data,final}=fragment(r,!parts.length);
    parts.push(data);
    r=v.ack(r);
    if(final)break;
  }
  assert.ok(s.rt.push(Buffer.concat(parts))&&s.rt.finish(),'LAN RT checksum or baseline');
  assert.deepEqual(Buffer.from(s.rt.front.bytes),v.pixels);
  assert.deepEqual(r.payload,textFrame('K0'));
  v.ack(r);
  f.send({flags:0x14});
  dropped(s);
  assert.equal(s.get('skArmed'),1);
}

for(const pendingPacket of compact?[false]:[false,true]){
  const dual=pendingPacket||bootStack;
  const s=setup({dual,allowNetwork:dual,at:true,keys:[],rows:60,page:1,bootStack});
  const {p,mem,v,f,c}=s,before=Buffer.from(video(s));
  const rings=mem.subarray(p('uRxBuf'),p('uTxBuf')+128);
  const stackFloor=s.getWord('lanStackTop')-768;
  const separation=compact?mem.subarray(p('uTxBuf')+128,stackFloor):Buffer.alloc(0);
  const savedGap=Buffer.from(separation);
  assert.equal(rings.length,256);
  if(compact)assert.ok(p('uTxBuf')+128<=stackFloor);
  s.put('serialMode',3);
  s.start();
  for(let i=0;i<36;i++)s.tick();
  prompt(s,before);
  const packet=mem.subarray(p('lanBuf'),p('lanBuf')+1514);
  if(pendingPacket){
    // A packet driver can still own a full-sized unfinished frame while
    // serial consent and video run. It must never be used for a spare row.
    assert.ok(f.receive(0,1514));
    packet.fill(0x5a);
  }
  s.localKey(0x44);s.localKey(0xc4);
  s.until('READY',45);
  retired(s,before);
  assert.equal(s.getWord('vwWindow'),352);
  const gap=store(s).subarray(416+352/2*3,-60*4);
  assert.ok(gap.length>=96);
  gap.fill(0x39);
  const watch=c.watch,compress=p('skCompress');
  let largest=0;
  c.watch=(cpu,pc)=>{
    if(cpu.cs===s.getWord('driverSeg')&&cpu.ip===compress)largest=Math.max(largest,cpu.cx);
    watch(cpu,pc);
  };
  // Foreground permits two dense 80-column rows per fragment. The
  // alternating attributes force the compressor to try its long form.
  // Under the unfinished LAN callback only IRQ0 advances the video.
  s.until('screen',300,pendingPacket?{fg:false}:{timer:false});
  c.watch=watch;
  assert.ok(largest>=(pendingPacket?186:348)&&largest<=352,'Serial compression did not exercise the expected window');
  assert.deepEqual(Buffer.from(s.rt.front.bytes),v.pixels);
  assert.ok(gap.every(b=>b===0x39),'Compression or row hashes exceeded their bounds');
  s.until('K0',60,{fg:!pendingPacket});
  if(pendingPacket){
    assert.ok(packet.every(b=>b===0x5a),'Serial activity overwrote pending LAN data');
    assert.ok(f.receive(1,1514));
  }
  v.pixels.writeUInt16LE(0xf051,v.pixels.length-2);
  s.until('screen',180);
  assert.deepEqual(Buffer.from(s.rt.front.bytes),v.pixels);
  assert.ok(gap.every(b=>b===0x39));
  s.send(4,s.seed);
  s.tick();s.tick();
  dropped(s);
  assert.match(s.command('SOFF'),/COM released/);
  assert.ok(zero(rings),'UART queues not cleared on release');
  assert.deepEqual(separation,savedGap,'Write between UART queues and stack');
  if(bootStack){
    // Dedicated profiles must never re-enter the overwritten legacy TX
    // code, even after releasing COM and receiving a local mode command.
    const n=s.getWord('modeCount');
    s.command('WSTD');
    assert.equal(s.getWord('modeCount'),n+1);
    assert.equal(s.get('result'),0);
    guard(s);
  }
}
{
  // The synchronous, non-AT dialog still borrows 256 + 1024 bytes.
  const s=setup({dual:bootStack,allowNetwork:bootStack,bootStack});
  s.start();s.until('READY');s.v.restored();
  const ready=textFrame('READY');
  assert.deepEqual(store(s).subarray(0,ready.length),ready);
  assert.ok(zero(store(s).subarray(ready.length,1280)));
  guard(s);
}
console.log((compact?'COM':'FULL')+' 1.90F consent, shared storage, 80x60 RT integrity, queue and stack boundaries passed.'+
  (bootStack?' /AUTO simulated stack peak '+peak+'/768 bytes.':''));
