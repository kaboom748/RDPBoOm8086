'use strict';
// Isolated, functional 8086 experiment; no DOS computer or real network.
const assert=require('node:assert/strict'),fs=require('node:fs');
const path=require('node:path'),Module=require('node:module');
const assemble=require('./source/assemble');
function one(s,a,b){assert.equal(s.split(a).length,2,'Unexpected marker');return s.replace(a,b)}
function fixture(guest){
  let s=fs.readFileSync(path.join(__dirname,'test-torture-kvm170h.js'),'utf8');
  const old='const guest=require(\'./source/assemble\')(\'%include "VIEW170H.ASM"\');';
  s=one(s,old,'const guest=globalThis.__keyArbiterGuest;');
  const end=s.indexOf('// A peer cannot deliver keyboard/mouse input');
  assert.ok(end>0);s=s.slice(0,end)+'\nmodule.exports={start,tick,send,observe,poll,safeWire};\n';
  globalThis.__keyArbiterGuest=guest;
  const m=new Module(path.join(__dirname,'key-arbiter-fixture.js'),module);
  m.filename=path.join(__dirname,'key-arbiter-fixture.js');m.paths=module.paths;
  try{m._compile(s,m.filename)}finally{delete globalThis.__keyArbiterGuest}
  return m.exports;
}
const args=process.argv.slice(2);
assert.ok(args.length===0 || (args.length===1 && ['--linked','--boot-stack'].includes(args[0])),
  'Expected --linked, --boot-stack or no arguments');
// Execute the actual linked I and J images, never reconstructing a patch.
// Assembler metadata locates variables for the emulator.
const builtI=require('./build-view170i').build();
const builtJ=require('./build-view170j').build();
const base=builtI.guest,next=builtJ.guest;
assert.deepEqual(builtI.image,fs.readFileSync(builtI.file),'I on disk differs from linked source');
assert.deepEqual(builtJ.image,fs.readFileSync(builtJ.file),'J on disk differs from linked source');
assert.ok(base.bytes.includes(Buffer.from('1.70I LAB')));
assert.ok(next.bytes.includes(Buffer.from('1.70J LAB')));
assert.ok(next.symbols.has('kaHold') && next.symbols.has('kaBudget'));
assert.ok(!base.symbols.has('kaHold') && !base.symbols.has('kaBudget'));
console.log('Linked I and J match their disk images byte for byte.');
console.log('Linked J layout:',JSON.stringify({...builtJ.layout,
 added:builtJ.image.length-builtI.image.length}));
