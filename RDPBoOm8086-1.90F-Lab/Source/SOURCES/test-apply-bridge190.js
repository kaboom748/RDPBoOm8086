'use strict';
// Run the actual 1.38 EXE and 1.90D SYS in separate 8086 guests. Bridge only
// the 28-byte device request in memory; keyboard, BIOS and UART are simulated.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
function load(file,marker,exports){const filename=path.join(__dirname,file);let src=fs.readFileSync(filename,'utf8');const cut=src.indexOf(marker);assert.ok(cut>0);src=src.slice(0,cut)+'\nmodule.exports='+exports+';\n';const m=new Module(filename,module);m.filename=filename;m.paths=module.paths;m._compile(src,filename);return m.exports}
const sys=load('test-apply190.js','{\n const b=make(),old15','{make,issue,pos}');
const exe=load('test-apply-exe190.js','const good=run();','{run}');
for(const scenario of ['allow','esc','software','timeout','packetVector']){
 const b=sys.make(),before=Buffer.from(b.mem.subarray(sys.pos('lanIP'),sys.pos('lanIP')+4));
 const r=exe.run({sys:payload=>sys.issue(b,payload,scenario)});
 assert.equal(r.applies,1,scenario);
 if(scenario==='allow'){
  assert.equal(r.code,0);assert.deepEqual(b.mem.subarray(sys.pos('lanIP'),sys.pos('lanIP')+4),Buffer.from([192,0,2,77]));
  assert.ok(r.sent.some(s=>/^@RN03\|[0-9A-F]{4}\|17\|/.test(s)));
 }else{
  assert.equal(r.code,1,scenario);assert.match(r.output,/No change/);assert.deepEqual(b.mem.subarray(sys.pos('lanIP'),sys.pos('lanIP')+4),before,scenario);
  assert.ok(r.sent.some(s=>/^@RN03\|[0-9A-F]{4}\|18\|/.test(s)));
 }
}
console.log('RDPCON 1.38 + SYS 1.90D: simulated serial profile and physical approval/denial linked end-to-end.');
