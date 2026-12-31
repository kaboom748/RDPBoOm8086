'use strict';
// Reuse the local 8086 translator and RT decoder. No BIOS key table or
// keyboard state machine needs to be added to conventional DOS memory.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8').replace(/\r\n/g,'\n');
const target=path.join(__dirname,'..','RDPBoOm8086-Console170H.html');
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
  const program=[
    "(()=>{'use strict';",cpuSource(),
    'const layout='+JSON.stringify(layout)+';',
    'const image=Uint8Array.from(atob("'+bytes.toString('base64')+'"),ch=>ch.charCodeAt(0));',
    'const sample="'+sample+'";',
    read('keys-vm.js'),decoder.split('function netReceiver(')[0],read('text-render.js'),receive,
    "const $=id=>document.getElementById(id);",positions,read('console170h.js'), '})();'
  ].join('\n').replace(/\r\n/g,'\n');
  assert.ok(!/<\/script/i.test(program));
  const digest=createHash('sha256').update(program).digest('base64');
  return read('console170.html').replace('Full 1.70 ', 'Full 1.70H ').replace('%%SHA256%%',digest).replace('/*BUNDLE*/',()=>program);
}
module.exports={page,target};
if(require.main===module){
  const html=page();
  if(process.argv[2]==='--check')assert.ok(fs.readFileSync(target,'utf8')===html,'Rebuild the Full 1.70H console');
  else if(process.argv.length===2)fs.writeFileSync(target,html);
  else throw Error('Usage: node build-console170h.js [--check]');
  console.log(path.basename(target),Buffer.byteLength(html),'bytes');
}
