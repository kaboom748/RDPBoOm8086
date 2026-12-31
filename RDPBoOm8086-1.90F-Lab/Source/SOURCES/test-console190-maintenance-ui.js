'use strict';
// Run both embedded maintenance scripts offline with a small DOM fixture.
const assert=require('node:assert/strict'),vm=require('node:vm'),{maintenancePage}=require('./build-console190');
const html=maintenancePage().html,scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
class Node{
 constructor(){this.dataset={};this.value='';this.style={};this.attrs={};this.children=[];this.rows=[];this.files=[];this.hidden=false;this.checked=false}
 setAttribute(k,v){this.attrs[k]=v}removeAttribute(k){delete this.attrs[k]}addEventListener(){}focus(){}replaceChildren(...a){this.children=a}append(x){this.children.push(x)}remove(){}
}
const nodes=new Map([...html.matchAll(/ id="([\w-]+)"/g)].map(m=>[m[1],new Node()]));
const get=id=>{assert.ok(nodes.has(id),id);return nodes.get(id)};
const document={getElementById:get,querySelectorAll:()=>[],createElement:()=>new Node(),body:new Node()};
const window={isSecureContext:false,addEventListener(){}};
const context={window,document,navigator:{},location:{hash:''},Blob,URL,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,setTimeout,clearTimeout,setInterval(){},Date};
for(const code of scripts)vm.runInNewContext(code,context,{timeout:5000});
assert.ok(window.RdpNet);assert.equal(typeof window.rdpMaintenanceShutdown,'function');
assert.equal(get('pane-network').hidden,false);assert.equal(get('net-arm').disabled,true);
get('tab-console').onclick();assert.equal(get('pane-console').hidden,false);assert.equal(get('pane-network').hidden,true);
get('tab-network').onclick();assert.equal(get('pane-network').hidden,false);
window.rdpMaintenanceShutdown().then(ok=>{assert.equal(ok,true);console.log('1.90 embedded maintenance: both scripts start, tabs work and offline shutdown succeeds (synthetic).')}).catch(e=>{console.error(e);process.exitCode=1});
