'use strict';
// Run the real browser transport/UI with a synthetic slow serial peer.
// No real clock sleeps, device, private key, browser port, or network.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),Module=require('node:module');
const file=path.join(__dirname,'test-console181-serial-ui.js');let source=fs.readFileSync(file,'utf8');
function one(a,b){assert.equal(source.split(a).length,2,'Missing slow test marker');source=source.replace(a,()=>b)}
one('let heartbeat;const context=', 'let heartbeat,virtualNow=0;const context=');
one('performance:{now:()=>0}', 'performance:{now:()=>virtualNow}');
one(" await send(status('WAIT'));assert.equal(get('state').textContent,'Local approval');", `
 await send(status('WAIT'));assert.equal(get('state').textContent,'Local approval');
 virtualNow+=29000;heartbeat();assert.equal(get('state').textContent,'Local approval','Consent interrupted before 30 seconds');
`);
one(" for(let i=0;i<wire.length;i+=400)await send(wire.slice(i,i+400));", `
 for(let i=0;i<wire.length;i+=400){virtualNow+=2300;heartbeat();assert.notEqual(get('state').textContent,'Connection timed out');await send(wire.slice(i,i+400))}
`);
one(" assert.equal(get('screen').children.length,25);assert.equal(get('type').disabled,false);", `
 assert.equal(get('screen').children.length,25);assert.equal(get('type').disabled,false);
 await send(status('PAUSE'));assert.equal(get('state').textContent,'Paused');assert.equal(get('type').disabled,true);
 virtualNow+=2500;heartbeat();assert.notEqual(get('state').textContent,'Connection timed out');
 await send(status('READY'));assert.equal(get('state').textContent,'Verifying');
 for(let i=0;i<wire.length;i+=400){virtualNow+=2300;heartbeat();assert.notEqual(get('state').textContent,'Connection timed out');await send(wire.slice(i,i+400))}
 const beforeBarrier=writes.length;await send(status('K2'));
 await pump(()=>writes.slice(beforeBarrier).some(x=>x[2]===3));
 const barrier=serial181Codec().push(writes.slice(beforeBarrier).find(x=>x[2]===3))[0];assert.deepEqual([...barrier.payload],[255,255]);
 await send(status('K2'));await pump(()=>get('state').textContent==='Connected');
`);
one(" get('k30').click();await pump(()=>writes.some(x=>x[2]===3));", " const beforeKey=writes.length;get('k30').click();await pump(()=>writes.slice(beforeKey).some(x=>x[2]===3));");
one("writes.find(x=>x[2]===3)", "writes.slice(beforeKey).find(x=>x[2]===3)");
one("writes.filter(x=>x[2]===3).length===2", "writes.slice(beforeKey).filter(x=>x[2]===3).length===2");
one("writes.filter(x=>x[2]===3)[1]", "writes.slice(beforeKey).filter(x=>x[2]===3)[1]");
one('1.81 serial browser: choose mode/port, consent, verified screen, keyboard and disconnect passed (synthetic).',
 '1.81 slow serial browser: 29s consent, fragmented frames, activity timeout and PAUSE/READY barrier passed (synthetic).');
const m=new Module(file,module);m.filename=file;m.paths=module.paths;m._compile(source,file);
