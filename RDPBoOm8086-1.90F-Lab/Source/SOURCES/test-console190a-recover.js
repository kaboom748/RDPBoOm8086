'use strict';
// The generated page runs in the existing offline Web Serial fixture.
// Simulate an ACK held by the USB adapter and a failed port release.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const {serial181Codec,serial190ReplyStart}=require('./serial-console181');
{
 const codec=serial181Codec(5),pkt=codec.pack(0x81,15,Uint8Array.of(0x81,4,87,65,73,84));
 for(const n of [0,1,152,511,512]){
   const prefix=Buffer.alloc(n,65);if(n)prefix[n-1]=0xa5;
   const wire=Buffer.concat([prefix,pkt]);
   for(const split of [0,n,n+1,n+2,n+12,wire.length]){
     const begin=serial190ReplyStart(),rx=serial181Codec();
     const got=[...rx.push(begin(wire.subarray(0,split))),...rx.push(begin(wire.subarray(split)))];
     assert.equal(got.length,1);assert.equal(got[0].seq,15);
     assert.throws(()=>rx.push(begin(Buffer.alloc(13))),/framing/);
   }
 }
 assert.throws(()=>serial190ReplyStart()(Buffer.alloc(513)),/overflow/);
 const bad=Buffer.from(pkt);bad[bad.length-1]^=1;
 assert.throws(()=>codec.push(serial190ReplyStart()(Buffer.concat([bad,pkt]))),/checksum/);
}
const file=path.join(__dirname,'test-console181-serial-ui.js');
let src=fs.readFileSync(file,'utf8');
function replace(a,b){assert.equal(src.split(a).length,2,'Fixture changed: '+a);src=src.replace(a,()=>b)}
replace('const writer={','let stalled=false,resume,closeCalls=0,finishClose,clock=0;const writer={');
replace('performance:{now:()=>0}','performance:{now:()=>clock}');
replace('feed(serial181Codec().pack(0x81,sequence,bytes));',`const record=serial181Codec().pack(0x81,sequence,bytes);
 if(sequence===0x1234){
   const stale=new Uint8Array(153).fill(65);stale[152]=record[0];
   feed(stale);feed(record.slice(1));
 }else feed(record);`);
replace('writes.push(bytes.slice());return Promise.resolve()',
  'writes.push(bytes.slice());if(stalled)return new Promise(r=>{resume=r});return Promise.resolve()');
replace('close:async()=>{closed=true}',`close:async()=>{
  closeCalls++;
  if(closeCalls===1)throw Error('Port busy');
  if(closeCalls===2)await new Promise(r=>{finishClose=r});
  closed=true;
}`);
const cut=src.indexOf(" get('k30').click();");assert.ok(cut>0);
src=src.slice(0,cut)+`
 assert.match(html,/Full 1\\.90F /);
 const settle=()=>new Promise(r=>setImmediate(r));
 const inputs=()=>writes.filter(x=>x[2]===3).length;
 // First establish a valid mouse reading, then delay the next status ACK.
 heartbeat();await pump(()=>inputs()===1);
 const report=Uint8Array.of(0x82,6,4,0,152,0,72,0);
 await send(report);await settle();assert.equal(get('armClick').disabled,false);
 stalled=true;await send(status('LIVE'));await pump(()=>!!resume);
 assert.equal(writes.at(-1)[2],2);
 get('k30').click();assert.match(get('feedback').textContent,/Serial port busy/);
 get('armClick').click();get('sendLeft').click();
 assert.match(get('feedback').textContent,/Serial port busy/);
 assert.equal(get('state').textContent,'Connected');assert.equal(closeCalls,0);
 assert.equal(get('type').disabled,false);assert.equal(inputs(),1);
 stalled=false;resume();await settle();
 assert.equal(inputs(),1,'A dropped action was replayed after the delayed ACK');
 get('k30').click();await pump(()=>inputs()===2);
 assert.deepEqual([...serial181Codec().push(writes.at(-1))[0].payload],[97,30]);
 await send(status('A2'));await settle();
 // A key arriving while a mouse poll write is stalled cannot wait behind it.
 resume=null;stalled=true;heartbeat();await pump(()=>!!resume);
 assert.equal(inputs(),3);get('k30').click();stalled=false;resume();await settle();
 await send(report);await settle();assert.equal(inputs(),3,'Late key after poll');
 assert.equal(get('state').textContent,'Connected');
 // A failed close leaves the gate closed. A user retry never grants access.
 get('stop').click();await pump(()=>get('retryKVMClose').hidden===false);
 assert.equal(writes.at(-1)[2],4);assert.equal(closeCalls,1);
 get('form').emit('submit');assert.equal(get('state').textContent,'Serial port closing');
 get('retryKVMClose').click();get('retryKVMClose').click();await pump(()=>!!finishClose);
 assert.equal(closeCalls,2);assert.equal(opened,1);assert.equal(get('retryKVMClose').hidden,true);
 get('form').emit('submit');await settle();
 assert.equal(get('state').textContent,'Serial port closing');assert.equal(opened,1);
 finishClose();await pump(()=>closed&&get('state').textContent==='Disconnected');
 assert.equal(opened,1);assert.equal(get('secret').value,'');
 get('secret').value='AB'.repeat(16);get('form').emit('submit');await pump(()=>opened===2&&writes.at(-1)[2]===1);
 assert.equal(get('state').textContent,'Connecting');assert.equal(get('type').disabled,true);
 clock=12001;heartbeat();await settle();assert.equal(get('state').textContent,'Connection timed out');
 assert.match(get('note').textContent,/COM listening/);assert.equal(inputs(),3);
 console.log('1.90A serial: startup prefix, strict sync, delayed ACK, stalled poll, no input replay, explicit close retry, fresh HELLO and timeout passed.');
}
main().catch(e=>{console.error(e);process.exitCode=1});
`;
const m=new Module(file,module);m.filename=file;m.paths=module.paths;m._compile(src,file);
