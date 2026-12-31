'use strict';
// Separate experimental SYS. Never overwrites the installed I candidate.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const assemble=require('./source/assemble');
const file=path.join(__dirname,'../VIEW170J/FULL/RDPBOOM.SYS');
function build(){
  const guest=assemble('%include "VIEW170J.ASM"');
  const at=k=>{const n=guest.symbols.get(k);assert.ok(Number.isInteger(n),k);return n};
  const image=guest.bytes;
  assert.equal(image.readUInt16LE(0),0xffff);
  assert.equal(image.readUInt16LE(2),0xffff);
  assert.equal(image.readUInt16LE(4),0xc800);
  assert.equal(image.subarray(10,18).toString('ascii'),'RDPINFO ');
  assert.ok(image.includes(Buffer.from('1.70J LAB')));
  assert.ok(image.length<=24576,'RDPCON 1.33 SYS size limit');
  assert.ok(at('initCodeEnd')<=image.length);
  assert.ok(at('ovMerge')<at('tcpStore'));
  assert.ok(at('pfService')<at('tcpStore'));
  assert.ok(at('pfProbe')<at('pingEnd'));
  assert.equal(at('txEnd'),at('tcpStore'));
  const round=n=>Math.ceil(n/16)*16+16;
  return {guest,image,file,layout:{file:image.length,
    static:round(at('tcpStore')+1536+848),
    dhcp:round(at('tcpStore')+1536+768+848)}};
}
module.exports={build,file};
if(require.main===module){
  const args=process.argv.slice(2);
  if(args.length&&!(args.length===1&&args[0]==='--check'))throw Error('Expected --check or no arguments');
  const {image,layout}=build();
  if(args.length)assert.deepEqual(fs.readFileSync(file),image,'Rebuild SYS 1.70J');
  else {fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,image);}
  console.log('Experimental SYS 1.70J',JSON.stringify(layout),createHash('sha256').update(image).digest('hex'));
}
