'use strict';
// Exercise embedded maintenance shutdown with synthetic serial ports only.
const assert=require('node:assert/strict'),vm=require('node:vm'),{maintenancePage}=require('./build-console190');
const html=maintenancePage().html,scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
class Node{constructor(){this.dataset={};this.value='';this.style={};this.attrs={};this.children=[];this.rows=[];this.files=[];this.hidden=false;this.checked=false}
 setAttribute(k,v){this.attrs[k]=v}removeAttribute(k){delete this.attrs[k]}addEventListener(){}focus(){}replaceChildren(...a){this.children=a}append(x){this.children.push(x)}remove(){}}
function setup(requestPort){
 const nodes=new Map([...html.matchAll(/ id="([\w-]+)"/g)].map(m=>[m[1],new Node()]));
 const get=id=>{assert.ok(nodes.has(id),id);return nodes.get(id)};
 const document={getElementById:get,querySelectorAll:()=>[],createElement:()=>new Node(),body:new Node()};
 const window={isSecureContext:true,addEventListener(){}};
 const context={window,document,navigator:{serial:{requestPort}},location:{hash:''},Blob,URL,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,setTimeout,clearTimeout,setInterval(){},Date};
 for(const code of scripts)vm.runInNewContext(code,context,{timeout:5000});return {window,get};
}
function fakePort(mode){
 let resolveRead;const reader={read:()=>new Promise(r=>{resolveRead=r}),cancel:async()=>{resolveRead?.({done:true})},releaseLock(){}};
 const port={open:async()=>{},close:()=>mode==='fail'?Promise.reject(Error('busy')):mode==='hang'?new Promise(()=>{}):Promise.resolve(),readable:{getReader:()=>reader},writable:{}};
 return port;
}
async function main(){
 for(const mode of ['ok','fail','hang']){
  let requests=0;const ui=setup(async()=>{requests++;return fakePort(mode)});await ui.get('connect').onclick();
  const result=await Promise.race([ui.window.rdpMaintenanceShutdown(),new Promise(r=>setTimeout(()=>r('pending'),50))]);
  assert.equal(result,mode==='ok'?true:mode==='fail'?false:'pending',mode);
  if(mode==='fail'){
   assert.equal(await ui.window.rdpMaintenanceShutdown(),false,'Failed port must stay blocking after active session clears');
   await ui.get('connect').onclick();assert.equal(requests,1,'Failed close must prevent opening another port');
  }
 }
 let closes=0;const retryPort=fakePort('ok');retryPort.close=()=>++closes===1?Promise.reject(Error('busy')):Promise.resolve();
 const retry=setup(async()=>retryPort);await retry.get('connect').onclick();
 assert.equal(await retry.window.rdpMaintenanceShutdown(),false);
 const pair=await Promise.all([retry.window.rdpMaintenanceShutdown(),retry.window.rdpMaintenanceShutdown()]);
 assert.deepEqual(pair,[true,true]);assert.equal(closes,2,'Concurrent retries must share one close');
 const pending=setup(()=>new Promise(()=>{}));void pending.get('connect').onclick();
 assert.equal(await pending.window.rdpMaintenanceShutdown(),false,'Open port chooser must block transition');
 console.log('1.90 maintenance transition: successful close, failed close, hanging close and chooser guarded (synthetic).');
}
main().catch(e=>{console.error(e);process.exitCode=1});
