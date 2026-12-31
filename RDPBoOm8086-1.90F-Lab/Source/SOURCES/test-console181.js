'use strict';
// Entirely synthetic browser/serial tests; no hardware or network.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const {page,target}=require('./build-console190'),{serial181Codec,serial181Frames,serial181Socket}=require('./serial-console181');
assert.equal(page(),fs.readFileSync(target,'utf8'));
const codec=serial181Codec(),pkt=codec.pack(0x81,65535,Uint8Array.of(1,2,3));
assert.equal(codec.crc(Buffer.from('123456789')),0x4b37);
assert.deepEqual(codec.push(pkt.slice(0,6)),[]);
assert.deepEqual(codec.push(pkt.slice(6)),[{kind:0x81,seq:65535,session:0,payload:Uint8Array.of(1,2,3)}]);
const bad=pkt.slice();bad[8]^=1;assert.throws(()=>serial181Codec().push(bad),/checksum/);
assert.throws(()=>serial181Codec().push(Uint8Array.of(0,1,2,3,4,5,6,7,8,9,10,11,12)),/framing/);
assert.throws(()=>codec.pack(1,0,new Uint8Array(541)),/payload/);
const frames=serial181Frames();
assert.deepEqual(frames.push(Uint8Array.of(0x01,2,87,65)),[]);
assert.deepEqual(frames.push(Uint8Array.of(0x80,2,73,84,0x89,0)),[{data:'WAIT'}]);
assert.deepEqual(frames.push(Uint8Array.of(0x82,2,1)),[]);
assert.deepEqual(new Uint8Array(frames.push(Uint8Array.of(2))[0].data),Uint8Array.of(1,2));
assert.throws(()=>serial181Frames().push(Uint8Array.of(0x81,0x80)),/server frame/);
assert.throws(()=>serial181Frames().push(Uint8Array.of(0x80,0)),/continuation/);
// A serial acknowledgement shares neither the provisional screen nor
// its message length. Reject receipts without an open binary fragment.
const middle=serial181Frames(),receipt=Uint8Array.of(0x81,2,65,48);
assert.throws(()=>middle.push(receipt,0x82),/Unexpected serial receipt/);
assert.deepEqual(middle.push(Uint8Array.of(2,2,0x52,0x54)),[]);
assert.deepEqual(middle.push(receipt,0x82),[{data:'A0'}]);
assert.throws(()=>middle.push(Uint8Array.of(0x81,2,65,58),0x82),/Invalid serial receipt/);
assert.throws(()=>middle.push(Uint8Array.of(0x81,2,80,48),0x82),/Invalid serial receipt/);
assert.deepEqual(new Uint8Array(middle.push(Uint8Array.of(0x82,6,1,2,3,4,5,6),0x82)[0].data),Uint8Array.of(1,2,3,4,5,6));
assert.deepEqual(new Uint8Array(middle.push(Uint8Array.of(0x80,2,88,89))[0].data),Uint8Array.of(0x52,0x54,88,89));
const filename=path.join(__dirname,'test-console170h.js');let src=fs.readFileSync(filename,'utf8');
src=src.replace("require('./build-console170h')","require('./build-console190')")
 .replace("assert.match(html,/Trusted, isolated LAN/);assert.match(html,/LAN TEXT/);","assert.match(html,/Trusted connections only/);assert.match(html,/COM TEXT/);")
 .replace("const document=new Node(),window=new Node();","get('linkMode').value='lan';get('baud').value='9600';const document=new Node(),window=new Node();")
 .replace('Full 1.70H console:','Full 1.81 LAN console:');
assert.ok(src.includes("require('./build-console190')")&&src.includes("get('linkMode').value='lan'"));
const m=new Module(filename,module);m.filename=filename;m.paths=module.paths;m._compile(src,filename);
async function serialTest(){
  const writes=[],pending=[],waiting=[];let released=false,closed=false;
  const reader={read(){return pending.length?Promise.resolve(pending.shift()):new Promise(resolve=>waiting.push(resolve))},cancel(){while(waiting.length)waiting.shift()({done:true});return Promise.resolve()},releaseLock(){}};
  const writer={write(b){writes.push(b.slice());return Promise.resolve()},releaseLock(){released=true}};
  const port={open:async()=>{},close:async()=>{closed=true},readable:{getReader:()=>reader},writable:{getWriter:()=>writer}};
  const feed=value=>{const p={value,done:false};if(waiting.length)waiting.shift()(p);else pending.push(p)};
  Object.defineProperty(globalThis,'isSecureContext',{value:true,configurable:true});
  Object.defineProperty(globalThis,'navigator',{value:{serial:{requestPort:()=>Promise.resolve(port)}},configurable:true});
  const received=[];let inited=false;
  const peer=serial181Socket('AB'.repeat(16),9600);peer.onopen=()=>{inited=true};
  peer.onmessage=e=>{assert.equal(writes.at(-1)[2],2,'ACK must be written before message');received.push(e.data)};
  peer.begin();for(let i=0;i<10&&!inited;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.ok(inited);const hello=serial181Codec().push(writes[0])[0];assert.equal(hello.kind,1);assert.equal(Buffer.from(hello.payload).toString(),'AB'.repeat(16));
  const seq=hello.seq;feed(serial181Codec(hello.session).pack(0x81,seq,Uint8Array.of(0x81,4,87,65,73,84)));
  for(let i=0;i<10&&!received.length;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(received,['WAIT']);assert.equal(serial181Codec().push(writes[1])[0].seq,seq);
  peer.send(Uint8Array.of(255,255));await new Promise(resolve=>setImmediate(resolve));
  const barrier=serial181Codec().push(writes.at(-1))[0];assert.equal(barrier.kind,3);assert.equal(barrier.seq,(seq+1)>>>0);assert.deepEqual(barrier.payload,Uint8Array.of(255,255));
  feed(serial181Codec(hello.session).pack(4,seq));for(let i=0;i<10&&!closed;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.ok(closed&&released);assert.equal(peer.readyState,3);
  const sent=writes.length;
  const peer2=serial181Socket('AB'.repeat(16),9600);let opened=false,failed=false;
  peer2.onopen=()=>{opened=true};peer2.onerror=()=>{failed=true};peer2.begin();
  for(let i=0;i<10&&!opened;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.ok(opened);const h=serial181Codec().push(writes[sent])[0];
  feed(serial181Codec(h.session).pack(0x81,(h.seq+5)>>>0,Uint8Array.of(0x81,0)));
  for(let i=0;i<10&&!failed;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.ok(failed,'Beyond-window sequence must fail closed');
  console.log('1.81 serial framing, CRC, fragmented frames, ACK-before-callback, HELLO, barrier and clean close: synthetic pass.');
}
serialTest().catch(e=>{console.error(e);process.exitCode=1});
