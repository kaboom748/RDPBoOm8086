'use strict';
// RDPCON 1.40. Reuse the entire 1.39 real-mode suite with the new image,
// keeping the independent, pre-overlay 1.38 fixture as the byte oracle.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const {CPU}=require('../lab/cpu');
function load(file,adapt){
 const name=path.join(__dirname,file),mod=new Module(name,module);
 mod.filename=name;mod.paths=module.paths;
 mod._compile(adapt(fs.readFileSync(name,'ascii')),name);return mod.exports;
}
const {app,guest,at,envelope,check}=load('test-rdpcon139.js',s=>{
 function change(from,to){assert.ok(s.includes(from),from);s=s.replaceAll(from,to)}
 change('build-rdpcon139','build-rdpcon140');
 change('out.readUInt16LE(40),139','out.readUInt16LE(40),140');
 change('envelope(app.out,1,139)','envelope(app.out,1,140)');
 change('future.writeUInt16LE(140,40)','future.writeUInt16LE(141,40)');
 change('envelope(future,1,141)','envelope(future,1,142)');
 change('envelope(future,1,140)','envelope(future,1,141)');
 change('sys(32768),2,195','sys(32768),2,196');
 change('1.39','1.40');
 return s+'\nmodule.exports={app,guest,at,envelope,check};\n';
});
const prior=require('./build-rdpcon139').build();
assert.equal(crypto.createHash('sha256').update(prior.out).digest('hex'),
 '4e21149484adb7629b9b654af097c2d582528091fb1c8e34c445d84fabc97554');
assert.ok(prior.out.length-app.out.length>=1600);
assert.ok(prior.out.readUInt16LE(16)-app.out.readUInt16LE(16)>=1600);
check(prior,envelope(app.out,1,140),true,{blocks:true});
check(app,envelope(prior.out,1,139),false,{blocks:true});

