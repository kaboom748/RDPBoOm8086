'use strict';
// Synthetic @RN03 exchanges with the actual embedded maintenance script.
// No real port, network, signing key or DOS machine.
const assert=require('node:assert/strict'),vm=require('node:vm'),{maintenancePage}=require('./build-console190');
const html=maintenancePage().html,script=html.split('<script>')[1].split('</script>')[0];
class Node{constructor(){this.dataset={};this.value='';this.disabled=false;this.hidden=false;this.attrs={}}setAttribute(k,v){this.attrs[k]=v}removeAttribute(k){delete this.attrs[k]}focus(){}}
function setup(dynamic=false){
 const nodes=new Map([...html.matchAll(/ id="([\w-]+)"/g)].map(x=>[x[1],new Node()]));
 const get=id=>{assert.ok(nodes.has(id),id);return nodes.get(id)},window={};
 const document={getElementById:get,createElement:()=>new Node(),body:{append(){}}};
 vm.runInNewContext(script,{window,document,Blob,URL,setTimeout,clearTimeout},{timeout:5000});
 const net=window.RdpNet;net.connected(true);get('net-dhcp').checked=dynamic;
 for(const [k,v] of Object.entries({ip:'192.0.2.30',mask:'255.255.255.0',gateway:'',peer:'192.0.2.1',dns1:'',dns2:''}))get('net-'+k).value=v;
 get('net-form').onsubmit({preventDefault(){}});let sent='';net.line(frame('@RQ03|0001'),s=>{sent=s;return Promise.resolve()});assert.match(sent,dynamic?/^@DH03\|0001\|/:/^@IP03\|0001\|/);
 return {get,net};
}
function frame(body){let crc=65535;for(const b of Buffer.from(body,'ascii')){crc^=b;for(let i=0;i<8;i++)crc=crc&1?(crc>>>1)^0xa001:crc>>>1}return body+'*'+crc.toString(16).toUpperCase().padStart(4,'0')}
function response(id,code,ip='C000021E',dns='0000000000000000'){
 return frame('@RN03|'+id+'|'+code+'|000000000000|000000000000|'+ip+'FFFFFF0000000000C0000201|S|'+dns+'|00000000|00000000');
}
for(const [code,label,tone] of [['17','Resident IPv4 applied for this boot','ok'],['18','Not applied','error']]){
 const {get,net}=setup(),send=()=>{};
 const initial=get('net-verdict').textContent;
 net.line(response('0001',code),send);assert.equal(get('net-verdict').textContent,initial,'Terminal reply before candidate must be ignored');
 net.line(response('0001','16'),send);assert.equal(get('net-verdict').textContent,'Static profile received');
 assert.equal(get('net-status').dataset.tone,'warn');assert.equal(get('net-arm').disabled,true,'Keep the candidate pending after the original controller clears');
 get('net-form').onsubmit({preventDefault(){}});assert.equal(get('net-arm').disabled,true);
 net.line(response('0002',code),send);assert.equal(get('net-verdict').textContent,'Static profile received','Wrong ID changed result');
 net.line(response('0001',code,'C000021F'),send);assert.equal(get('net-verdict').textContent,'Static profile received','Different address changed result');
 net.line(response('0001',code,'C000021E','0808080800000000'),send);assert.equal(get('net-verdict').textContent,'Static profile received','Different DNS changed result');
 net.line(response('0001',code),send);assert.equal(get('net-verdict').textContent,label);assert.equal(get('net-status').dataset.tone,tone);
 assert.equal(get('net-arm').disabled,false);assert.equal(get('net-save').disabled,true);
 net.line(response('0001',code==='17'?'18':'17'),send);assert.equal(get('net-verdict').textContent,label,'Duplicate terminal changed result');
 net.connected(false);
}
{
 const {get,net}=setup();net.line(response('0001','16'),()=>{});net.connected(false);net.connected(true);
 const old=get('net-verdict').textContent;net.line(response('0001','17'),()=>{});assert.equal(get('net-verdict').textContent,old,'Stale reply crossed a disconnect');net.connected(false);
}
console.log('1.90 /APPLY synthetic 16h -> 17h/18h, pending controller, ID/profile correlation and stale reply guards passed.');

for (const code of ['17','18']){
 const {get,net}=setup(true),send=()=>{};
 const msg=(id,rc,peer='C0000201')=>frame('@RN03|'+id+'|'+rc+'|000000000000|000000000000|000000000000000000000000'+peer+'|D|0000000000000000|00000000|00000000');
 const old=get('net-verdict').textContent;
 net.line(response('0001','16'),send);net.line(msg('0001','16','C0000203'),send);
 assert.equal(get('net-verdict').textContent,old);
 net.line(msg('0001','16'),send);assert.equal(get('net-verdict').textContent,'DHCP requested');
 net.line(msg('0002',code),send);net.line(msg('0001',code,'C0000203'),send);
 assert.equal(get('net-verdict').textContent,'DHCP requested');
 net.line(msg('0001',code),send);
 assert.equal(get('net-verdict').textContent,code==='17'?'DHCP started for this boot':'Not applied');
 assert.equal(get('net-save').disabled,true);
 net.connected(false);
}
console.log('1.90F DHCP receipt, confirmation and profile binding passed.');
