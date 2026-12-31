'use strict';
// Exercise the transfer path with dummy bytes only. No key files, actual
// signing, disk installation or network access. The inactive packet scratch
// holds both buffers for the simulated foreground call, within guard bounds.

const {viewFixture,request,key}=require('./view-fixture'),{collect}=require('./view-test-peer'),assert=require('node:assert/strict');
const previous=require('./source/assemble')('%include "VIEW152.ASM"');
function transport(guest,image,label){
const length=image.bytes.length+304,blocks=Math.ceil(length/512);
assert.ok(image.bytes.length<=16384&&length<=33072);
for(const fixed of [true,false]){
 const v=viewFixture({guest,lean:false,mss:1460,fixed}),{f}=v;
 const {cpu,mem,pos}=f;
 const before=collect(v,v.ack(v.approve()));
 assert.equal(before.length,4074);
 const close=f.client(Buffer.from([0x88,128,11,9,2,17]));assert.equal(close.flags,25);assert.equal(v.ack(close),undefined);
 assert.equal(f.client(Buffer.alloc(0),17).flags,16);
 assert.equal(f.state,0);
 function ioctl(str){
   const req=pos('lanBuf')+64,ptr=pos('lanBuf')+512;
   cpu.al=str?12:3;cpu.bx=req;cpu.di=ptr;cpu.cx=str?4:512;mem.writeUInt16LE(cpu.ds,req+16);mem.writeUInt16LE(cpu.cx,req+18);
   if(str)mem.write(str,ptr,'ascii');
   f.call('umIO');return mem.subarray(ptr,ptr+512)
 }
 ioctl('U122');assert.equal(v.get('umMode'),1);
 f.open();
 const ready=f.client(request(key,'maj'));assert.equal(ready.payload.subarray(-4).toString(),'RBU1');
 assert.equal(v.ack(ready),undefined);
 const packet=Buffer.alloc(blocks*512);image.bytes.copy(packet,48);
 packet.writeUInt16LE(image.bytes.length,12);
 // Mark the end of the dummy trailer to detect a missing last block.
 packet[length-1]=0x5a;
 for(let i=0;i<blocks;i++){
   const data=packet.subarray(i*512,i*512+512),wire=Buffer.alloc(520);
   wire.set([0x82,0xfe,2,0,77,34,98,11]);
   for(let z=0;z<512;z++)wire[8+z]=data[z]^wire[4+(z&3)];
   const r=f.client(wire);assert.deepEqual(r.payload,Buffer.from([129,1,43]));
   assert.equal(v.get('umMode'),3);
   assert.deepEqual(ioctl(null),data);assert.equal(v.get('umMode'),2);assert.equal(v.ack(r),undefined);
 }
 ioctl('X122');assert.equal(v.get('umMode'),0);assert.equal(f.state,0);
 console.log(label,'/view then simulated /maj:',length,'bytes in',blocks,'blocks OK',fixed?'fixed':'DHCP');
}
return blocks;
}
module.exports={previous,transport};
if(require.main===module)assert.equal(transport(previous,previous,'Full 1.52'),32);