function setup(image){
  const api=fixture(image),s=api.start(0x5eed1234,3,0,186);
  s.freeze=true;
  for(let n=0;n<200&&(s.r||s.v.get('txState')!==0||s.v.get('tcpState')!==6);n++)
    if(s.r){api.observe(s,s.r);s.r=s.v.ack(s.r)}else s.r=s.w.fire();
  assert.equal(s.r,undefined);assert.equal(s.v.get('txState'),0);
  assert.equal(s.v.get('tcpState'),6);assert.equal(s.v.get('rkMode'),2);
  return {api,s};
}
function compareOne(image){
  const {api,s}=setup(image),f=s.v.f,p=f.pos;
  api.send(s,[0x6d,0x32]);
  assert.equal(f.mem.readUInt16LE(p('rkWord')),0x326d);
  if(s.r){api.observe(s,s.r);s.r=s.v.ack(s.r)}
  assert.equal(s.r,undefined,'Unexpected response before timer visit');
  for(let i=0;i<s.v.cols*s.v.rows;i++)
    s.v.pixels.writeUInt16LE(0x0700+33+(i%90),i*2);
  f.mem.writeUInt16LE((f.mem.readUInt16LE(p('lanTicks'))-3)&0xffff,p('vwSample'));
  const diagBefore={tick:f.mem.readUInt16LE(p('lanTicks')),sample:f.mem.readUInt16LE(p('vwSample')),
    cadence:f.mem[p('fvCadence')],state:s.v.get('vwState'),tcp:s.v.get('tcpState'),owner:s.v.get('lanOwner'),
    last:f.mem.readUInt16LE(p('ltLastTick')),sent:f.mem[p('pfSent')],
    active:f.mem.readUInt16LE(p('ntActive')),window:f.mem.readUInt16LE(p('vwWindow')),
    slot:f.mem[p('lanSlot')],idle:f.mem[p('idleLock')]};
  const seen=[];const oldWatch=f.cpu.watch;
  f.cpu.watch=(cpu,pc)=>{if(cpu.cs===0x2400)for(const name of ['vgTimer','vgBegin','exExpire'])
    if(cpu.ip===p(name))seen.push(name);if(oldWatch)oldWatch(cpu,pc)};
  s.r=s.w.fire();
  f.cpu.watch=oldWatch;diagBefore.seen=seen;diagBefore.afterTick=f.mem.readUInt16LE(p('lanTicks'));
  const videoBefore=!!s.r,txState=s.v.get('txState'),stores=s.v.stats.keyStores.length;
  s.w.foreground();const q=f.call('ltPoll');s.w.timer();
  if(q){assert.ok(!s.r,'Unexpected concurrent output');s.r=q}
  return {videoBefore,txState,diagBefore,stores:s.v.stats.keyStores.length-stores,
    payload:s.r?.payload?.toString('hex')||'',s,api};
}
const before=compareOne(base),after=compareOne(next);
console.log('ACKed frame boundary A/B:',JSON.stringify({
  before:{video:before.videoBefore,txState:before.txState,stores:before.stores},
  after:{video:after.videoBefore,txState:after.txState,stores:after.stores}
}));
assert.equal(before.videoBefore,true,'Baseline must begin video first');
assert.equal(before.stores,0,'Baseline unexpectedly delivered in same visit');
assert.equal(after.videoBefore,false,'Candidate should reserve first foreground opportunity');
assert.equal(after.stores,1,'Candidate must deliver exactly one key');
assert.ok(after.s.r&&after.s.r.payload.equals(Buffer.from([0x81,2,0x41,0x30])),'Missing acceptance after BIOS insertion');
for(const item of [before,after]){
  for(let i=0;i<180&&item.s.reply===0;i++)
    item.api.tick(item.s,{delay:12,foreground:true});
  if(item.s.r)item.api.observe(item.s,item.s.r);
}
console.log('Delayed video ACK A/B:',JSON.stringify({
  before:{accept:before.s.accept,denied:before.s.denied},
  after:{accept:after.s.accept,denied:after.s.denied}
}));
assert.equal(before.s.accept,0);assert.equal(before.s.denied,1);
assert.equal(after.s.accept,1);assert.equal(after.s.denied,0);

function pending(input=[0x6d,0x32]){
  const {api,s}=setup(next),f=s.v.f,p=f.pos;
  api.send(s,input);
  if(s.r){api.observe(s,s.r);s.r=s.v.ack(s.r)}
  assert.equal(s.r,undefined);
  for(let i=0;i<s.v.cols*s.v.rows;i++)s.v.pixels.writeUInt16LE(0x0700+33+(i%90),i*2);
  f.mem.writeUInt16LE((f.mem.readUInt16LE(p('lanTicks'))-3)&0xffff,p('vwSample'));
  return {api,s,f,p};
}

// No foreground service: after at most four reserved timer visits a new
// video record must proceed, even if a peer repeatedly replaces key data.
{
  const {api,s,f,p}=pending();
  const already=f.mem[p('kaBudget')];assert.ok(already<4);
  for(let i=already+1;i<=4;i++){
    const packet=s.w.fire();assert.equal(packet,undefined,'Premature video during reservation');
    assert.equal(f.mem[p('kaBudget')],i);
    // Adversarial modeled re-publication cannot reset the budget. This
    // intentionally mutates the guest fixture; it is not a TCP claim.
    f.mem.writeUInt16LE(i&1?0x326d:0x1e61,p('rkWord'));
    f.mem.writeUInt16LE(f.mem.readUInt16LE(p('lanTicks')),p('rkTick'));
    f.mem.writeUInt16LE(f.mem.readUInt16LE(p('lanTicks')+2),p('rkTickHigh'));
  }
  const packet=s.w.fire();
  assert.ok(packet&&packet.payload.length,'Video must progress after finite budget');
  assert.notEqual(s.v.get('txState'),0);
  assert.equal(s.v.stats.keyStores.length,0);
  console.log('Continuous modeled new keys: video progressed after four reserved visits.');
}

