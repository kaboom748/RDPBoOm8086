'use strict';
// One self-contained page: isolated KVM and maintenance views.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{page:consolePage}=require('./build-console181');
const transports=require('./build-transport190b');
const target=path.join(__dirname,'..','RDPBoOm8086-Console190.html');
const hash=s=>createHash('sha256').update(s).digest('base64');
function one(s,a,b){assert.equal(s.split(a).length,2,'Missing or ambiguous 1.90 marker: '+a);return s.replace(a,()=>b)}
function maintenancePage(){
  let html=fs.readFileSync(path.join(__dirname,'..','RDPBoOm8086.html'),'utf8').replace(/\r\n/g,'\n');
  html=one(html,'<span class="net-badge">RDPCON /LAN</span>','<span class="net-badge">/APPLY or /LAN</span>');
  html=one(html,'<strong>Resident LAN</strong> uses <code>/IP</code> or <code>/DHCP</code> in CONFIG.SYS. Add <code>/WEB</code> for the LAN monitor. Type <code>ECHO IP&gt;RDPINFO</code> at the DOS prompt to see the address. The tests below require a boot without either resident LAN option.',
    '<strong>Resident LAN</strong> &middot; Arm the profile and run <code>RDPCON /APPLY</code> on DOS. Confirm with F10. Check <code>ECHO IP&gt;RDPINFO</code> for the current address. The separate /LAN diagnostic requires an unclaimed adapter.');
  html=one(html,'RDPCON requests a new IPv4 lease for each test and exits when the test ends. The separate resident DHCP option in CONFIG.SYS starts a new discovery about halfway through each lease.',
    'With /APPLY, the driver requests a lease and keeps serving an active connection during renewal. A successful change starts DHCP. Check the assigned address on DOS. With /LAN, RDPCON requests a lease for one test.');
  html=one(html,'Test the DOS connection</h2>','Foreground test only &middot; RDPCON /LAN</h2>');
  html=one(html,'<strong>Enable the optional resident LAN service</strong>', '<strong>Full 1.90F startup profiles</strong>Use /AUTO for LAN first, /AUTO=COM for serial first, /LANONLY, /COMONLY or /OFF. The automatic modes require a dedicated COM port and IRQ. Run <code>ECHO TSTA&gt;RDPINFO</code> to check both links. See README.md for live changes.</li><li><strong>Legacy resident LAN options</strong>');
  html=one(html,'<strong>Share text with optional /LOG</strong>', '<strong>Legacy /TX only</strong> Explicit transport profiles disable synchronous log output. ');
  const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];assert.equal(scripts.length,2);
  const originalNetwork=scripts[0][1],original=scripts[1][1];let network=originalNetwork,viewer=original;
  network=one(network,"['Lease received without a target','No gateway was supplied. Enter a local ping target, arm the profile and retry from DOS.']",
    "['Lease received without a target','No gateway was supplied. Enter a local ping target, arm the profile and retry from DOS.'],\n    ['Static profile received','Check the displayed address and approve with physical F10 on DOS. This does not confirm that the address was applied.'],\n    ['Resident IPv4 applied for this boot','DOS confirmed the static address was applied in memory. It does not change CONFIG.SYS and lasts until reboot.'],\n    ['Not applied','DOS reported that the static address was not applied.']");
  network=one(network,'let online=false,armed=null,pending=null,readyToSave=null;',
    'let online=false,armed=null,pending=null,applyPending=null,readyToSave=null;');
  network=one(network,"$('editor').disabled=false;$('arm').disabled=!online;",
    "$('editor').disabled=false;$('arm').disabled=!online||!!applyPending;");
  network=one(network,"note(online?'Arming allows one reply to a profile request from DOS.':'Open the serial port to arm a profile. The DOS PC must request it.');",
    "note(applyPending?'Waiting for the DOS PC local approval result. Close the serial port to stop waiting.':online?'Arming allows one reply to a profile request from DOS.':'Open the serial port to arm a profile. The DOS PC must request it.');");
  network=one(network,'online=!!open;armed=null;clearPending();idle();',
    'online=!!open;armed=null;applyPending=null;clearPending();idle();');
  network=one(network,'if(!online||pending)return;\n    if(armed)',
    'if(!online||pending||applyPending)return;\n    if(armed)');
  network=network.replaceAll('before repeating RDPCON /LAN.', 'before running the command again.')
    .replaceAll('then repeat RDPCON /LAN.', 'then repeat the DOS command.')
    .replaceAll('before typing RDPCON /LAN on the DOS PC.', 'before running the DOS command again.');
  network=one(network,'const attempt=pending={id};',"const attempt=pending={id,kind:payload.slice(1,3),body:payload.slice(11)};");
  network=one(network,'    const result=messages[parseInt(ss,16)];',`    const result=kind==='D'&&ss==='16'?['DHCP requested','Confirm the change with F10 on the DOS PC.']:
      kind==='D'&&ss==='17'?['DHCP started for this boot','The old address was cleared. Check ECHO IP>RDPINFO on DOS for the new lease.']:
      kind==='D'&&ss==='18'?['Not applied','DOS did not start DHCP.']:messages[parseInt(ss,16)];`);
  network=one(network,'Armed for one reply. Type RDPCON /LAN at the DOS prompt.','Armed for one reply. Run RDPCON /APPLY to change a resident address or /LAN for a foreground test.');
  network=one(network,"    if(ss==='00'){\n      validateStatic(v);",`    if(ss==='16'){
      if(!pending||pending.id!==id||pending.kind!==(dhcp?'DH':'IP')||pending.body!==network+dns)return;
      if(!dhcp)validateStatic(v);
      applyPending={id,kind,network,dns};
    }else if(ss==='17'||ss==='18'){
      if(!applyPending||applyPending.id!==id||applyPending.kind!==kind||applyPending.network!==network||applyPending.dns!==dns)return;
      applyPending=null;
    }
    if(ss==='00'){
      validateStatic(v);`);
  network=one(network,'    if(pending){clearPending();idle()}\n    clearResults();',
    "    if(pending){clearPending();idle()}\n    else if(ss==='17'||ss==='18')idle();\n    clearResults();");
  network=one(network,"status(...result,ss==='00'?'ok':ss==='15'?'warn':'error');",
    "status(...result,ss==='00'||ss==='17'?'ok':ss==='15'||ss==='16'?'warn':'error');");
  viewer=one(viewer,'let active=null,waiting=false;',`let active=null,waiting=false,failedPort=null,retryingPort=null;
  function retryFailedPort(){
    if(retryingPort)return retryingPort;
    const port=failedPort;
    retryingPort=Promise.resolve().then(()=>port.close()).then(()=>{if(failedPort===port)failedPort=null;return true},()=>false).finally(()=>{retryingPort=null});
    return retryingPort;
  }`);
  viewer=one(viewer,'try{await session.port.close()}catch(e){error=error||e}',
    'try{await session.port.close();session.releaseOK=true;if(failedPort===session.port)failedPort=null}catch(e){session.releaseOK=false;failedPort=session.port;error=error||e}');
  viewer=one(viewer,'    let port;\n    const baudRate=selectedBaud();',`    if(failedPort){ready();notice('The previous serial port failed to close. Return to Text KVM to retry closing it.',true);return}
    let port;
    const baudRate=selectedBaud();`);
  const marker="  window.addEventListener('pagehide',()=>{cancelLAN('Monitoring stopped.');if(active)stop(active)});";
  viewer=one(viewer,marker,`  window.rdpMaintenanceShutdown=async()=>{
    cancelLAN('Monitoring stopped.');
    if(!active){if(waiting)return false;return failedPort?await retryFailedPort():true}
    const session=active;stop(session);
    try{await session.task;return session.releaseOK===true}catch{return false}
  };
`+marker);
  html=one(html,'<script>'+originalNetwork+'</script>','<script>'+network+'</script>');
  html=one(html,'<script>'+original+'</script>','<script>'+viewer+'</script>');
  const digests=[hash(network),hash(viewer)];
  html=one(html,"script-src 'unsafe-inline'","script-src "+digests.map(h=>"'sha256-"+h+"'").join(' '));
  return {html,digests};
}
function page(){
  const embedded=maintenancePage();let html=consolePage();
  const begin=html.indexOf('<script>')+8,end=html.indexOf('</script>',begin);assert.ok(begin>=8&&end>begin);
  const original=html.slice(begin,end);let script=original;
  script=one(script,"let vm,events=0,flags=null,typing=false,phase='idle',socket=null,verified=false;",
    "let vm,events=0,flags=null,typing=false,phase='idle',socket=null,verified=false;\nlet kvmReleaseGate=Promise.resolve(true),kvmReady=true,kvmEpoch=0,workspaceBusy=false,retryKVMPort=null;");
  // An ACK is a real Web Serial write. A busy writer must neither end the
  // session nor take a new action to dispatch behind a delayed ACK.
  script=one(script,'function sendRequest(bytes,details){',`function rejectBusySerial(kind){
  if(!live()||$('linkMode').value!=='serial'||socket?.readyState!==1||!socket.bufferedAmount)return false;
  if(kind==='click')clickResult('Serial port busy. Click or drag cancelled.');
  if(kind==='move')mouseNotice='Serial port busy. Move cancelled.';
  reject('Serial port busy. Input was not sent. Check the screen and try again.');
  return true;
}
function sendRequest(bytes,details){
  if(rejectBusySerial(details.kind))return;`);
  script=one(script,'  if(!isLock&&(word>>>8)===255)return;',`  if(!isLock&&(word>>>8)===255)return;
  if(rejectBusySerial())return;`);
  for(const marker of ['  const target={...clickArm,bit,label,at:now()};','  const target={...drag,at:now()};','  if(pending){waitingMove=target;paintMouse()}'])
    script=one(script,marker,'  if(rejectBusySerial())return;\n'+marker);
  script=one(script,'The serial link stopped responding. Request fresh access.',
    'No serial reply for 12 seconds. Check the cable and speed. On SYS 1.90F, run ECHO SSTA>RDPINFO. State 1 means COM listening. For state 0, run ECHO SCOM>RDPINFO. Request access again only when listening.');
  script=one(script,'function connect181(e){\n',`function connect181(e){
  if(!kvmReady){e.preventDefault();info('Serial port closing',retryKVMPort?'Click Retry port release before reconnecting.':'Wait for the previous serial port to close. If it stays busy, close this tab and reopen the console.','amber');return}
  if(workspaceBusy||maintenanceFrame.hidden===false){e.preventDefault();return}
`);
  script=one(script,"  if(old)try{old.close(1000,'Console closed')}catch{}",`  if(old)try{
    old.close(1000,'Console closed');
    if(typeof old.whenReleased==='function')trackKVMRelease(old.whenReleased(),old.retryRelease);
    else if($('linkMode').value==='serial')trackKVMRelease(false);
  }catch{trackKVMRelease(false)}`);
  const marker="$('form').addEventListener('submit',connect181);";
  script=one(script,marker,marker+`
const embeddedMaintenance='${Buffer.from(embedded.html,'utf8').toString('base64')}';
const maintenanceFrame=$('maintenanceFrame');
function trackKVMRelease(p,retry,retrying=false){
  const epoch=++kvmEpoch;kvmReady=false;retryKVMPort=null;
  const button=$('retryKVMClose');button.hidden=true;
  let delayed=false;
  const slow=setTimeout(()=>{
    if(epoch!==kvmEpoch||kvmReady)return;
    delayed=true;workspaceHint('Still closing the serial port. If it stays busy, close this tab and reopen the console.');
  },2000);
  kvmReleaseGate=Promise.resolve(p).then(x=>x===true,()=>false).then(ok=>{
    clearTimeout(slow);
    if(epoch===kvmEpoch){
      kvmReady=ok;
      if(!ok&&typeof retry==='function'){
        retryKVMPort=retry;button.hidden=false;
        workspaceHint('The serial port could not be released. Retry closing it or close this tab.');
      }else if(ok&&(retrying||delayed)){
        workspaceHint('Serial port released. Request access again to start a new session.');
        if(phase==='idle')info('Disconnected','Serial port released. A new session requires fresh approval.');
      }
    }
    return ok;
  });
}
$('retryKVMClose').addEventListener('click',()=>{
  if(workspaceBusy||!retryKVMPort||kvmReady)return;
  const retry=retryKVMPort;
  workspaceHint('Retrying serial port release...');
  trackKVMRelease(Promise.resolve().then(retry),retry,true);
});
async function transitionResult(p){
  let timer;try{return await Promise.race([Promise.resolve(p).then(x=>x===true,()=>false),new Promise(r=>{timer=setTimeout(()=>r(false),2000)})])}finally{clearTimeout(timer)}
}
function workspaceHint(message){put('workspaceNote',message)}
function workspaceButtons(disabled){$('showKVM').disabled=$('showMaintenance').disabled=disabled}
async function showMaintenance(){
  if(workspaceBusy||!maintenanceFrame.hidden)return;
  workspaceBusy=true;workspaceButtons(true);workspaceHint('Closing the KVM session and serial port...');
  closeSession();
  if(!await transitionResult(kvmReleaseGate)){
    workspaceHint('The KVM serial port is still closing or could not be released. Close the port before switching; retry here.');
  }else{
    const bytes=Uint8Array.from(atob(embeddedMaintenance),c=>c.charCodeAt(0));
    maintenanceFrame.srcdoc=new TextDecoder().decode(bytes);
    $('kvmPage').hidden=true;maintenanceFrame.hidden=false;$('maintenanceGuide').hidden=false;
    $('showMaintenance').setAttribute('aria-pressed','true');$('showKVM').setAttribute('aria-pressed','false');
    workspaceHint('For a resident network profile use RDPCON /APPLY. Release COM first for other serial tools.');
  }
  workspaceBusy=false;workspaceButtons(false);
}
async function showKVM(){
  if(workspaceBusy||maintenanceFrame.hidden)return;
  workspaceBusy=true;workspaceButtons(true);workspaceHint('Closing maintenance connections...');
  let shutdown,pending;try{shutdown=maintenanceFrame.contentWindow?.rdpMaintenanceShutdown;if(typeof shutdown==='function')pending=shutdown()}catch{}
  if(!pending||!await transitionResult(pending)){
    workspaceHint('Maintenance is still opening or its serial port could not be released. Close the port and retry.');
  }else{
    maintenanceFrame.srcdoc='';maintenanceFrame.hidden=true;$('maintenanceGuide').hidden=true;$('kvmPage').hidden=false;
    $('showKVM').setAttribute('aria-pressed','true');$('showMaintenance').setAttribute('aria-pressed','false');
    workspaceHint('Check ECHO TSTA>RDPINFO on DOS. Use ECHO SCOM>RDPINFO if the dedicated serial listener is off.');
  }
  workspaceBusy=false;workspaceButtons(false);
}
$('showKVM').addEventListener('click',showKVM);$('showMaintenance').addEventListener('click',showMaintenance);
`);
  script=transports.rewriteScript(script);
  html=transports.rewriteMarkup(html.slice(0,begin)+script+html.slice(end));
  html=one(html,"'sha256-"+hash(original)+"'",[hash(script),...embedded.digests].map(h=>"'sha256-"+h+"'").join(' '));
  html=one(html,'connect-src ws:;','connect-src ws:; frame-src \'self\';');
  html=one(html,'<body><main>','<body><nav class="workspaceNav" aria-label="Workspace"><button type="button" id="showKVM" aria-pressed="true">Text KVM</button><button type="button" id="showMaintenance" aria-pressed="false">Network &amp; maintenance</button><span id="workspaceNote" role="status">One serial port at a time. Disconnect before changing workspaces.</span></nav><main id="kvmPage">');
  html=one(html,'</main>\n<script>',`</main>
<section id="maintenanceGuide" class="maintenanceGuide" hidden>
  <p><strong>Resident network settings</strong> &middot; Disconnect the viewer. Open the dedicated serial port here and arm a static IPv4 or DHCP profile. Run <code>RDPCON /APPLY</code> with RDPCON 1.40 and a Full 1.90F driver bound to Ethernet. The utility borrows an idle serial listener and attempts to restore it when finished.</p>
  <p>Check the DOS prompt. Press and release F10 on a supported AT BIOS to approve, or Esc to cancel. Changes last until reboot. To switch from static to DHCP, boot with an explicit network profile such as /AUTO. Check <code>ECHO IP&gt;RDPINFO</code> for a lease. Tested in simulation, not yet tested on a physical DOS PC.</p>
  <p>For other serial tools use <code>ECHO SOFF&gt;RDPINFO</code> first. <code>RDPCON /LAN</code> is a foreground test when the resident driver does not own Ethernet. Close maintenance before using KVM again. Check <code>ECHO TSTA&gt;RDPINFO</code> and use <code>ECHO SCOM&gt;RDPINFO</code> if needed.</p>
</section>
<iframe id="maintenanceFrame" title="Network and maintenance" sandbox="allow-scripts allow-same-origin allow-downloads" allow="serial" hidden></iframe>
<script>`);
  html=one(html,'</style>',`.workspaceNav{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px clamp(14px,3vw,40px);border-bottom:1px solid var(--line)}.workspaceNav button[aria-pressed=true]{background:var(--mint);color:#0a2b22}.workspaceNav span{color:var(--muted);font-size:13px}.maintenanceGuide{margin:12px auto;padding:14px;max-width:1200px}.maintenanceGuide p+p{margin-top:8px}#maintenanceFrame{display:block;border:0;width:100%;min-height:calc(100vh - 72px)}\n</style>`);
  html=one(html,'<span id="workspaceNote"','<button type="button" id="retryKVMClose" hidden>Retry port release</button><span id="workspaceNote"');
  return one(html,'Full 1.81 ','Full 1.90F ');
}
module.exports={page,target,maintenancePage};
if(require.main===module){const html=page();if(process.argv[2]==='--check')assert.equal(fs.readFileSync(target,'utf8'),html);else if(process.argv.length===2)fs.writeFileSync(target,html);else throw Error('Usage: node build-console190.js [--check]');console.log(path.basename(target),Buffer.byteLength(html),'bytes')}
