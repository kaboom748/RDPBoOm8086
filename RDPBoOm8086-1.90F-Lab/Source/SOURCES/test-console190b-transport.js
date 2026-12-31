'use strict';
// The combined HTML is run inside a sandbox with two fake endpoints. The
// only packets sent are to in-memory arrays, using a synthetic key.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {target}=require('./build-console190'),{serial181Codec}=require('./serial-console181');
const html=fs.readFileSync(target,'utf8'),script=html.split('<script>')[1].split('</script>')[0];
const sample=Uint8Array.from(Buffer.from(script.match(/const sample="([^"]+)";/)[1],'base64'));
assert.match(html,/<option value="auto" selected>Automatic<\/option>/);
assert.match(html,/<select id="linkFirst"><option value="lan" selected>Network/);
assert.doesNotMatch(script,/navigator\.serial\.getPorts|sessionStorage|localStorage/);
function fixture({serial=true}={}){
  const nodes=new Map(),get=id=>{assert.ok(nodes.has(id),id);return nodes.get(id)};
  class Node{
    constructor(id){if(id)this.id=id;this.events={};this.children=[];this.attrs={};this.style={setProperty(){}};this.classList={toggle(){}};this.value=''}
    set id(v){nodes.set(v,this)}
    setAttribute(k,v){this.attrs[k]=v}
    addEventListener(k,f){this.events[k]=f}
    emit(name,data={}){this.events[name]?.({type:name,preventDefault(){},...data})}
    click(){if(!this.disabled)this.emit('click',{isTrusted:true})}
    append(node){this.children.push(node)}
    replaceChildren(...nodes){this.children=nodes}
    contains(){return false}
    focus(){document.activeElement=this}
    blur(){document.activeElement=null}
  }
  for(const [,id] of html.matchAll(/ id="(\w+)"/g))new Node(id);
  const document=new Node(),window=new Node();
  document.createElement=()=>new Node();document.getElementById=get;
  get('maintenanceFrame').hidden=true;
  for(const [name,value] of Object.entries({baud:'9600',host:'192.168.100.20',linkMode:'auto',linkFirst:'lan',backgroundMode:'bright'}))get(name).value=value;
  let clock=0,heartbeat,closeBlocked=false,cancelled=false,requests=0,opens=0,closes=0;
  const peers=[],writes=[],serialReads=[];
  class MockSocket{
    constructor(url,protocol){this.readyState=1;this.bufferedAmount=0;this.protocol=protocol;this.url=url;this.sent=[];peers.push(this)}
    close(){this.closed=true}
    send(data){this.sent.push([...data])}
    receive(data){this.onmessage({data})}
  }
  const reader={
    read:()=>new Promise(resolve=>serialReads.push(resolve)),
    cancel(){while(serialReads.length)serialReads.shift()({done:true});return Promise.resolve()},
    releaseLock(){}
  };
  const writer={async write(packet){writes.push(packet.slice())},releaseLock(){}};
  const port={
    async open(){opens++},async close(){closes++;if(closeBlocked)throw Error('Test busy')},
    writable:{getWriter:()=>writer},readable:{getReader:()=>reader}
  };
  const env={document,window,atob,Uint8Array,Uint16Array,ArrayBuffer,TextDecoder,Promise,
    navigator:serial?{serial:{async requestPort(){requests++;if(cancelled)throw Object.assign(Error('cancel'),{name:'NotFoundError'});return port}}}:{},
    isSecureContext:true,crypto:{getRandomValues:a=>(a[0]=73,a)},WebSocket:MockSocket,
    setTimeout,clearTimeout,setInterval(f){heartbeat=f},performance:{now:()=>clock}};
  vm.runInNewContext(script,env,{timeout:5000});
  function set(id,value){get(id).value=value;get(id).emit('change')}
  function submit(){get('secret').value='AB'.repeat(16);get('form').emit('submit');assert.equal(get('secret').value,'')}
  function offline(){
    assert.equal(get('screen').hidden,true);assert.equal(get('screen').children.length,0);
    assert.equal(get('type').disabled,true);assert.equal(get('k30').disabled,true);assert.equal(get('secret').value,'');
  }
  function idle(){assert.equal(get('switchPanel').hidden,true);offline()}
  function tick(ms){clock+=ms;heartbeat()}
  function lanActive(){
    submit();const peer=peers.at(-1);peer.onopen();peer.receive('WAIT');
    assert.match(get('note').textContent,/LAN TEXT/);peer.receive('READY');
    assert.equal(get('type').disabled,true);peer.receive(sample.slice().buffer);
    peer.receive('K2');assert.equal(get('lanState').textContent,'Connected');
    return peer;
  }
  function offered(next){
    offline();assert.equal(get('switchPanel').hidden,false);
    assert.equal(get('switchLink').textContent,'Use '+next+' instead');assert.match(get('switchHint').textContent,/F10/);
  }
  async function settle(){for(let n=0;n<10;n++)await new Promise(r=>setImmediate(r))}
  async function comActive(){
    submit();await settle();
    let sequence=73;
    async function send(data){
      assert.ok(serialReads.length);serialReads.shift()({done:false,value:serial181Codec().pack(0x81,sequence++,data)});await settle();
    }
    const msg=s=>send(Uint8Array.from([0x81,s.length,...Buffer.from(s)]));
    assert.equal(writes.at(-1)[2],1);await msg('WAIT');assert.match(get('note').textContent,/COM TEXT/);
    await msg('READY');assert.equal(get('type').disabled,true);
    const wire=Uint8Array.from([0x82,126,sample.length>>8,sample.length&255,...sample]);
    for(let i=0;i<wire.length;i+=400)await send(wire.slice(i,i+400));
    await msg('K2');assert.equal(get('serialState').textContent,'Connected');
    assert.equal(get('type').disabled,false);
  }
  return {get,set,submit,offline,idle,lanActive,comActive,offered,settle,tick,writes,peers,
    denyPicker(){cancelled=true},blockClose(v){closeBlocked=v},
    counts(){return [peers.length,requests,opens,closes]}};
}
async function main(){
  {
    const f=fixture(),{get}=f;
    assert.deepEqual(f.counts(),[0,0,0,0]);assert.equal(get('serialState').textContent,'Idle');
    assert.equal(get('lanDestination').textContent,'192.168.100.20');
    assert.equal(get('serialDestination').textContent,'9600 baud');
    f.set('baud','19200');assert.equal(get('serialDestination').textContent,'19200 baud');
    f.set('baud','9600');assert.deepEqual(f.counts(),[0,0,0,0]);
    const old=f.lanActive();assert.equal(get('linkFirst').disabled,true);
    get('k30').click();get('k48').click();assert.equal(old.sent.length,1);
    old.onerror();f.offered('serial');f.tick(120000);
    assert.deepEqual(f.counts(),[1,0,0,0]);assert.equal(old.sent.length,1);
    get('switchLink').emit('click',{isTrusted:false});
    assert.equal(get('linkFirst').value,'lan');f.offered('serial');
    get('switchLink').click();f.idle();
    assert.deepEqual(f.counts(),[1,0,0,0],'Switch should only select the route');
    assert.equal(get('host').required,false);assert.equal(get('linkFirst').value,'serial');
    await f.comActive();old.receive('A2');old.onerror();
    assert.equal(get('serialState').textContent,'Connected');
    assert.equal(f.writes.filter(p=>p[2]===3).length,0,'Old key replayed on COM');
    get('k30').click();get('k48').click();await f.settle();
    assert.equal(f.writes.filter(p=>p[2]===3).length,1);
    f.blockClose(true);f.tick(12001);await f.settle();f.offline();
    assert.equal(get('serialState').textContent,'Close failed');
    assert.equal(get('switchLink').disabled,true);get('switchLink').click();
    assert.equal(get('linkFirst').value,'serial');
    f.blockClose(false);get('retryKVMClose').click();await f.settle();f.offered('network');
    assert.deepEqual(f.counts(),[1,1,1,2]);
    get('switchLink').click();assert.equal(get('host').required,true);
    const current=f.lanActive();assert.equal(current.sent.length,0,'Old key replayed on LAN');
    assert.equal(f.writes.filter(p=>p[2]===3).length,1,'Repeated COM key');
    assert.deepEqual(f.counts(),[2,1,1,2]);get('stop').click();f.idle();
  }
  for(const reason of ['timeout','lost','declined','clean','protocol','waitTimeout','reject','explicit']){
    const f=fixture();f.submit();const peer=f.peers[0];
    if(reason==='reject')peer.protocol='not-accepted';
    peer.onopen();
    if(reason==='lost')peer.onclose({wasClean:false});
    if(reason==='timeout')f.tick(15001);
    if(reason==='clean')peer.onclose({wasClean:true});
    if(reason==='explicit')f.get('stop').click();
    if(reason==='protocol')peer.receive('unexpected');
    if(reason==='declined'){peer.receive('WAIT');peer.receive('DENIED')}
    if(reason==='waitTimeout'){peer.receive('WAIT');f.tick(50001)}
    if(reason==='lost'||reason==='timeout')f.offered('serial');else f.idle();
    assert.deepEqual(f.counts(),[1,0,0,0]);assert.ok(peer.closed);
  }
  {
    const f=fixture();f.set('linkMode','lan');f.submit();f.peers[0].onerror();f.idle();
    f.set('linkMode','serial');f.submit();await f.settle();f.tick(12001);await f.settle();f.idle();
    assert.deepEqual(f.counts(),[1,1,1,1]);
  }
  {
    const f=fixture();f.set('linkFirst','serial');f.denyPicker();f.submit();await f.settle();
    assert.equal(f.get('state').textContent,'Cancelled');f.idle();assert.deepEqual(f.counts(),[0,1,0,0]);
  }
  {
    const f=fixture();f.set('linkFirst','serial');await f.comActive();
    f.get('stop').click();await f.settle();f.idle();assert.deepEqual(f.counts(),[0,1,1,1]);
    f.get('sample').click();f.tick(60000);f.get('stop').click();f.idle();assert.deepEqual(f.counts(),[0,1,1,1]);
  }
  {
    const f=fixture({serial:false});f.set('linkFirst','serial');f.submit();f.offered('network');
    f.get('switchLink').click();f.submit();f.peers[0].onerror();f.idle();
    assert.equal(f.get('serialState').textContent,'No Web Serial');assert.deepEqual(f.counts(),[1,0,0,0]);
  }
  console.log('1.90F dual browser: explicit fallback both ways, route states, fresh consent, no replay, close gates, manual modes and cancellation passed.');
}
main().catch(error=>{console.error(error);process.exitCode=1});

