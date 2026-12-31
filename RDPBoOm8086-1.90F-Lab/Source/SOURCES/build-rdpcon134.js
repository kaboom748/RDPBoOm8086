'use strict';
// Separate candidate only. Never overwrite the historical DOS images.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const assemble=require('./source/assemble'),link=require('./win16/build-ne');
const destination=path.join(__dirname,'dist','RDPCON134.EXE');
function build(){
 const {bytes,symbols}=assemble('%include "RDPCON134.ASM"');
 const image=Buffer.from(bytes),label='RDPBoOm8086 1.32 LAB';
 for(const name of ['banner','uiTitle']){
  const p=symbols.get(name);assert.equal(image.toString('ascii',p,p+label.length),label);
  image.write('RDPBoOm8086 1.34 LAB',p,'ascii');
 }
 const intro='RDPBoOm 1.34 LAB',p=symbols.get('upIntro');
 assert.equal(image.toString('ascii',p,p+intro.length),intro);
 const header=Buffer.alloc(64),n=64+image.length,top=(image.length+15)&~15,sp=top+1024;
 assert.equal(symbols.get('appEnd'),image.length);
 assert.ok(image.length+1040>=sp&&top+1040+33280+15<65535);
 [0x5a4d,n%512,Math.ceil(n/512),0,4,64,64,0,sp,0,0,0,0x40,0].forEach((v,i)=>header.writeUInt16LE(v,2*i));
 header.write('RBCON120',32,'ascii');header.writeUInt16LE(134,40);
 const stub=Buffer.concat([header,image]),{out}=link(stub),ne=out.readUInt32LE(60);
 assert.ok(ne>=n&&ne+64<=out.length&&out.length<=32768);assert.equal(out.readUInt16LE(ne),0x454e);
 return {out,symbols,image,stub};
}
if(require.main===module){
 const args=process.argv.slice(2);assert.ok(args.length===0||(args.length===1&&args[0]==='--check'));
 const {out}=build();
 if(args.length)assert.deepEqual(fs.readFileSync(destination),out);
 else{fs.mkdirSync(path.dirname(destination),{recursive:true});fs.writeFileSync(destination,out,{flag:'wx'})}
 console.log('RDPCON134.EXE 1.34, '+out.length+' bytes, unsigned offline candidate.');
}
module.exports={build,destination};
