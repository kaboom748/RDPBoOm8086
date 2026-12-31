'use strict';
// Deterministic, private 8086 torture harness. All Ethernet, keyboard,
// PIC, video, DOS and mouse devices are simulated. It assembles the
// actual 1.70H source; it opens no socket, serial port, key or real device.
// Native mouse callbacks and hardware-direct apps are not simulated.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const {viewFixture,fragment,textFrame,request,key,F10}=require('./view-test-peer');
const guest=require('./source/assemble')('%include "VIEW170H.ASM"');
const bootStack=process.argv.includes('--boot-stack')&&guest.symbols.has('idleStackTop');
const receiver=new Function(require('./net-runs').decoder+'\nreturn streamReceiver;')();

// Reuse the known IRQ0 fixture, but select the real H handler and advance
// a simulated BIOS BDA clock independently of whether INT 1Ch is chained.
let wireSource=fs.readFileSync(path.join(__dirname,'test-clock170c.js'),'utf8');
function rewrite(from,to){assert.ok(wireSource.includes(from),from);wireSource=wireSource.replace(from,to)}
rewrite("pos('ltTick'),8*4","pos('csSafeTick'),8*4");
rewrite('let depth=0,record,ports,mask,frames=[],again=false;',
 'let chainOneC=true,realAdvance=true,depth=0,record,ports,mask,frames=[],again=false;');
rewrite("const before=frames.length,now=f.now,lock=get('idleLock'),busy=get('driverBusy');",
 "const before=frames.length,now=f.now,lock=get('idleLock'),busy=get('driverBusy'),previousAdvance=realAdvance;realAdvance=advance;");
rewrite('advance?0xe0000290:0xe0000292','advance&&chainOneC?0xe0000290:0xe0000292');
rewrite('({record,ports,mask,again}=snap);depth--;ticks++;',
 '({record,ports,mask,again}=snap);depth--;realAdvance=previousAdvance;ticks++;');
rewrite('if(depth&&c.cs===seg){',
 'if(depth&&realAdvance&&c.cs===0xe000&&c.ip===(chainOneC?0x0290:0x0292)){'+
 'let t=ram.readUInt32LE(0x46c)+1;if(t>=0x1800b0)t=0;ram.writeUInt32LE(t,0x46c)}\n   if(depth&&c.cs===seg){');
rewrite('return {fire,frames,queue,verify,foreground:',
 'return {fire,frames,queue,verify,chain:(enabled)=>{chainOneC=enabled},foreground:');
rewrite('module.exports={wire};','module.exports={wire,stats:()=>({peak,caller,nested,ticks})};');
const wireModule=new Module(path.join(__dirname,'torture-wire.js'),module);
wireModule.filename=path.join(__dirname,'torture-wire.js');wireModule.paths=module.paths;
wireModule._compile(wireSource,wireModule.filename);const safeWire=wireModule.exports.wire;

function random(seed){let x=seed>>>0;return n=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)%n}}
const mask=[19,42,7,2];
function masked(bytes,opcode=2){return Buffer.from([0x80|opcode,0x80|bytes.length,...mask,...bytes.map((x,i)=>x^mask[i&3])])}
const poll=()=>Array(8).fill(255);
const words=(a,b,c,d)=>[a&255,a>>8,b&255,b>>8,c&255,c>>8,d&255,d>>8];
function mouseMove(m,x,y){return words(m.x,m.y,x,y)}
function mouseClick(m,button){return words(m.x,m.y,0x8000|button,0xffff)}
function mouseDrag(m,x,y){return words(m.x,m.y,x|0x8000,y)}
function textPacket(r){return r&&r.payload.length&&(r.payload[0]&127)===1}
function dataPacket(r){return r&&r.payload.length&&(r.payload[0]&127)!==1&&(r.payload[0]&127)!==8&&(r.payload[0]&127)!==9&&(r.payload[0]&127)!==10}

