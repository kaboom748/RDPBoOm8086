'use strict';
// Experimental LAN and serial text console. Existing 1.70I stays unchanged.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {page:oldPage}=require('./build-console170i');
const target=path.join(__dirname,'..','RDPBoOm8086-Console181.html');
function one(s,a,b){assert.equal(s.split(a).length,2,'Missing or ambiguous marker: '+a);return s.replace(a,()=>b)}
function page(){
  let html=oldPage();
  const begin=html.indexOf('<script>')+8,end=html.indexOf('</script>',begin);assert.ok(begin>=8&&end>begin);
  const original=html.slice(begin,end),transport=fs.readFileSync(path.join(__dirname,'serial-console181.js'),'utf8').replace(/\r\n/g,'\n');
  let script=original;
  script=one(script,"  $('host').disabled=$('secret').disabled=false;$('secret').value='';", "  $('host').disabled=$('secret').disabled=$('linkMode').disabled=$('baud').disabled=false;$('secret').value='';updateLinkMode();");
  script=one(script,"  $('host').disabled=$('secret').disabled=true;$('secret').value='';", "  $('host').disabled=$('secret').disabled=$('linkMode').disabled=$('baud').disabled=true;$('secret').value='';");
  script=one(script,"Confirm LAN TEXT on the DOS PC. Wait for Allow once and press F10.","Confirm the request on the DOS PC. Wait for Allow once and press F10.");
  const marker="$('form').addEventListener('submit',connect);";
  script=one(script,marker,`
function updateLinkMode(){
  const serial=$('linkMode').value==='serial';$('host').required=!serial;
  $('hostLabel').hidden=serial;$('baudLabel').hidden=!serial;
  $('serialHelp').hidden=!serial;$('lanHelp').hidden=serial;
}
function connect181(e){
  if($('linkMode').value!=='serial'){connect(e);return}
  e.preventDefault();if(phase!=='idle')return;
  const token=$('secret').value.toUpperCase(),baud=Number($('baud').value);
  if(!/^[A-F0-9]{32}$/.test(token)){info('Check details','Enter the 32-digit hexadecimal driver key.','amber');return}
  let peer;
  try{peer=serial181Socket(token,baud)}catch{info('Serial unavailable','Use Web Serial in a secure context, and choose a supported speed.','amber');return}
  start(false);phase='request';last=now();socket=peer;
  put('target','Serial '+baud+' baud');put('empty','Opening serial port');
  info('Connecting','Select the serial port. The DOS PC must approve COM TEXT.','amber');
  peer.onopen=()=>{if(peer===socket){last=now();put('empty','Waiting for the DOS PC')}};
  peer.onactivity=()=>{if(peer===socket)last=now()};
  peer.onmessage=e=>{if(peer!==socket)return;try{receive(e.data)}catch{closeSession('Session stopped','A serial message or screen could not be verified. Request fresh access.','amber')}};
  peer.onerror=()=>{if(peer===socket)closeSession('Serial unavailable','Check the port, cable, speed, key and DOS driver. Request access again.','amber')};
  peer.onclose=()=>{if(peer===socket)closeSession('Disconnected','The serial link ended. Request fresh access on the DOS PC.')};
  try{peer.begin()}catch{closeSession('Serial unavailable','Select an available serial port and try again.','amber')}
}
$('linkMode').addEventListener('change',updateLinkMode);
updateLinkMode();
$('form').addEventListener('submit',connect181);`);
  script=one(script,'setInterval(()=>{\n  if(!socket)return;',"setInterval(()=>{\n  if(!socket)return;\n  if($('linkMode').value==='serial'&&socket.readyState===0)return;\n  if($('linkMode').value==='serial'&&phase!=='waiting'&&now()-last>=12000){closeSession('Connection timed out','The serial link stopped responding. Request fresh access.','amber');return}");
  script=one(script,"(()=>{'use strict';","(()=>{'use strict';\n"+transport);
  html=html.slice(0,begin)+script+html.slice(end);
  const oldDigest=createHash('sha256').update(original).digest('base64'),digest=createHash('sha256').update(script).digest('base64');
  html=one(html,"'sha256-"+oldDigest+"'","'sha256-"+digest+"'");
  html=one(html,'<label for="host">DOS PC address<input id="host"', '<label for="linkMode">Connection<select id="linkMode"><option value="lan">LAN</option><option value="serial">Serial</option></select></label>\n    <label id="baudLabel" for="baud" hidden>Serial speed<select id="baud"><option>9600</option><option>19200</option><option>38400</option><option>57600</option><option>115200</option></select></label>\n    <label id="hostLabel" for="host">DOS PC address<input id="host"');
  html=one(html,'<p class="security"><strong>Trusted, isolated LAN only.</strong> The key, screen, keystrokes and mouse data travel unencrypted.</p>', '<p class="security"><strong>Trusted connections only.</strong> The key, screen, keystrokes and mouse data travel unencrypted.</p>\n  <p id="lanHelp">LAN uses the DOS PC address and driver key.</p><p id="serialHelp" hidden>On DOS enable the listener once with ECHO SCOM&gt;RDPINFO. After SOFF or STOP, enable it again. Select the correct port and speed, then approve COM TEXT on the DOS PC.</p>');
  html=one(html,'</style>','select{background:#0b151c;color:var(--ink);border:1px solid #395362;border-radius:7px;padding:10px 12px;font:inherit;width:100%}select:focus-visible{outline:3px solid var(--amber);outline-offset:3px}\n</style>');
  return one(html,'Full 1.70I ','Full 1.81 ');
}
module.exports={page,target};
if(require.main===module){const html=page();if(process.argv[2]==='--check')assert.equal(fs.readFileSync(target,'utf8'),html);else if(process.argv.length===2)fs.writeFileSync(target,html);else throw Error('Usage: node build-console181.js [--check]');console.log(path.basename(target),Buffer.byteLength(html),'bytes')}
