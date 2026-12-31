'use strict';
// Self-contained page and workspace switches, synthetic browser; no ports or LAN.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{createHash}=require('node:crypto');
const {page,maintenancePage}=require('./build-console190');
const html=page(),maint=maintenancePage(),hash=s=>createHash('sha256').update(s).digest('base64');
const scripts=[...maint.html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]);
assert.equal(scripts.length,2);assert.doesNotMatch(maint.html,/script-src 'unsafe-inline'/);
for(const s of scripts){assert.ok(html.includes("'sha256-"+hash(s)+"'"));assert.ok(maint.html.includes("'sha256-"+hash(s)+"'"))}
assert.match(maint.html,/RDPCON \/LAN/);assert.match(maint.html,/rdpMaintenanceShutdown/);
assert.match(html,/ECHO SOFF&gt;RDPINFO/);assert.match(html,/not yet tested on a physical DOS PC/);assert.match(html,/frame-src 'self'/);
assert.doesNotMatch(html,/<script[^>]+src=|fetch\(|XMLHttpRequest/);
const script=html.split('<script>')[1].split('</script>')[0];assert.ok(html.includes("'sha256-"+hash(script)+"'"));
const nodes=new Map();class Node{
 constructor(id){if(id)nodes.set(id,this);this.events={};this.children=[];this.style={setProperty(){}};this.classList={toggle(){}};this.value='';this.attrs={};this.hidden=false}
 set id(v){nodes.set(v,this)}setAttribute(k,v){this.attrs[k]=v}addEventListener(k,f){this.events[k]=f}emit(k,data={}){return this.events[k]?.({preventDefault(){},...data})}
 replaceChildren(...a){this.children=a}append(x){this.children.push(x)}contains(){return false}focus(){}blur(){}
}
for(const [,id] of html.matchAll(/ id="(\w+)"/g))new Node(id);
const get=id=>{assert.ok(nodes.has(id),id);return nodes.get(id)};get('linkMode').value='lan';get('baud').value='9600';get('maintenanceFrame').hidden=true;
const document=new Node(),window=new Node();document.getElementById=get;document.createElement=()=>new Node();
const ctx={document,window,atob,Uint8Array,ArrayBuffer,TextDecoder,performance:{now:()=>0},setTimeout,clearTimeout,setInterval(){}};
const instrumented=script.slice(0,-5)+"globalThis.test190={setSocket:(p)=>{socket=p;phase='live'},gate:()=>kvmReleaseGate,ready:()=>kvmReady};})();";
vm.runInNewContext(instrumented,ctx,{timeout:5000});
async function settle(){for(let i=0;i<15;i++)await new Promise(r=>setImmediate(r))}
async function main(){
 let release;const gate=new Promise(r=>{release=r});let called=false;
 get('linkMode').value='serial';ctx.test190.setSocket({close(){called=true},whenReleased(){return gate}});
 get('showMaintenance').emit('click');await settle();assert.ok(called);assert.equal(get('maintenanceFrame').hidden,true,'Opened maintenance before KVM release');
 assert.equal(ctx.test190.ready(),false);get('form').emit('submit');assert.equal(get('state').textContent,'Serial port closing','Reconnect bypassed pending port close');
 release(true);await settle();assert.equal(get('maintenanceFrame').hidden,false);assert.equal(get('kvmPage').hidden,true);
 assert.equal(ctx.test190.ready(),true);
 assert.equal(get('maintenanceFrame').srcdoc,maint.html);assert.equal(get('maintenanceGuide').hidden,false);
 get('maintenanceFrame').contentWindow={rdpMaintenanceShutdown:async()=>false};get('showKVM').emit('click');await settle();
 assert.equal(get('maintenanceFrame').hidden,false,'Left maintenance after failed release');assert.match(get('workspaceNote').textContent,/could not be released/);
 get('maintenanceFrame').contentWindow={rdpMaintenanceShutdown:async()=>true};get('showKVM').emit('click');await settle();
 assert.equal(get('maintenanceFrame').hidden,true);assert.equal(get('kvmPage').hidden,false);assert.equal(get('maintenanceFrame').srcdoc,'');
 // A failed KVM release cannot open a different serial workspace.
 ctx.test190.setSocket({close(){},whenReleased:async()=>false});get('showMaintenance').emit('click');await settle();
 assert.equal(get('maintenanceFrame').hidden,true);assert.match(get('workspaceNote').textContent,/could not be released/);assert.equal(ctx.test190.ready(),false);
 get('form').emit('submit');assert.equal(get('state').textContent,'Serial port closing','Reconnect bypassed failed port close');
 console.log('1.90 offline page/CSP and exclusive workspace transitions passed (synthetic).');
}
main().catch(e=>{console.error(e);process.exitCode=1});
