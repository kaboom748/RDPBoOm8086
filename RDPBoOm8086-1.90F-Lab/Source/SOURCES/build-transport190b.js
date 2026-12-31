'use strict';
// Integrate the transport picker only in the combined page. The older
// standalone pages and the embedded maintenance protocol stay independent.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
function replace(s,a,b,n=1){
  assert.equal(s.split(a).length-1,n,'Unexpected transport marker '+a);
  return s.replaceAll(a,()=>b);
}
function rewriteScript(source){
  const add=(a,b,n)=>{source=replace(source,a,b,n)};
  const panel=fs.readFileSync(path.join(__dirname,'transport-ui190b.js'),'utf8').replace(/\r\n/g,'\n');
  const start=source.indexOf('function updateLinkMode(){'),end=source.indexOf('function connect181(e){',start);
  assert.ok(start>0&&end>start);
  source=source.slice(0,start)+panel+'\n'+source.slice(end);
  // All existing serial checks (writer contention, gating, timeouts and
  // dispatch) must follow the active route rather than the menu value.
  add("$('linkMode').value!=='serial'",'!serialLink()',2);
  add("$('linkMode').value==='serial'",'serialLink()',3);
  add('function start(demo){','function start(demo){\n  startLink(demo);');
  add("put('state',label);","if(routes.active)linkState(routes.active,label==='Local approval'?'Await F10':label,style);\n  put('state',label);");
  add("  const epoch=++kvmEpoch;kvmReady=false;retryKVMPort=null;",
      "  const epoch=++kvmEpoch;kvmReady=false;retryKVMPort=null;paintLinks();");
  add('    return ok;\n  });\n}', '    paintLinks();return ok;\n  });\n}');
  // Local disconnect, key rejection, permission denial, corrupt frames,
  // remote CLOSE and DOS DECLINED never trigger a fallback request.
  for(const failure of ['Transport unavailable','Send failed','Unavailable','Connection lost']){
    add("closeSession('"+failure+"'", "lostLink('"+failure+"'");
  }
  add("closeSession('Connection timed out'", "lostLink('Connection timed out'",2);
  add("peer.onclose=()=>{if(peer===socket)closeSession('Disconnected','The DOS PC ended the connection.",
      "peer.onclose=e=>{if(peer===socket&&e?.wasClean===false){lostLink('Connection lost','The network link closed unexpectedly.');return}if(peer===socket)closeSession('Disconnected','The DOS PC ended the connection.");
  add("peer.onerror=()=>{if(peer===socket)closeSession('Serial unavailable'",
      "peer.oncancel=()=>{if(peer===socket)closeSession('Cancelled','No serial port was selected. Request access when ready.')};\n  peer.onerror=()=>{if(peer===socket)lostLink('Serial unavailable'");
  add("catch{info('Serial unavailable','Use Web Serial", "catch{lostLink('Serial unavailable','Use Web Serial");
  add("if(!/^[A-F0-9]{32}$/.test(token)){info('Check details'",
      "if(!/^[A-F0-9]{32}$/.test(token)){$('secret').value='';info('Check details'");
  add("Confirm the request on the DOS PC. Wait for Allow once and press F10.",
      "Confirm '+(serialLink()?'COM TEXT':'LAN TEXT')+' on the DOS PC. Wait for Allow once and press F10.");
  return source;
}
function rewriteMarkup(html){
  html=replace(html,'<aside><h2>Local network</h2>',[
    '<aside><h2>Connection</h2>',
    '  <div class="linkStates" role="status" aria-label="Browser link status">',
    '    <span>Network <b id="lanState">Idle</b><small id="lanDestination"></small></span>',
    '    <span>Serial <b id="serialState">Idle</b><small id="serialDestination"></small></span>',
    '  </div>',
    '  <div id="switchPanel" hidden>',
    '    <p id="switchHint" role="status"></p>',
    '    <button id="switchLink" type="button" aria-describedby="switchHint" disabled>Switch link</button>',
    '  </div>'
  ].join('\n'));
  html=replace(html,'<label for="linkMode">Connection<select id="linkMode"><option value="lan">LAN</option><option value="serial">Serial</option></select></label>',[
    '<div class="linkPicker">',
    '      <label for="linkMode">Mode<select id="linkMode"><option value="auto" selected>Automatic</option><option value="lan">Network</option><option value="serial">Serial</option></select></label>',
    '      <label id="firstLabel" for="linkFirst">First choice<select id="linkFirst"><option value="lan" selected>Network</option><option value="serial">Serial</option></select></label>',
    '    </div>',
    '    <p id="autoHelp">If the first link fails, this page offers the other. Check the DOS side with <code>ECHO TSTA&gt;RDPINFO</code>.</p>'
  ].join('\n'));
  html=replace(html,'On DOS enable the listener once with ECHO SCOM&gt;RDPINFO. After SOFF or STOP, enable it again. Select the correct port and speed, then approve COM TEXT on the DOS PC.',
    'Select the dedicated port and matching speed. Check <code>ECHO SSTA&gt;RDPINFO</code> on DOS. State 1 means listening. In manual mode, use <code>ECHO SCOM&gt;RDPINFO</code> to start listening.');
  html=replace(html,'<strong>LAN TEXT</strong> requests screen sharing, typing, movement, clicks and left drags.',
    '<strong>LAN TEXT</strong> or <strong>COM TEXT</strong> requests screen sharing, typing, movement, clicks and left drags.');
  return replace(html,'</style>',[
    '.linkStates,.linkPicker{display:flex;gap:8px}.linkStates{margin:9px 0 12px}.linkStates span,.linkPicker label{min-width:0;flex:1}',
    '.linkPicker select{padding:10px 7px;min-width:0;font-size:14px}.linkStates span{font:12px var(--font);color:var(--muted);padding-left:9px;border-left:2px solid var(--line)}',
    '.linkStates b{display:block;margin:2px 0;font:600 13px var(--font)}.linkStates .green{color:var(--mint)}.linkStates small{font-size:11px;overflow-wrap:anywhere}',
    '#switchPanel{border:1px solid #735638;border-radius:8px;background:#34291f;padding:10px}#switchPanel p{color:#ffe0b6}#switchLink{width:100%;margin-top:8px}',
    '#autoHelp{grid-column:1/-1;font-size:12px}main:has(#screen:not([hidden])) .linkPicker{display:none}',
    '@media(max-width:930px){.linkPicker{grid-column:1/-1}aside form{grid-template-columns:repeat(2,minmax(0,1fr))}aside label{min-width:0}}',
    '@media(max-width:410px){aside form{grid-template-columns:minmax(0,1fr)}}',
    '</style>'
  ].join('\n'));
}
module.exports={rewriteScript,rewriteMarkup};

