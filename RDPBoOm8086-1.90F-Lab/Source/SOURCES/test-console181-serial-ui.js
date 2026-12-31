'use strict';
// Synthetic Web Serial browser: no port, DOS machine or network is accessed.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {target}=require('./build-console190'),{serial181Codec}=require('./serial-console181');
const html=fs.readFileSync(target,'utf8'),script=html.split('<script>')[1].split('</script>')[0];
const nodes=new Map(),get=id=>{assert.ok(nodes.has(id),id);return nodes.get(id)};
class Node{
 constructor(id){if(id)nodes.set(id,this);this.events={};this.children=[];this.style={setProperty(k,v){this[k]=v}};this.classList={toggle(k,v){this[k]=v}};this.attrs={};this.value=''}
 set id(v){nodes.set(v,this)} setAttribute(k,v){this.attrs[k]=v} addEventListener(k,f){this.events[k]=f}
 emit(type,data={}){const e={type,preventDefault(){},...data};this.events[type]?.(e)}
 focus(){document.activeElement=this} blur(){} click(){if(!this.disabled)this.emit('click')}
 append(x){this.children.push(x)} replaceChildren(...x){this.children=x} contains(){return false}
}
for(const [,id] of html.matchAll(/ id="(\w+)"/g))new Node(id);
get('linkMode').value='lan';get('baud').value='9600';get('backgroundMode').value='bright';
const document=new Node(),window=new Node();document.createElement=()=>new Node();document.getElementById=get;
const writes=[],pending=[],waiting=[];let opened=0,closed=false;
const reader={read(){return pending.length?Promise.resolve(pending.shift()):new Promise(r=>waiting.push(r))},cancel(){while(waiting.length)waiting.shift()({done:true});return Promise.resolve()},releaseLock(){}};
const writer={write(bytes){writes.push(bytes.slice());return Promise.resolve()},releaseLock(){}};
const port={open:async o=>{opened++;assert.equal(o.baudRate,9600)},close:async()=>{closed=true},readable:{getReader:()=>reader},writable:{getWriter:()=>writer}};
const feed=value=>{const x={value,done:false};if(waiting.length)waiting.shift()(x);else pending.push(x)};
let heartbeat;const context={document,window,atob,Uint8Array,Uint16Array,ArrayBuffer,Promise,performance:{now:()=>0},
 navigator:{serial:{requestPort:()=>Promise.resolve(port)}},isSecureContext:true,crypto:{getRandomValues:a=>(a[0]=0x1234,a)},
 WebSocket:class{constructor(){assert.fail('LAN connection opened during serial test')}},setTimeout,clearTimeout,setInterval(fn){heartbeat=fn}};
vm.runInNewContext(script,context,{timeout:5000});
async function pump(check){for(let n=0;n<100&&!check();n++)await new Promise(r=>setImmediate(r));assert.ok(check(),'Timed out in synthetic browser')}
async function main(){
 get('linkMode').value='serial';get('linkMode').emit('change');assert.equal(get('host').required,false);assert.equal(get('baudLabel').hidden,false);
 get('secret').value='AB'.repeat(16);get('form').emit('submit');await pump(()=>opened&&writes.length);
 assert.equal(get('secret').value,'');let sequence=serial181Codec().push(writes[0])[0].seq;
 async function send(bytes){const count=writes.length;feed(serial181Codec().pack(0x81,sequence,bytes));sequence=(sequence+1)&65535;await pump(()=>writes.length>count)}
 const status=s=>Uint8Array.from([0x81,s.length,...Buffer.from(s)]);
 await send(status('WAIT'));assert.equal(get('state').textContent,'Local approval');
 await send(status('READY'));assert.equal(get('state').textContent,'Verifying');
 const sample=Uint8Array.from(Buffer.from(script.match(/const sample="([^"]+)";/)[1],'base64'));
 const head=sample.length<126?Uint8Array.of(0x82,sample.length):Uint8Array.of(0x82,126,sample.length>>8,sample.length&255);
 const wire=new Uint8Array(head.length+sample.length);wire.set(head);wire.set(sample,head.length);
 for(let i=0;i<wire.length;i+=400)await send(wire.slice(i,i+400));
 await send(status('K2'));await pump(()=>get('state').textContent==='Connected');
 assert.equal(get('screen').children.length,25);assert.equal(get('type').disabled,false);
 get('k30').click();await pump(()=>writes.some(x=>x[2]===3));
 assert.deepEqual([...serial181Codec().push(writes.find(x=>x[2]===3))[0].payload],[97,30]);
 await send(status('A2'));heartbeat();await pump(()=>writes.filter(x=>x[2]===3).length===2);
 assert.deepEqual([...serial181Codec().push(writes.filter(x=>x[2]===3)[1])[0].payload],Array(8).fill(255));
 get('stop').click();await pump(()=>closed);assert.equal(get('state').textContent,'Disconnected');
 assert.equal(writes.at(-1)[2],4,'Explicit disconnect sends serial CLOSE');
 console.log('1.81 serial browser: choose mode/port, consent, verified screen, keyboard and disconnect passed (synthetic).');
}
main().catch(e=>{console.error(e);process.exitCode=1});
