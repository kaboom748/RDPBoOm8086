'use strict';
// Real generated page + real 8086 SYS in memory. The browser and serial
// connector are models. No live network, keyboard or COM port involved.
const path=require('node:path'),Module=require('node:module');
const outerFs=require('node:fs'),ok=require('node:assert/strict');
const filename=path.join(__dirname,'test-console181-serial-ui.js');
let source=outerFs.readFileSync(filename,'utf8');
const cut=source.indexOf('async function main(){');
ok.ok(cut>0);
source=source.slice(0,cut).replace('performance:{now:()=>0}', 'performance:{now:()=>clock}')
 .replace('let heartbeat;', 'let heartbeat,clock=0;');
function linked(){
 const {key}=require('./view-fixture'),{setup}=require('./skvm181-fixture');
 const s=setup({at:true,keys:[],lineBudget:52});
 assert.match(s.command('SCOM'),/COM listening/);
 let sent=0;
 async function advance(n=1,opts={}){
   for(let i=0;i<n;i++){
     while(sent<writes.length)s.wire.rx(writes[sent++]);
     clock+=55;s.tick({...opts,onTx:feed});await new Promise(r=>setImmediate(r));
   }
 }
 async function until(label,check,n=180,opts={}){
   for(let i=0;i<n&&!check();i++)await advance(1,opts);
   assert.ok(check(),label+': '+JSON.stringify({phase:get('state').textContent,tx:s.get('txState'),live:s.get('skLive'),approved:s.get('vwApproved'),sent,clock}));
 }
 return (async()=>{
   get('linkMode').value='serial';get('linkMode').emit('change');
   get('secret').value=key;get('form').emit('submit');await pump(()=>opened&&writes.length);
   await until('consent',()=>s.get('popArmed')===1,60,{fg:false});
   assert.equal(get('state').textContent,'Local approval');
   assert.equal(writes[0][2],1,'First write must be a complete serial HELLO');
   assert.ok(writes[0].length>32,'The direct UART client must send the whole initial record');assert.equal(s.get('vwApproved'),0);
   assert.equal(get('type').disabled,true);s.localKey(0x44);s.localKey(0xc4);
   await until('first page',()=>get('state').textContent==='Connected',280);
   assert.equal(get('screen').children.length,25);assert.equal(get('type').disabled,false);
   await advance(2);
   for(let i=0;i<s.v.pixels.length;i+=2)s.v.pixels.writeUInt16LE(0x1e41+(i%17),i);
   const fgOnly={timer:false};
   await until('multi-record update',()=>s.get('txState')===2,10,fgOnly);
   get('k30').click();await new Promise(r=>setImmediate(r));
   await until('key',()=>s.v.stats.keyStores.length===1,10,fgOnly);
   assert.equal(s.v.stats.keyStores[0],0x1e61);assert.equal(s.get('txState'),2);
   await advance(2,fgOnly);heartbeat();await new Promise(r=>setImmediate(r));
   await until('mouse report',()=>s.v.stats.mouseCalls.includes(3),14,fgOnly);
   await until('image commit',()=>s.get('txState')===0,240,fgOnly);
   await advance(2);assert.equal(get('state').textContent,'Connected');
   assert.equal(get('type').disabled,false);
   get('stop').click();await pump(()=>closed);await advance(3);
   assert.equal(s.get('skLive'),0);assert.equal(s.get('vwApproved'),0);
   assert.match(s.command('SOFF'),/COM released/);assert.equal(s.get('uActive'),0);
   assert.ok(writes.every(packet=>packet.length>=14&&packet[0]===0xa5&&packet[1]===0x5a),'Every serial write is a framed record, never a paced BIOS byte');
   console.log('HTML + SYS: simulated AT consent, 9600 bps line cap, interleaved keyboard and mouse, display and clean close passed.');
 })();
}
const mod=new Module(filename,module);mod.filename=filename;mod.paths=module.paths;
mod._compile(source+'\n('+linked.toString()+')().catch(e=>{console.error(e);process.exitCode=1});',filename);
