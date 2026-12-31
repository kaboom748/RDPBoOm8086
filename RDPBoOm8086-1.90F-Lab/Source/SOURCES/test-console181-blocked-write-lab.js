'use strict';
// Synthetic regression: an unfulfilled USB write must not hold
// the reader and port forever after the user disconnects. No host port used.
const assert=require('node:assert/strict'),{serial181Socket}=require('./serial-console181');
let writeStarted=false,cancelled=false,closed=false,aborted=false,released=false;
const reader={read:()=>new Promise(()=>{}),cancel:async()=>{cancelled=true},releaseLock(){}};
const writer={write:()=>{writeStarted=true;return new Promise(()=>{})},abort:async()=>{aborted=true},releaseLock(){released=true}};
const port={open:async()=>{},close:async()=>{closed=true},readable:{getReader:()=>reader},writable:{getWriter:()=>writer}};
Object.defineProperty(globalThis,'isSecureContext',{value:true,configurable:true});
Object.defineProperty(globalThis,'navigator',{value:{serial:{requestPort:async()=>port}},configurable:true});
async function main(){
 const socket=serial181Socket('AB'.repeat(16),9600);socket.begin();
 for(let i=0;i<10&&!writeStarted;i++)await new Promise(r=>setImmediate(r));assert.ok(writeStarted);
 socket.close();for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));
 assert.ok(cancelled&&aborted&&released&&closed,'Pending write must not prevent cleanup');
 assert.equal(socket.readyState,3);
 // A CLOSE write itself may also stall. It is allowed only a bounded wait.
 let count=0,cancel2=false,close2=false,open2=false;
 const secondReader={read:()=>new Promise(()=>{}),cancel:async()=>{cancel2=true},releaseLock(){}};
 const secondWriter={write:()=>++count===1?Promise.resolve():new Promise(()=>{}),abort:async()=>{},releaseLock(){}};
 const secondPort={open:async()=>{},close:async()=>{close2=true},readable:{getReader:()=>secondReader},writable:{getWriter:()=>secondWriter}};
 Object.defineProperty(globalThis,'navigator',{value:{serial:{requestPort:async()=>secondPort}},configurable:true});
 const other=serial181Socket('AB'.repeat(16),9600);other.onopen=()=>{open2=true};other.begin();
 for(let i=0;i<20&&!open2;i++)await new Promise(r=>setImmediate(r));assert.ok(open2);
 const start=Date.now();other.close();
 while(!close2&&Date.now()-start<1500)await new Promise(r=>setTimeout(r,10));
 assert.ok(cancel2&&close2,'A stalled CLOSE must release the port');assert.equal(other.readyState,3);
 assert.ok(Date.now()-start<1500,'Close exceeded the test bound');
 // Input queued behind a blocked write must not be emitted after close.
 let n=0,unblock,opened3=false,closed3=false;
 const thirdWriter={write:()=>{n++;if(n===1)return Promise.resolve();return new Promise(r=>{unblock=r})},abort:async()=>{},releaseLock(){}};
 const thirdPort={open:async()=>{},close:async()=>{closed3=true},readable:{getReader:()=>secondReader},writable:{getWriter:()=>thirdWriter}};
 Object.defineProperty(globalThis,'navigator',{value:{serial:{requestPort:async()=>thirdPort}},configurable:true});
 const third=serial181Socket('AB'.repeat(16),9600);third.onopen=()=>{opened3=true};third.begin();
 for(let i=0;i<20&&!opened3;i++)await new Promise(r=>setImmediate(r));assert.ok(opened3);
 third.send(Uint8Array.of(97,30));third.send(Uint8Array.of(98,48));
 for(let i=0;i<20&&!unblock;i++)await new Promise(r=>setImmediate(r));assert.ok(unblock);
 third.close();for(let i=0;i<20&&!closed3;i++)await new Promise(r=>setImmediate(r));assert.ok(closed3);
 unblock();for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));assert.equal(n,2,'Queued input was replayed after close');
 console.log('Blocked HELLO and blocked CLOSE writes: cleanup is bounded and no input is replayed (synthetic).');
}
main().catch(e=>{console.error(e);process.exitCode=1});
