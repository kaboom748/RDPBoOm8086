'use strict';
// Actual assembled INIT and manual DOS-device path, synthetic BIOS/PIC/UART.
// No real device, host network, private key or physical DOS system.
const assert=require('node:assert/strict'),fs=require('node:fs');
const path=require('node:path'),Module=require('node:module');
const file=path.join(__dirname,'test-boot181.js');
let text=fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
function replaceOnce(a,b){assert.equal(text.split(a).length,2,'Changed test fixture: '+a);text=text.replace(a,b)}
replaceOnce('function boot(options,com1=0x3f8,com2=0x2f8){',
 'function boot(options,com1=0x3f8,com2=0x2f8,state={}){');
replaceOnce(' const hooks={0x1c:',
 ' for(const [p,v] of Object.entries(state))regs.set(Number(p),v);\n const hooks={0x1c:');
const cutoff=text.indexOf('\nconst val=(b,k)=>');assert.ok(cutoff>0);
text=text.slice(0,cutoff)+'\nmodule.exports={boot,pos};\n';
const m=new Module(path.join(__dirname,'auto190-boot-fixture.js'),module);
m.filename=path.join(__dirname,'auto190-boot-fixture.js');m.paths=module.paths;m._compile(text,m.filename);
const {boot,pos}=m.exports,dummy='AB'.repeat(16),get=(b,k)=>b.mem[pos(k)];
for(const port of [1,2]){
 const b=boot(`/SCOM /COM${port} /SAUTO /KEY=${dummy}`);
 assert.ok(b.limit>0);assert.equal(get(b,'skArmed'),1);assert.equal(get(b,'uActive'),1);
 assert.equal(get(b,'uReason'),0);assert.match(b.screen,/Serial KVM pending DOS idle/);
 assert.ok(b.vectors.includes(8));b.mem.fill(0xcc,b.limit);
 b.echo('SOFF');assert.equal(get(b,'skArmed'),0);assert.equal(get(b,'uActive'),0);
 assert.ok(b.mem.subarray(b.limit).every(x=>x===0xcc),'Access outside resident image');
}
for(const [options,state,reason] of [
 ['/SCOM /COM1 /SAUTO /KEY='+dummy,{0x21:0xef},2],
 ['/SCOM /COM2 /SAUTO /KEY='+dummy,{0x21:0xf7},2],
 ['/SCOM /COM1 /SAUTO /KEY='+dummy,{0x3f9:1},3],
 ['/SCOM /COM1 /SAUTO /KEY='+dummy,{0x3fb:0x80},3],
 ['/SCOM /COM1 /SAUTO /KEY='+dummy,{0x3fd:0x61},3],
 ['/SCOM /COM1 /SAUTO /KEY='+dummy,{0x3fc:0x10},3],
]){
 const b=boot(options,0x3f8,0x2f8,state);
 assert.ok(b.limit>0,'Conflict should leave SYS loaded');assert.equal(get(b,'skArmed'),0);
 assert.equal(get(b,'uActive'),0);assert.equal(get(b,'uReason'),reason);
 b.echo('TSTA');assert.match(b.screen,/COM off/);
 if(reason===2)assert.match(b.screen,/IRQ in use/);
 assert.equal(b.io.filter(x=>x[0]==='out').length,0,'Conflict altered simulated hardware');
}
{
 const b=boot('/SCOM /COM1 /KEY='+dummy,0x3f8,0x2f8,{0x21:0xef});
 b.echo('SCOM');assert.equal(get(b,'skArmed'),0);assert.equal(get(b,'uReason'),2);
 assert.match(b.screen,/IRQ in use/);assert.equal(b.io.filter(x=>x[0]==='out').length,0);
}
for(const options of ['/SAUTO','/SAUTO /KEY='+dummy,'/SCOM /SAUTO',
 '/SCOM /SAUTO /BIOS /KEY='+dummy,'/SCOM /SAUTO /COM3 /KEY='+dummy,
 '/IP=192.0.2.10 /SAUTO /KEY='+dummy]){
 const b=boot(options);assert.equal(b.limit,0,'Invalid options installed: '+options);
 assert.equal(b.io.length,0,'Invalid options touched UART '+options);
}
{
 const b=boot('/IP=192.0.2.10 /WEB /SAUTO /KEY='+dummy);
 assert.ok(b.limit>0);assert.equal(get(b,'lanWeb'),1);assert.equal(get(b,'skArmed'),1);
 assert.match(b.screen,/Serial KVM pending DOS idle/);
}
{
 const b=boot('/IP=192.0.2.10 /WEB /SAUTO /KEY='+dummy,0x3f8,0x2f8,{0x21:0xef});
 assert.ok(b.limit>0);assert.equal(get(b,'lanWeb'),1);assert.equal(get(b,'lanOwner'),1);
 assert.equal(get(b,'skArmed'),0);b.echo('TSTA');assert.match(b.screen,/IRQ in use/);
 assert.equal(b.io.filter(x=>x[0]==='out').length,0,'Conflict altered simulated hardware');
}
console.log('1.90 INIT /SAUTO: explicit standalone/dual, IRQ/UART refusals, manual diagnostic, no active mouse probe and invalid options passed.');
