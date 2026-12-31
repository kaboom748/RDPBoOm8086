'use strict';
// Embedded maintenance profile exchange simulated entirely offline.
const assert=require('node:assert/strict'),vm=require('node:vm'),{maintenancePage}=require('./build-console190');
const html=maintenancePage().html,script=html.split('<script>')[1].split('</script>')[0];
class Node{constructor(){this.dataset={};this.value='';this.disabled=false;this.hidden=false;this.attrs={}}setAttribute(k,v){this.attrs[k]=v}removeAttribute(k){delete this.attrs[k]}focus(){}}
const nodes=new Map([...html.matchAll(/ id="([\w-]+)"/g)].map(x=>[x[1],new Node()]));
const get=id=>{assert.ok(nodes.has(id),id);return nodes.get(id)};const window={};
const document={getElementById:get,createElement:()=>new Node(),body:{append(){}}};
vm.runInNewContext(script,{window,document,Blob,URL,setTimeout,clearTimeout},{timeout:5000});
assert.ok(window.RdpNet);assert.equal(get('net-arm').disabled,true,'Offline maintenance must not arm a port');
window.RdpNet.connected(true);get('net-dhcp').checked=false;
for(const [k,v] of Object.entries({ip:'192.0.2.30',mask:'255.255.255.0',gateway:'',peer:'192.0.2.1',dns1:'',dns2:''}))get('net-'+k).value=v;
get('net-form').onsubmit({preventDefault(){}});assert.match(get('net-note').textContent,/Armed/);
function frame(body){let crc=65535;for(const b of Buffer.from(body,'ascii')){crc^=b;for(let i=0;i<8;i++)crc=crc&1?(crc>>>1)^0xa001:crc>>>1}return body+'*'+crc.toString(16).toUpperCase().padStart(4,'0')}
let sent='';assert.equal(window.RdpNet.line(frame('@RQ03|0001'),s=>{sent=s;return Promise.resolve()}),true);assert.match(sent,/^@IP03\|0001\|/);
const body='@RN03|0001|16|000000000000|000000000000|C000021EFFFFFF0000000000C0000201|S|0000000000000000|00000000|00000000';
assert.equal(window.RdpNet.line(frame(body),()=>{}),true);
assert.match(get('net-verdict').textContent,/Static profile received/);
assert.match(get('net-reason').textContent,/does not confirm/);assert.equal(get('net-status').dataset.tone,'warn');
assert.equal(get('net-result-ip').textContent,'192.0.2.30');assert.equal(get('net-save').disabled,true,'Pending F10 must not appear as success');
window.RdpNet.connected(false);assert.equal(get('net-arm').disabled,true);
console.log('1.90 embedded maintenance: offline controls and synthetic static candidate 16h, F10 pending, passed.');