// BIOS label padding must not alter the rendered columns or the caller's
// string pointer. Check every entry with a run of 3 or more spaces.
const local=()=>{
 const g=guest('');g.cpu.ds=g.cpu.es=g.cpu.cs;g.call('initWork139');return g
};
let labels=0;
for(const [name,offset] of prior.symbols){
 if(!/^(ui|hw)/.test(name)||!app.symbols.has(name))continue;
 const zero=prior.image.indexOf(0,offset);
 if(zero<offset||zero-offset>76)continue;
 const expected=prior.image.toString('latin1',offset,zero).replace('1.39 LAB','1.40 LAB');
 if(!/^[ -~]* {3,}[ -~]*$/.test(expected))continue;
 for(const cmd of [5,7]){
  const {cpu,m,call}=local();let actual='';
  cpu.bios.interrupt=(n,c)=>{
   if(cmd===7){assert.equal(n,0x21);assert.equal(c.ah,2);actual+=String.fromCharCode(c.dl)}
   else {assert.equal(n,0x10);assert.equal(c.ah,14);actual+=String.fromCharCode(c.al)}
  };
  m[at('cmd')]=cmd;cpu.si=at(name);cpu.cx=0x1203;
  call('sayBIOS');assert.equal(actual,expected,name);assert.equal(cpu.cx,0x1203);
  assert.equal(cpu.si,m.indexOf(0,at(name))+1);
 }
 labels++;
}
assert.ok(labels>=30);
{
 const {cpu,m,call}=local();let report='';
 cpu.bios.interrupt=(n,c)=>{
  if(n===0x12){c.ax=640;return}
  if(n===0x10){
   if(c.ax===0x1a00){c.al=0x1a;c.bl=8;return}
   if(c.ah===15){c.bh=0;return}
   assert.equal(c.ah,14);report+=String.fromCharCode(c.al);return
  }
  assert.equal(n,0x21);assert.equal(c.ah,2);report+=String.fromCharCode(c.dl);
 };
 m[at('cmd')]=7;
 call('reportCPU140');call('reportBase140');
 assert.match(report,/CPU family +80/);assert.match(report,/Base RAM \(KB\) +640/);
 assert.match(report,/Display adapter +VGA/);
 m[at('cmd')]=3;m[at('rc')]=0;
 m.set([192,0,2,68,255,255,255,0,192,0,2,1,192,0,2,4,192,0,2,5,192,0,2,6],at('savedIP'));
 m.write('00',at('answerRC'),'ascii');
 call('showDOS');
 for(const ip of ['192.0.2.68','255.255.255.0','192.0.2.1','192.0.2.4','192.0.2.5','192.0.2.6'])assert.ok(report.includes(ip),report);
}
// Fourteen bytes of header, six separators, all fields and the CR/LF
// must be deterministic even when the old parser bytes are arbitrary.
const {serialPeer}=require('./test-rdpcon138');
function receipts(binary,poison){
 const a=name=>binary.symbols.get(name),cpu=new CPU({}),seg=0x2400;
 const m=cpu.mem.subarray(seg<<4,(seg<<4)+65536);
 cpu.es=cpu.cs=cpu.ss=cpu.ds=seg;cpu.sp=binary.out.readUInt16LE(16);
 binary.image.copy(m);
 function call(name){
  cpu.ip=a(name);cpu.push(0xffff);
  while(cpu.ip!==0xffff){assert.ok(cpu.steps<2000000);cpu.step()}
 }
 const uart=serialPeer(cpu,{port:1},()=>null);
 m.writeUInt16LE(1,a('uart'));m[a('serialMode')]=25;
 call('choosePort');call('initWork139');
 if(binary===app)m.fill(poison,a('parseTail'),a('parseTail')+256);
 m.writeUInt16LE(0xfffe,a('txn'));
 for(const mode of [68,83]){
  call('beginProfile139');m[a('modeIP')]=mode;
  for(let i=0;i<32;i++)m[a('savedIP')+i]=(i*47+13)&255;
  for(let i=0;i<12;i++)m[a('myMAC')+i]=(i*31+17)&255;
  for(const rc of [0,1,2,13,16,22,23,24]){m[a('rc')]=rc;call('answer')}
 }
 const result=uart.finish();assert.equal(result.frames.length,16);
 assert.ok(result.frames.every(f=>f.length===116));return result.frames;
}
const expected=receipts(prior);
for(const fill of [0,0xa5,0xff])assert.deepEqual(receipts(app,fill),expected);
// No physical network. Simulate only bind, local address and release.
// On bad lengths/addresses or a failed read, release the handle once.
// Preserve the orphan callback on release failure.
for(const type of ['arpType','ipType'])for(const result of ['ok','bind','length','zero','multicast','read','release']){
 const {cpu,m,call}=local();let bound=false,reads=0,releases=0;
 cpu.bios.interrupt=(n,c)=>{
  assert.equal(n,0x60);c.flag(1,false);
  if(c.ax===0x0201){
   assert.equal(c.si,at(type));assert.equal(c.cx,2);assert.equal(c.di,at('rxPacket'));
   if(result==='bind'){c.flag(1,true);return}
   bound=true;c.ax=0x3467;return
  }
  assert.ok(bound);assert.equal(c.bx,0x3467);
  if(c.ax===0x0600){
   reads++;assert.equal(c.di,at('myMAC'));assert.equal(c.cx,6);
   if(result==='read'){c.flag(1,true);return}
   if(result==='length')c.cx=5;
   if(result!=='zero'&&result!=='release')m.set([result==='multicast'?1:2,4,8,16,32,64],c.di);
   return
  }
  assert.equal(c.ax,0x0300);releases++;
  if(result==='release')c.flag(1,true);else bound=false;
 };
 call('selectPacket');cpu.si=at(type);call('bindMAC140');
 assert.equal(cpu.flags&1,result==='ok'?0:1,result);
 assert.equal(reads,result==='bind'?0:1);
 assert.equal(releases,['ok','bind'].includes(result)?0:1);
 assert.equal(m[at('orphan')],Number(result==='release'));
 assert.equal(bound,result==='ok'||result==='release');
}
// Exact timing record lengths and both signature words remain required.
for(const length of [24,42])for(const defect of ['ok','short','prefix','revision','reserved','error']){
 const {cpu,m,call}=local();
 cpu.bios.interrupt=(n,c)=>{
  assert.equal(n,0x21);assert.equal(c.ax,0x4402);assert.equal(c.cx,length);
  m.write('RB25',c.dx);m.writeUInt16LE(1,c.dx+4);
  if(defect==='prefix')m[c.dx]^=1;
  if(defect==='revision')m[c.dx+3]^=1;
  if(defect==='reserved')m[c.dx+6]=1;
  c.ax=length-(defect==='short'?1:0);c.cx=0xf001;c.flag(1,defect==='error');
 };
 cpu.cx=length;call('readTiming140');
 assert.equal(cpu.flags&1,Number(defect!=='ok'));if(defect==='ok')assert.equal(cpu.ax,1);
}
console.log('RDPCON 1.40. Prior image exact, 1.39 upgrade, '+labels+' padded labels, profile replies, packet handle release and timing record checks passed.');