// The actual low-rate screen cadence is three ticks. A key arriving just
// after a frame must not consume its opportunity before the next frame is due.
{
  const {s,f,p}=pending();
  f.mem[p('kaBudget')]=0; // Model a freshly completed previous frame.
  f.mem.writeUInt16LE(3,p('fvCadence'));
  f.mem.writeUInt16LE(f.mem.readUInt16LE(p('lanTicks')),p('vwSample'));
  for(let n=0;n<2;n++){
    assert.equal(s.w.fire(),undefined);
    assert.equal(f.mem[p('kaBudget')],0,'Budget consumed before frame cadence');
  }
  assert.equal(s.w.fire(),undefined);
  assert.equal(f.mem[p('kaBudget')],1,'First due frame must spend one opportunity');
  console.log('Cadence 3: no budget consumed before the frame is due.');
}

// Frequent application polling in the same private tick must not consume
// timer reservations or send a request while foreground work is unsafe.
{
  const {s,f,p}=pending();assert.equal(s.w.fire(),undefined);
  const initial=f.mem[p('kaBudget')],tick=f.mem.readUInt32LE(p('lanTicks'));
  s.v.ram[0x52032]=1;s.w.foreground();
  for(let i=0;i<128;i++)assert.equal(f.call('ltPoll'),undefined);
  s.w.timer();
  assert.equal(f.mem.readUInt32LE(p('lanTicks')),tick);
  assert.equal(f.mem[p('kaBudget')],initial,'Foreground calls consumed timer budget');
  assert.equal(s.v.stats.keyStores.length,0);
  console.log('128 same-tick AH11/01 calls do not consume timer budget.');
}

// A packet callback and its attempted foreground dispatch cannot cause a
// timer-only visit in the same tick. One pending WebSocket ping is then
// processed on the next modeled timer IRQ, ahead of display arbitration.
{
  const {s,f,p}=pending();assert.equal(s.w.fire(),undefined);
  const initial=f.mem[p('kaBudget')],tick=f.mem.readUInt32LE(p('lanTicks'));
  s.v.ram[0x52032]=1;s.w.foreground();
  const r=f.client(Buffer.from([0x89,0x80,19,42,7,2]));
  assert.equal(r,undefined);assert.equal(f.mem[p('lanSlot')],2);
  assert.equal(f.mem.readUInt32LE(p('lanTicks')),tick);
  assert.equal(f.mem[p('kaBudget')],initial,'Packet callback consumed timer budget');
  s.w.timer();const pong=s.w.fire();
  assert.ok(pong&&pong.payload[0]===0x8a,'WebSocket ping did not progress');
  assert.ok(f.mem[p('kaBudget')]>=initial,'Control traffic reset key budget');
  assert.equal(s.v.stats.keyStores.length,0);
  console.log('Same-tick packet callback does not spend the timer budget.');
}

// No pending input, changing screen: candidate and installed image should
// produce the same number of complete, identical displayed frames.
function normalVideo(image){
  const {api,s}=setup(image);s.freeze=false;
  for(let i=0;i<130;i++)api.tick(s);
  if(s.r)api.observe(s,s.r);
  return {frames:s.frame,bytes:Buffer.from(s.rx.front.bytes),keys:s.v.stats.keyStores.length};
}
{
  const old=normalVideo(base),now=normalVideo(next);
  assert.ok(old.frames>0);assert.equal(now.frames,old.frames);
  assert.deepEqual(now.bytes,old.bytes);assert.equal(now.keys,0);
  console.log('No-input continuously changing video remains byte-identical.');
}

// With DOS held busy, a pending key must still expire once and never be
// replayed; screen updates must resume after that refusal.
{
  const {api,s}=pending();s.v.ram[0x52032]=1;s.freeze=false;
  let atDenial=-1;
  for(let i=0;i<220;i++){
    api.tick(s,{foreground:true});
    if(atDenial<0&&s.denied)atDenial=s.frame;
  }
  if(s.r)api.observe(s,s.r);
  assert.equal(s.accept,0);assert.equal(s.denied,1);
  assert.equal(s.v.stats.keyStores.length,0);
  assert.ok(atDenial>=0&&s.frame>atDenial,'Video failed to recover after expired key');
  console.log('DOS busy: one expiry, no replay, continued video.');
}

// Budget exhaustion may begin a video segment, but an unacknowledged
// segment must still block key insertion exactly as before.
{
  const {s,f}=pending();let packet;
  for(let i=0;i<8&&!packet;i++)packet=s.w.fire();
  assert.ok(packet&&packet.payload.length);assert.notEqual(s.v.get('txState'),0);
  s.w.foreground();const reply=f.call('ltPoll');s.w.timer();
  assert.equal(reply,undefined,'Key reply preceded video ACK');
  assert.equal(s.v.stats.keyStores.length,0,'Key inserted before video ACK');
  console.log('Unacknowledged video still blocks foreground key delivery.');
}

