'use strict';
// Simulate the standalone page and both ends of its browser API in memory.
// No actual key, keyboard, network, or DOS installation is used.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{target}=require('./build-console170h');
const html=fs.readFileSync(target,'utf8').replace(/\r\n/g,'\n');
const script=html.split('<script>')[1].split('</script>')[0];
assert.ok(html.includes("'sha256-"+createHash('sha256').update(script).digest('base64')+"'"));
assert.doesNotMatch(html,/fetch\(|XMLHttpRequest|localStorage|innerHTML|<script[^>]+src=|sessionStorage|clipboard|console\.log/);
assert.match(html,/Trusted, isolated LAN/);assert.match(html,/LAN TEXT/);
const frame=Uint8Array.from(Buffer.from(script.match(/const sample="([^"]+)";/)[1],'base64'));
const nodes=new Map(),get=id=>{assert.ok(nodes.has(id),id);return nodes.get(id)};
class Node{
  constructor(id){
    if(id)this.id=id;
    this.events={};this.children=[];this.style={setProperty(k,v){this[k]=v}};
    this.classList={toggle(k,v){this[k]=v}};this.attrs={};this.value='';
  }
  setPointerCapture(id){this.pointer=id}
  contains(el){return !!el&&[get('sendLeft'),get('sendMiddle'),get('sendRight'),get('armClick')].includes(el)}
  getBoundingClientRect(){return {left:50,top:40,width:800,height:250}}
  set id(id){nodes.set(id,this)}
  setAttribute(k,v){this.attrs[k]=v}
  addEventListener(k,f){this.events[k]=f}
  emit(type,data={}){
    const event={type,preventDefault(){this.prevented=true},...data};
    this.events[type]?.(event);return event;
  }
  focus(){
    if(document.activeElement!==this){document.activeElement?.blur();document.activeElement=this;this.emit('focus')}
  }
  blur(){if(document.activeElement===this){document.activeElement=null;this.emit('blur')}}
  click(){if(!this.disabled){this.focus();this.emit('click')}}
  append(el){this.children.push(el)}
  replaceChildren(...kids){this.children=kids}
}
for(const [,id] of html.matchAll(/ id="(\w+)"/g))new Node(id);
const document=new Node(),window=new Node();
document.createElement=()=>new Node();document.getElementById=get;
let now=0,heartbeat,nextId=0;
const timers=new Map();
function advance(ms){
  const end=now+ms;
  while(timers.size){
    const [id,{at,callback}]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
    if(at>end)break;
    assert.ok(at>=now);now=at;timers.delete(id);callback();
  }
  now=end;
}
const peers=[];
class Mock{
  constructor(url,protocol){this.url=url;this.protocol=protocol;this.readyState=1;this.bufferedAmount=0;this.sent=[];peers.push(this)}
  close(){this.closed=true}
  send(bytes){assert.ok(bytes instanceof Uint8Array);assert.ok([2,8].includes(bytes.length));this.sent.push([...bytes])}
  receive(data){this.onmessage({data})}
}
vm.runInNewContext(script,{document,window,atob,Uint8Array,ArrayBuffer,performance:{now:()=>now},WebSocket:Mock,
  setTimeout(callback,n){timers.set(++nextId,{at:now+n,callback});return nextId},clearTimeout(id){timers.delete(id)},
  setInterval(f,n){assert.equal(n,500);heartbeat=f}},{timeout:5000});
const click=id=>get(id).click(),tap=(...scans)=>scans.forEach(scan=>click('k'+scan));
const status=s=>assert.equal(get('state').textContent,s),lit=(id,v)=>assert.equal(get(id).classList.lit,v);
const press=(code,extra={})=>{
  const e=get('type').emit('keydown',{code,...extra});get('type').emit('keyup',{code,...extra});return e;
};
function blocked(){for(const id of ['type','release','k1','k30','k69'])assert.equal(get(id).disabled,true,id)}
function cleared(){blocked();assert.ok(get('screen').hidden);assert.equal(get('screen').children.length,0)}
const token='AB'.repeat(16),ip='192.168.1.223';
function ask(host=ip,key=token){
  get('host').value=host;get('secret').value=key;
  get('form').emit('submit');assert.equal(get('secret').value,'');return peers.at(-1);
}
function start(){
  const ws=ask(ip,token.toLowerCase());
  assert.equal(ws.url,'ws://'+ip+':8086/text');assert.equal(ws.protocol,'k'+token);assert.equal(ws.binaryType,'arraybuffer');
  ws.onopen();ws.receive('WAIT');status('Local approval');blocked();
  ws.receive('READY');status('Verifying');blocked();return ws;
}
function active(){
  const ws=start();ws.receive(frame.buffer);blocked();ws.receive('K2');status('Connected');
  assert.equal(get('type').disabled,false);assert.equal(get('screen').children.length,25);return ws;
}
function check(ws,word){assert.deepEqual(ws.sent.at(-1),[word&255,word>>8])}
function mouseData(type=4,buttons=0,x=152,y=72){
  return Uint8Array.of(type,buttons,x,x>>>8,y,y>>>8).buffer;
}
const pollBytes=Array(8).fill(255);
const point=(x,y,opts={})=>get('screen').emit('click',{isTrusted:true,button:0,clientX:50+x,clientY:40+y,...opts});
function poll(ws){
  const n=ws.sent.length;
  now+=500;heartbeat();assert.equal(ws.sent.length,n+1);assert.deepEqual(ws.sent[n],pollBytes);
}
function report(ws,...args){ws.receive(mouseData(...args));status('Connected')}
function armed(value){assert.equal(get('move').attrs['aria-pressed'],String(value))}
function coordinate(x,y){assert.equal(get('position').textContent,'X '+x+'  Y '+y)}
function setRange(w,h){
  get('spanX').value=String(w);get('spanY').value=String(h);get('spanY').emit('input');
}
// No unacknowledged input may be replayed after a page transition.
const ws=active();
tap(30);assert.deepEqual(ws.sent.at(-1),[97,30]);
assert.match(get('feedback').textContent,/Waiting for DOS: keyboard key/);
const sent=ws.sent.length;
ws.receive('PAUSE');status('Paused');blocked();assert.equal(ws.closed,undefined);
ws.receive('A2');ws.receive(mouseData());ws.receive('LIVE');status('Paused');
ws.receive('READY');status('Verifying');blocked();
ws.receive('A2');ws.receive(mouseData());blocked();
ws.receive(frame.buffer);blocked();ws.receive('K2');blocked();
assert.deepEqual(ws.sent.at(-1),[255,255]);assert.equal(ws.sent.length,sent+1);
ws.receive('K2');status('Connected');assert.equal(get('type').disabled,false);
tap(48);assert.deepEqual(ws.sent.at(-1),[98,48]);ws.receive('A2');
// Heartbeats keep a long-running DOS program connected; a late reply is
// consumed once, without replaying it or sending another mouse request.
poll(ws);const pollSent=ws.sent.length;
assert.match(get('feedback').textContent,/Waiting for DOS: automatic mouse status check/);
now+=6000;ws.receive('LIVE');heartbeat();
assert.equal(ws.closed,undefined);assert.equal(ws.sent.length,pollSent);blocked();
assert.match(get('feedback').textContent,/not confirmed the automatic mouse status check/);
ws.receive(mouseData());status('Connected');assert.equal(ws.sent.length,pollSent);
assert.equal(get('type').disabled,false);
assert.doesNotMatch(get('feedback').textContent,/automatic mouse status check/);
poll(ws);const mouseSent=ws.sent.length;
ws.receive('PAUSE');ws.receive('LIVE');ws.receive('READY');ws.receive(frame.buffer);ws.receive('K2');blocked();
assert.deepEqual(ws.sent.at(-1),[255,255]);ws.receive('K2');
assert.equal(ws.closed,undefined);assert.equal(ws.sent.length,mouseSent+1);status('Connected');
click('stop');cleared();

// A stalled command is named accurately and never repeated or followed by
// new input before its matching acknowledgement arrives.
{
  const peer=active();
  tap(30);assert.match(get('feedback').textContent,/Waiting for DOS: keyboard key/);
  const count=peer.sent.length;
  now+=6000;peer.receive('LIVE');heartbeat();blocked();
  assert.match(get('feedback').textContent,/not confirmed the keyboard key/);
  tap(48);assert.equal(peer.sent.length,count);
  peer.receive('A2');assert.equal(peer.sent.length,count);
  assert.equal(get('type').disabled,false);
  assert.doesNotMatch(get('feedback').textContent,/keyboard key/);
  click('stop');cleared();
}
{
  const peer=active();poll(peer);report(peer);
  click('move');point(400,60);
  assert.match(get('feedback').textContent,/Waiting for DOS: mouse movement/);
  const count=peer.sent.length;
  now+=6000;peer.receive('LIVE');heartbeat();blocked();
  assert.match(get('feedback').textContent,/not confirmed the mouse movement/);
  assert.equal(peer.sent.length,count);
  report(peer);assert.equal(peer.sent.length,count);
  assert.equal(get('type').disabled,false);
  assert.doesNotMatch(get('feedback').textContent,/mouse movement/);
  click('stop');cleared();
}
for(const [which,pattern] of [['click',/mouse click/],['drag',/mouse drag/]]){
  const peer=active();poll(peer);report(peer);
  if(which==='click'){click('armClick');click('sendLeft')}
  else{click('drag');point(400,60);click('sendDrag')}
  assert.match(get('feedback').textContent,pattern);
  const count=peer.sent.length;
  now+=6000;peer.receive('LIVE');heartbeat();blocked();
  assert.match(get('feedback').textContent,pattern);
  assert.match(get('feedback').textContent,/not confirmed/);
  assert.equal(peer.sent.length,count);
  click('stop');cleared();
}
{
  // An accepted click subsequently requires a status poll. Name the poll
  // without claiming that the DOS program has read the click.
  const peer=active();poll(peer);report(peer);click('armClick');click('sendLeft');
  report(peer,68);now+=500;heartbeat();
  assert.match(get('feedback').textContent,/automatic mouse status check for left click/);
  const count=peer.sent.length;
  now+=6000;peer.receive('LIVE');heartbeat();blocked();
  assert.match(get('feedback').textContent,/not confirmed the automatic mouse status check for left click/);
  assert.equal(peer.sent.length,count);
  click('stop');cleared();
}
console.log('Full 1.70H console: request types identified, retained session, paused input, stale replies and no replay OK.');