function start(seed,mode,page,mss){
 const rng=random(seed),v=viewFixture({guest,lean:false,fixed:!bootStack,bootStack,mode,page,route:'text',mss,keyStore:0,foreground:true,
  mouse:{type:4,x:320,y:96,maxX:639,maxY:199}}),w=safeWire(v),rx=receiver();
 v.ram.writeUInt32LE(100,0x46c);w.foreground();
 const ready=v.approve();w.timer();let r=v.ack(ready),parts=[],final=false,segments=0;
 for(let i=0;i<250&&!final;i++){
  if(!r){r=w.fire();continue}
  if(r.payload.equals(textFrame('LIVE'))){r=v.ack(r);continue}
  const p=fragment(r,!parts.length);parts.push(p.data);segments++;
  if(p.final){final=true;break}
  for(let n=rng(3);n>0;n--)assert.equal(w.fire(),undefined,'baseline ACK delay');
  r=v.ack(r);
 }
 assert.ok(final,'baseline did not complete');assert.ok(rx.push(Buffer.concat(parts)));assert.ok(rx.finish());
 r=v.ack(r);let count=0;
 for(let i=0;i<80&&(!r||!r.payload.equals(textFrame('K0')));i++){
  if(r)r=v.ack(r);else r=w.fire();
 }
 assert.ok(r&&r.payload.equals(textFrame('K0')),'no initial K status');
 r=v.ack(r);
 return {rng,v,w,rx,r,parts:[],segments,frame:0,changed:0,pong:0,reply:0,
  keys:0,mouseReports:0,denied:0,accept:0,mouseActions:0,appPolls:0,syntheticPresses:0,
  delayed:0,lost:0,ticks:0,frameCounter:0,rxCursor:null,txOps:0,initialKeys:v.stats.keyStores.length,
  pauses:0,readies:0,keyStatuses:0,freeze:false};
}

function observe(s,r){
 if(!r||!r.payload.length)return;
 const p=r.payload;
 if((p[0]&127)===10){s.pong++;return}
 if(p.equals(textFrame('A0'))){s.accept++;s.reply++;return}
 if(p.equals(textFrame('B0'))){s.denied++;s.reply++;return}
 if(p.length===8&&p[0]===130&&p[1]===6){s.mouseReports++;s.reply++;return}
 if(p.equals(textFrame('PAUSE'))){s.pauses++;s.parts=[];s.rx=receiver();return}
 if(p.equals(textFrame('READY'))){s.readies++;return}
 if(p.equals(textFrame('K0'))){s.keyStatuses++;return}
 if(textPacket(r))return;
 if(!dataPacket(r))return;
 const frag=fragment(r,!s.parts.length);s.parts.push(frag.data);
 if(frag.final){
  assert.ok(s.rx.push(Buffer.concat(s.parts)),'CRC/order rejected');assert.ok(s.rx.finish());
  s.parts=[];s.frame++;
 }
}
function changeScreen(s){
 const row=s.ticks%s.v.rows,cols=s.v.cols;
 for(let x=0;x<cols;x++)s.v.pixels.writeUInt16LE(0x0700+33+((s.ticks+x)%90),row*cols*2+x*2);
 s.changed++;
}
function pulse(s){if(!s.freeze)changeScreen(s);s.ticks++;return s.w.fire()}
function tick(s,{delay=0,lose=false,foreground=false}={}){
 if(s.r){
  const original=s.r;observe(s,original);
  const hold=lose?40:delay;let retry;
  for(let i=0;i<hold;i++){const q=pulse(s);
   if(q){assert.equal(q.seq,original.seq,'unsolicited output before ACK');assert.deepEqual(q.payload,original.payload,'retransmission changed');retry=q}
  }
  if(lose){assert.ok(retry,'lost ACK did not trigger retransmission');s.lost++}
  if(delay)s.delayed++;
  s.r=s.v.ack(retry||original);
 }else s.r=pulse(s);
 if(foreground){
  s.w.foreground();const q=s.v.f.call('ltPoll');s.w.timer();
  if(q){assert.ok(!s.r,'overlapping foreground packet');s.r=q}
 }
}
function send(s,bytes,opcode=2){
 if(s.r){observe(s,s.r);s.v.f.advance(s.r);s.r=undefined}
 s.r=s.v.f.client(masked(bytes,opcode));
 s.txOps++;
}
function appPoll(s){
 const physical=s.v.mouse.buttons&7,reply=s.v.applicationMouse(3);s.appPolls++;
 if((reply.bx&7)!==physical){
  assert.equal(physical,0,'Synthetic press overrode a physical button');
  assert.equal(s.v.get('vwApproved'),1);assert.equal(s.v.get('vwStop'),0);
  assert.equal(s.v.get('tdAccess'),1);s.syntheticPresses++;
 }
}
function waitReply(s,target,max=180,physical){
 for(let i=0;i<max&&s.reply<target;i++){
  if(physical&&i===2)physical(s.v.mouse);
  const foreground=(i%2)===0;
  tick(s,{delay:s.rng(4),foreground});
  if(s.v.get('mcStatus')===64&&i%3===0){
    appPoll(s);
  }
 }
 assert.equal(s.reply,target,'command did not receive exactly one response');
}

