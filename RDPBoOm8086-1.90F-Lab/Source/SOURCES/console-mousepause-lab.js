'use strict';
// Isolated HTML-only experiment. Does not modify the SYS or the main page.
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const {page}=require('./build-console170h');
const hash=s=>crypto.createHash('sha256').update(s).digest('base64');
function once(s,from,to){
  assert.equal(s.split(from).length,2,'Missing or ambiguous marker: '+from);
  return s.replace(from,to);
}
function rewriteMarkup(html){
  html=once(html,'  <p class="security">',[
    '  <button type="button" id="mousePollToggle" aria-pressed="false" aria-describedby="mousePollHelp">Pause mouse polling</button>',
    '  <p id="mousePollHelp">Pausing stops new automatic mouse checks. An existing request still needs its reply. Pointer controls need a fresh report.</p>',
    '  <p class="security">'
  ].join('\n'));
  return once(html,'</style>','#mousePollToggle{width:100%;margin-top:9px}#mousePollHelp{display:block;margin:6px 0;font-size:12px}main:has(#screen:not([hidden])) aside #mousePollHelp{display:block}\n</style>');
}
function rewriteScript(s){
  s=once(s,"let mouse=null,aiming=false,waitingMove=null,mouseNotice='';",
    "let mouse=null,aiming=false,waitingMove=null,mouseNotice='';\nlet automaticMouse=true,mouseFresh=false,mouseEpoch=0;");
  s=once(s,"  return interactive()&&!!mouse?.type&&!!span&&!mouse.buttons&&",
    "  return (phase==='demo'||automaticMouse&&mouseFresh)&&interactive()&&!!mouse?.type&&!!span&&!mouse.buttons&&");
  s=once(s,"  const span=range(),driver=mouse?.type,inside=!!(driver&&span&&mouse.x<span.width&&mouse.y<span.height);",
    "  const span=range(),fresh=phase==='demo'||automaticMouse&&mouseFresh,driver=fresh?mouse?.type:undefined,inside=!!(driver&&span&&mouse.x<span.width&&mouse.y<span.height);\n"+
    "  $('mousePollToggle').disabled=!!(clickBusy()||waitingMove||pending?.kind==='click'||pending?.kind==='move');");
  s=once(s,"  put('driver',!mouse?'Checking mouse':driver?mouseTypes[driver]+' mouse':'Mouse unavailable');",
    "  put('driver',phase!=='demo'&&!automaticMouse?'Mouse polling paused':!fresh?'Waiting for mouse report':!mouse?'Checking mouse':driver?mouseTypes[driver]+' mouse':'Mouse unavailable');");
  s=once(s,"    const down=!!(mouse?.buttons&bit);",
    "    const down=!!(fresh&&(mouse?.buttons&bit));");
  s=once(s,"  const blocked=!mouse?'Waiting for a DOS mouse report.':!driver?'Keyboard access remains available.':",
    "  const blocked=phase!=='demo'&&!automaticMouse?'Mouse polling paused. Pointer controls are unavailable.':phase!=='demo'&&!fresh?'Waiting for a fresh DOS mouse report.':!mouse?'Waiting for a DOS mouse report.':!driver?'Keyboard access remains available.':");
  s=once(s,"  mouse=null;aiming=false;waitingMove=null;mouseNotice='';",
    "  mouse=null;aiming=false;waitingMove=null;mouseNotice='';mouseFresh=false;mouseEpoch++;");
  s=once(s,"  pending={...details,at:now(),discard:false};",
    "  pending={...details,at:now(),discard:false,mouseEpoch};");
  s=once(s,"  if(!live()||document.hidden||pending||queue.length||socket.bufferedAmount)return;",
    "  if(!automaticMouse||!live()||document.hidden||pending||queue.length||socket.bufferedAmount)return;");
  s=once(s,"  const kind=pending.kind,receipt=clickReceipt,submitted=waitingMove,chosen=waitingClick;",
    "  const kind=pending.kind,reportEpoch=pending.mouseEpoch,receipt=clickReceipt,submitted=waitingMove,chosen=waitingClick;");
  s=once(s,"  mouse={type,buttons,x,y};",
    "  mouse={type,buttons,x,y};mouseFresh=automaticMouse&&reportEpoch===mouseEpoch;");
  s=once(s,"$('form').addEventListener('submit',connect);",
    "$('mousePollToggle').addEventListener('click',()=>{\n"+
    "  if(clickBusy()||waitingMove||pending?.kind==='click'||pending?.kind==='move')return;\n"+
    "  automaticMouse=!automaticMouse;mouseFresh=false;mouseEpoch++;\n"+
    "  clearArm();aiming=false;mouseNotice='';\n"+
    "  $('mousePollToggle').setAttribute('aria-pressed',String(!automaticMouse));\n"+
    "  put('mousePollToggle',automaticMouse?'Pause mouse polling':'Resume mouse polling');\n"+
    "  paint();\n"+
    "});\n$('form').addEventListener('submit',connect);");
  assert.ok(!/<\/script/i.test(s));
  return s;
}
function applyToPage(html){
  html=rewriteMarkup(html);
  const start=html.indexOf('<script>')+8,end=html.indexOf('</script>',start);
  assert.ok(start>=8&&end>start);
  const original=html.slice(start,end),s=rewriteScript(original);
  html=html.slice(0,start)+s+html.slice(end);
  html=once(html,"'sha256-"+hash(original)+"'","'sha256-"+hash(s)+"'");
  return html;
}
function build(){return applyToPage(page())}
module.exports={build,applyToPage,rewriteMarkup,rewriteScript};
