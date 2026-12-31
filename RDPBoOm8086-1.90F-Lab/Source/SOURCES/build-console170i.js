'use strict';
// Separate browser-only display option. No SYS, key or network change.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const mousePause=require('./console-mousepause-lab');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8').replace(/\r\n/g,'\n');
const target=path.join(__dirname,'..','RDPBoOm8086-Console170I.html');
function one(source,old,replacement){
  assert.ok(source.includes(old),'Missing console marker');
  assert.equal(source.indexOf(old),source.lastIndexOf(old),'Ambiguous console marker');
  return source.replace(old,()=>replacement);
}
function page(){
  const {decoder,record}=require('./net-runs'),{cpuSource,build}=require('./build-keys');
  const {layout,bytes}=build();
  assert.equal(layout.limit-layout.from,bytes.length);
  const keyboard=read('keys-ui.js'),core=read('view-client.js');
  const positions=keyboard.slice(keyboard.indexOf('const keys=new Map()'),keyboard.indexOf('let result=vm.step(4)'))
    .replace("b.addEventListener('click',()=>tap(scan));",'wireKey(b,scan);');
  const receive=core.slice(0,core.indexOf('function viewer('));
  assert.ok(positions.includes('bank([')&&positions.includes('wireKey(b,scan)'));
  assert.ok(receive.includes('function localIP('));
  const sample=Buffer.concat(record()[0].packets.filter(p=>p.kind!=='retry').map(p=>{
    const b=Buffer.from(p.bytes,'base64');return b.subarray(b[1]===126?4:2);
  })).toString('base64');
  let console=mousePause.rewriteScript(read('console170h.js'));
  const init="const reader=viewReader(),screen=$('screen'),type=$('type'),held=new Set(),toggled=new Set();";
  console=one(console,init,init+'\n'+read('color-ui-170i.js'));
  console=one(console,'renderDOS(screen,frame);','renderColorFrame(frame);');
  console=one(console,'renderDOS(screen,{...f,bytes});readyHint();','renderColorFrame({...f,bytes});readyHint();');
  assert.equal(console.split('reader.reset();').length-1,2,'Unexpected reset locations');
  console=console.replaceAll('reader.reset();','clearColorFrame();reader.reset();');
  const program=[
    "(()=>{'use strict';",cpuSource(),
    'const layout='+JSON.stringify(layout)+';',
    'const image=Uint8Array.from(atob("'+bytes.toString('base64')+'"),ch=>ch.charCodeAt(0));',
    'const sample="'+sample+'";',
    read('keys-vm.js'),decoder.split('function netReceiver(')[0],read('text-render170i.js'),receive,
    "const $=id=>document.getElementById(id);",positions,console, '})();'
  ].join('\n').replace(/\r\n/g,'\n');
  assert.ok(!/<\/script/i.test(program));
  const digest=createHash('sha256').update(program).digest('base64');
  let html=mousePause.rewriteMarkup(read('console170.html'));
  const control='<div class="colorControl"><label for="backgroundMode">Background mode</label> <select id="backgroundMode"><option value="bright">Bright backgrounds</option><option value="blink">Blink attribute (steady preview)</option></select><span> Colors only; characters hidden by the driver stay hidden.</span></div>';
  html=one(html,'<div id="note" role="status"></div>',control+'\n  <div id="note" role="status"></div>');
  html=one(html,'</style>','.colorControl{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:8px 13px;border-top:1px solid var(--line);font-size:13px;color:var(--muted)}.colorControl label{display:inline;font-size:13px}.colorControl select{background:#0b151c;color:var(--ink);border:1px solid #395362;border-radius:6px;padding:5px;font:inherit}.colorControl select:focus-visible{outline:3px solid var(--amber);outline-offset:2px}\n</style>');
  return html.replace('Full 1.70 ', 'Full 1.70I ').replace('%%SHA256%%',digest).replace('/*BUNDLE*/',()=>program);
}
module.exports={page,target};
if(require.main===module){
  const html=page();
  if(process.argv[2]==='--check')assert.ok(fs.readFileSync(target,'utf8')===html,'Rebuild the Full 1.70I console');
  else if(process.argv.length===2)fs.writeFileSync(target,html);
  else throw Error('Usage: node build-console170i.js [--check]');
  console.log(path.basename(target),Buffer.byteLength(html),'bytes');
}