// A peer cannot deliver keyboard/mouse input or read a video page while
// the request is waiting for a real local F10 decision.
{
 const v=viewFixture({guest,lean:false,fixed:!bootStack,bootStack,mode:3,page:0,route:'text',
  keys:[],keyStore:0,mouse:{type:4,x:320,y:96},foreground:true});
 const w=safeWire(v);w.timer();const hello=v.open();
 assert.equal(v.get('vwApproved'),0);assert.equal(v.stats.videoBytes,0);
 v.f.advance(hello);const result=v.f.client(masked([0x61,0x1e]));
 for(let i=0;i<30&&v.f.state;i++)w.fire();
 assert.equal(v.get('vwApproved'),0);assert.equal(v.get('tdAccess'),0);
 assert.deepEqual(v.stats.keyStores,[]);assert.deepEqual(v.stats.mouseMoves,[]);
 assert.equal(v.stats.videoBytes,0,'video read before local consent');
 assert.ok(!result||!result.payload.equals(textFrame('A0')),'unapproved input accepted');
 console.log('Unapproved peer: no video, keyboard or mouse delivery.');
}

// Fixed seeds cover 40/80-column color, monochrome, active nonzero pages,
// narrow TCP windows, sustained mutations and both chained/skipped 1Ch.
for(const cfg of [
 {seed:0x12345678,mode:3,page:0,mss:186},
 {seed:0x5eed1234,mode:3,page:1,mss:536},
 {seed:0xabcdef01,mode:1,page:0,mss:256},
 {seed:0xc0ffee17,mode:7,page:0,mss:1460}
]){
 const s=start(cfg.seed,cfg.mode,cfg.page,cfg.mss);s.w.chain((cfg.seed&1)===0);
 const beforeKeys=s.v.stats.keyStores.length,beforeMoves=s.v.stats.mouseMoves.length;
 for(let round=0;round<75;round++){
  for(let j=0;j<3+s.rng(5);j++)tick(s,{delay:s.rng(4),foreground:s.rng(3)===0});
  if(round%6===0&&s.r){tick(s,{lose:true});}
  if(round%4===0){send(s,[],9);for(let i=0;i<6;i++)tick(s,{delay:s.rng(3),foreground:true})}
  if(s.v.get('mcStatus')===64){appPoll(s);appPoll(s)}
  // Emulate the foreground application consuming already delivered BIOS words.
  s.v.ram.writeUInt16LE(s.v.ram.readUInt16LE(0x41c),0x41a);s.v.ram[0x417]&=0xf0;
  const k=round%5,initial=s.reply,priorKeys=s.v.stats.keyStores.length,priorMoves=s.v.stats.mouseMoves.length;
  let bytes;if(k===0)bytes=[0x61,0x1e];else if(k===1)bytes=poll();
  else if(k===2)bytes=mouseMove(s.v.mouse,100+s.rng(400),20+s.rng(140));
  else if(k===3)bytes=mouseClick(s.v.mouse,1);
  else bytes=mouseDrag(s.v.mouse,100+s.rng(400),20+s.rng(140));
  send(s,bytes);const physical=(round%7===2)?m=>{m.x=(m.x+8)%600}:null;
  waitReply(s,initial+1,180,physical);
  assert.ok(s.v.stats.keyStores.length-priorKeys<=1,'replayed keyboard event');
  assert.ok(s.v.stats.mouseMoves.length-priorMoves<=1,'replayed mouse move');
  if(k===0)s.keys++;else if(k>=2)s.mouseActions++;
  if(s.v.get('mcStatus')===64){appPoll(s);appPoll(s)}
 }
 for(let i=0;i<40;i++)tick(s,{delay:s.rng(3),foreground:i%2===0});
 assert.ok(s.frame>0&&s.changed>200,'video did not progress under input pressure');
 assert.ok(s.lost>0,'lost ACK not exercised');
 assert.ok(s.v.stats.keyStores.length-beforeKeys<=s.keys,'more stores than submitted keys');
 assert.ok(s.v.stats.mouseMoves.length-beforeMoves<=s.mouseActions,'more moves than submitted actions');
 assert.equal(s.v.get('vwApproved'),1);assert.equal(s.v.get('tdAccess'),1);
 // Deliberately change the physical mouse after a remote action is
 // queued but before any foreground visit can handle it.
 for(const action of ['move','click','drag']){
  const initial=s.reply,before=s.v.stats.mouseMoves.length,pressed=s.syntheticPresses;
  const bytes=action==='move'?mouseMove(s.v.mouse,200,50):action==='click'?
    mouseClick(s.v.mouse,1):mouseDrag(s.v.mouse,220,60);
  send(s,bytes);s.v.mouse.x=(s.v.mouse.x+8)%600;
  waitReply(s,initial+1,180);
  if(s.v.get('mcStatus')===64)appPoll(s);
  assert.equal(s.v.stats.mouseMoves.length,before,'remote motion ignored local priority');
  assert.equal(s.syntheticPresses,pressed,'synthetic press ignored local movement');
 }
 for(const action of ['move','click','drag']){
  const initial=s.reply,before=s.v.stats.mouseMoves.length,pressed=s.syntheticPresses;
  const bytes=action==='move'?mouseMove(s.v.mouse,200,50):action==='click'?
    mouseClick(s.v.mouse,1):mouseDrag(s.v.mouse,220,60);
  send(s,bytes);s.v.mouse.buttons=1;
  waitReply(s,initial+1,180);
  if(s.v.get('mcStatus')===64)appPoll(s);
  assert.equal(s.v.stats.mouseMoves.length,before,'remote motion ignored physical button');
  assert.equal(s.syntheticPresses,pressed,'remote press overrode physical button');
  s.v.mouse.buttons=0;
 }
 // A real BIOS-buffer key must remain ahead of and prevent a remote key.
 const head=s.v.ram.readUInt16LE(0x41a),tail=s.v.ram.readUInt16LE(0x41c);
 assert.equal(head,tail);s.v.ram.writeUInt16LE(0x1950,0x400+tail);
 s.v.ram.writeUInt16LE(tail===0x3c?0x1e:tail+2,0x41c);
 const keyBefore=s.v.stats.keyStores.length,initial=s.reply;send(s,[0x61,0x1e]);
 waitReply(s,initial+1,180);assert.equal(s.v.stats.keyStores.length,keyBefore,'remote key bypassed physical key');
 assert.equal(s.v.ram.readUInt16LE(0x400+tail),0x1950);
 s.v.ram.writeUInt16LE(s.v.ram.readUInt16LE(0x41c),0x41a);
 // A queued key must be discarded when the application switches out of
 // text; returning to the original page requires a complete new baseline
 // and the ordered keyboard barrier before any new remote input.
 const oldKeys=s.v.stats.keyStores.length,oldPauses=s.pauses,oldReady=s.readies,oldK=s.keyStatuses;
 send(s,[0x62,0x30]);assert.equal(s.v.f.mem.readUInt16LE(s.v.f.pos('rkWord')),0x3062);
 const readsBefore=s.v.stats.videoBytes;s.v.ram[0x449]=0x13;
 for(let i=0;i<180&&(s.v.get('vwState')!==4||s.pauses===oldPauses);i++)tick(s);
 assert.equal(s.v.get('vwState'),4,'no PAUSE after mode change');
 assert.ok(s.pauses>oldPauses,'no PAUSE message');
 assert.equal(s.v.get('tdAccess'),0);assert.equal(s.v.f.mem.readUInt16LE(s.v.f.pos('rkWord')),0);
 assert.equal(s.v.stats.keyStores.length,oldKeys,'stale key delivered after mode change');
 assert.equal(s.v.stats.videoBytes,readsBefore,'read video after unsupported mode');
 s.freeze=true;s.v.ram[0x449]=cfg.mode;
 for(let i=0;i<400&&(s.readies===oldReady||s.keyStatuses===oldK||!s.rx.front);i++)tick(s);
 assert.ok(s.readies>oldReady&&s.keyStatuses>oldK&&s.rx.front,'new approved text baseline missing');
 assert.equal(s.v.get('rkMode'),3,'replacement page must wait for ordered barrier');
 const preBarrier=s.keyStatuses;send(s,[255,255]);
 for(let i=0;i<160&&s.keyStatuses===preBarrier;i++)tick(s,{foreground:true});
 assert.ok(s.keyStatuses>preBarrier);assert.equal(s.v.get('rkMode'),2);
 assert.equal(s.v.stats.keyStores.length,oldKeys,'old key replayed after resume');
 const expected=Buffer.from(s.v.pixels);for(let i=0;i<expected.length;i+=2){
  const a=expected[i+1],fg=a&15,bg=a>>4;if(fg===bg||fg===(bg&7))expected[i]=32;
 }
 for(let i=0;i<180&&!Buffer.from(s.rx.front.bytes).equals(expected);i++)tick(s);
 assert.deepEqual(Buffer.from(s.rx.front.bytes),expected,'stable screen failed to converge');
 // STOP closes the old authorization even with a key in flight.
 send(s,[0x63,0x2e]);assert.equal(s.v.f.mem.readUInt16LE(s.v.f.pos('rkWord')),0x2e63);
 if(s.r){observe(s,s.r);s.v.f.advance(s.r);s.r=undefined}
 s.v.f.mem[s.v.f.pos('vwStop')]=1;let resets=0;
 for(let i=0;i<20&&(s.v.get('vwState')||s.v.f.state);i++){
  const r=s.w.fire();if(r&&r.flags===0x14)resets++;
 }
 assert.equal(s.v.get('vwState'),0);assert.equal(s.v.get('vwApproved'),0);
 assert.equal(s.v.get('tdAccess'),0);assert.equal(s.v.f.mem.readUInt16LE(s.v.f.pos('rkWord')),0);
 assert.equal(s.v.f.state,0);assert.ok(resets>=1);assert.equal(s.v.stats.keyStores.length,oldKeys);
 // A new client must receive WAIT before the physical F10 grants a new
 // session. The preceding pending key must not survive into that session.
 s.w.foreground();s.v.keys.push([s.v.stats.ticks+48,F10]);
 const readsAtStop=s.v.stats.videoBytes;s.v.f.open();const hello=s.v.f.client(request(key,'text'));
 assert.ok(hello.payload.includes(textFrame('WAIT')));assert.equal(s.v.get('vwApproved'),0);
 assert.equal(s.v.stats.videoBytes,readsAtStop,'second session read before approval');
 const approved=s.v.ack(hello);assert.deepEqual(approved.payload,textFrame('READY'));
 assert.equal(s.v.stats.keyStores.length,oldKeys,'old key replayed in new session');
 s.w.timer();s.rx=receiver();s.parts=[];const freshK=s.keyStatuses;
 s.r=s.v.ack(approved);
 for(let i=0;i<400&&(!s.rx.front||s.keyStatuses===freshK);i++)tick(s);
 assert.ok(s.rx.front&&s.keyStatuses>freshK,'second session baseline/K missing');
 assert.equal(s.v.get('vwApproved'),1);assert.equal(s.v.get('tdAccess'),1);
 assert.equal(s.v.stats.keyStores.length,oldKeys,'old key delivered in new session');
 if(s.r){observe(s,s.r);s.v.f.advance(s.r);s.r=undefined}
 s.v.f.mem[s.v.f.pos('vwStop')]=1;
 for(let i=0;i<20&&(s.v.get('vwState')||s.v.f.state);i++)s.w.fire();
 assert.equal(s.v.get('vwApproved'),0);assert.equal(s.v.f.state,0);
 console.log('seed',cfg.seed.toString(16),'mode',cfg.mode,'page',cfg.page,'MSS',cfg.mss,
  'ticks',s.ticks,'frames',s.frame,'pongs',s.pong,'lost ACKs',s.lost,
  'keys sent',s.keys,'BIOS stores',s.v.stats.keyStores.length-beforeKeys,
  'mouse actions',s.mouseActions,'moves',s.v.stats.mouseMoves.length-beforeMoves,
  'synthetic presses',s.syntheticPresses,'polls',s.appPolls,'PAUSE/STOP/new session OK');
}
console.log('Torture KVM simulated only: no callbacks, physical hardware, real network or real-time performance claim.');
