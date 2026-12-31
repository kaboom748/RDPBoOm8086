'use strict';
// Dedicated 8086 driver built without Ethernet and resident management.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const {build}=require('./build-view181');
const full=build(),serial=build(true);
assert.ok(fs.readFileSync(serial.file).equals(serial.image));
assert.ok(serial.layout.serial<full.layout.serial);
const file=path.join(__dirname,'test-boot181.js');
const start=fs.readFileSync(file,'utf8');
const head=start.slice(0,start.indexOf('const val=(b,k)=>')).replace('VIEW181.ASM','COM190.ASM');
const guest=new Module(file,module);guest.filename=file;guest.paths=module.paths;
guest._compile(head+'\nmodule.exports={boot,pos,syntheticKey};',file);
const {boot,pos,syntheticKey}=guest.exports;
for(const opts of ['/WEB /IP=192.0.2.2 /TX','/TX','/SCOM /DHCP','/SCOM /WEB','/SCOM /COM3','/SCOM /IP=192.0.2.2']){
 const b=boot(opts+' /KEY='+syntheticKey);assert.equal(b.limit,0,'Invalid compact options '+opts);
 assert.equal(b.io.length,0);assert.equal(b.vectors.length,0);
}
for(const rate of [9600,19200,38400,57600,115200]){
 for(const com of [1,2]){
 const b=boot('/SCOM /SAUTO /COM'+com+' /BAUD='+rate+' /KEY='+syntheticKey);
 assert.equal(b.limit,pos('tcpStore')+1280);assert.equal(b.mem[pos('uActive')],1);
 assert.equal(b.mem[pos('lanOwner')],0);assert.equal(b.mem[pos('skOnly')],1);
 assert.equal(b.mem.readUInt16LE(pos('ovWorkspace')),pos('pfArena'));
 assert.ok(pos('uTxBuf')+128<=pos('leaseEnd')-768);
 assert.equal(b.mem.readUInt16LE(pos('lanStackTop')),pos('leaseEnd'));
 assert.equal(b.mem[pos('serialMode')],1+2*115200/rate);
 b.mem.fill(0x5b,b.limit);
 b.echo('SOFF');assert.equal(b.mem[pos('skArmed')],0);
 b.echo('SCOM');assert.equal(b.mem[pos('skArmed')],1);
 b.echo('SOFF');assert.equal(b.mem[pos('uActive')],0);
 assert.ok(b.mem.subarray(b.limit).every(x=>x===0x5b));
 }
}
console.log('Serial-only INIT, all 10 port/speed pairs and release cycles passed. Resident bytes',serial.layout.serial);