// Keyboard-unrelated traffic must never start the keyboard reservation.
for(const input of [null,Array(8).fill(255),[0x10,0xff]]){
  const {s}=input?pending(input):setup(next),f=s.v.f,p=f.pos;
  if(!input){
    for(let i=0;i<s.v.cols*s.v.rows;i++)s.v.pixels.writeUInt16LE(0x0700+33+(i%90),i*2);
    f.mem.writeUInt16LE((f.mem.readUInt16LE(p('lanTicks'))-3)&0xffff,p('vwSample'));
  }
  const packet=s.w.fire();
  assert.ok(packet&&packet.payload.length,'No-key/control traffic must not stall video');
  assert.equal(f.mem[p('kaBudget')],0,'Non-key input consumed the key budget');
}
console.log('No input, mouse poll and lock request do not reserve video.');

// A physical BIOS word present before the foreground visit wins. The
// reservation must not remove, replace or skip the physical key.
{
  const {s,f}=pending();
  const tail=s.v.ram.readUInt16LE(0x41c);
  s.v.ram.writeUInt16LE(0x1950,0x400+tail);
  s.v.ram.writeUInt16LE(tail===0x3c?0x1e:tail+2,0x41c);
  assert.equal(s.w.fire(),undefined);
  s.w.foreground();const response=f.call('ltPoll');s.w.timer();
  assert.ok(response&&response.payload.equals(Buffer.from([0x81,2,0x42,0x30])));
  assert.equal(s.v.stats.keyStores.length,0);
  assert.equal(s.v.ram.readUInt16LE(0x400+tail),0x1950);
  console.log('Physical queued key retains priority.');
}

// An old request must not consume any more reservation budget even if the
// sticky age flag has not yet been set by a timer observation.
{
  const {s,f,p}=pending();
  f.mem.writeUInt32LE((f.mem.readUInt32LE(p('lanTicks'))-11)>>>0,p('rkTick'));
  f.mem[p('agExpired')]=0;
  const before=f.mem[p('kaBudget')],response=s.w.fire();
  assert.equal(f.mem[p('kaBudget')],before,'Old key consumed video budget');
  assert.ok(response&&response.payload.equals(Buffer.from([0x81,2,0x42,0x30])));
  assert.equal(s.v.stats.keyStores.length,0);
  console.log('Already-old key refused without renewed budget.');
}

// Local STOP or an invalidated screen must still cancel a held key.
for(const why of ['stop','page']){
  const {s,f,p}=pending();
  assert.equal(s.w.fire(),undefined);
  if(why==='stop')f.mem[p('vwStop')]=1;else s.v.ram[0x449]=0x13;
  for(let n=0;n<80&&(why==='stop'?s.v.get('vwState')!==0:s.v.get('vwState')!==4);n++){
    const packet=s.w.fire();if(packet){s.v.f.advance(packet);s.v.f.send()}
  }
  assert.equal(s.v.get('vwState'),why==='stop'?0:4,'Failed to revoke on '+why);
  assert.equal(f.mem.readUInt16LE(p('rkWord')),0,'Held key survived '+why);
  assert.equal(s.v.stats.keyStores.length,0,'Key delivered after '+why);
}
console.log('STOP and changed video mode revoke held input.');

// ARP remains outside the video-arbitration path even when a key waits.
{
  const {s}=pending();assert.equal(s.w.fire(),undefined);
  s.w.verify(true,0x4312);s.w.verify(false,0x4313);
  console.log('Synthetic ARP and ICMP progress during reservation.');
}

// A DHCP lease still expires without an active viewer. This reproduces the
// existing clock test with the candidate image, not a full DHCP exchange.
{
  const api=fixture(next),{viewFixture}=require('./view-test-peer');
  const v=viewFixture({guest:next,fixed:false,lean:false,route:'text',keyStore:0,mouse:{},now:0xffffffe0});
  const w=api.safeWire(v);v.f.mem.writeUInt32LE(3,v.f.pos('leaseLimit'));
  w.fire();w.fire();w.fire();
  assert.equal(v.get('lanIP'),0);assert.equal(v.get('leaseState'),2);
  const last=w.frames.at(-1);assert.equal(last[23],17);assert.equal(last.readUInt16BE(36),67);
  console.log('Synthetic DHCP lease deadline progresses without a viewer.');
}
console.log('Synthetic A/B only. Not evidence of MSD or EDIT hardware behavior.');
