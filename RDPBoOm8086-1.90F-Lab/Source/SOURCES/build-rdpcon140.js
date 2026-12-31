'use strict';
// Reproducible isolated companion; never modify previous versions.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const assemble=require('./source/assemble'),link=require('./win16/build-ne');
const destination=path.join(__dirname,'dist','RDPCON140.EXE');
function build(){
 const {bytes,symbols}=assemble('%include "RDPCON140.ASM"');
 const image=Buffer.from(bytes),label='RDPBoOm8086 1.32 LAB';
 for(const name of ['banner','uiTitle']){const p=symbols.get(name);assert.equal(image.toString('ascii',p,p+label.length),label);image.write('RDPBoOm8086 1.40 LAB',p,'ascii')}
 const intro='RDPBoOm 1.40 LAB',p=symbols.get('upIntro');assert.equal(image.toString('ascii',p,p+intro.length),intro);
 // The dialog borrows CS:400..2799. The /PLAY parent fits below that;
 // the new transfer workspace and the BIOS mode buffer are separate.
 const at=name=>{assert.ok(symbols.has(name),name);return symbols.get(name)};
 assert.ok(at('playArena')<=400 && at('playArenaEnd')>=2800);
 assert.ok(at('fullEntry')>=at('playArenaEnd'));
 assert.ok(at('vbeInfo')>=at('parseTail') && at('vbeInfo')+256<=at('control'));
 assert.ok(at('vbeInfo')>=at('playArenaEnd'));
 // Serial profile replies and VBE descriptors use disjoint command paths.
 assert.equal(at('answerWire'),at('parseTail'));assert.equal(at('answerEnd')-at('answerWire'),116);
 assert.equal(at('answerMac')-at('answerWire'),14);assert.ok(at('answerEnd')<=at('control'));
 assert.equal(at('fresh')-at('answerPrefix140'),14);
 assert.ok(at('work139')===at('playParse') && at('work139')>at('control'));
 assert.ok(at('workEnd139')<=at('workLimit139') && at('workLimit139')===at('ramBefore'));
 assert.equal(at('workEnd139')-at('work139'),2*1903);
 for(const name of ['rx','rvBase','rvValue','rvTmp','sdPad','sdW','sdInitial','digestBytes','measureData'])assert.equal(at(name)&1,0,name+' alignment');
 const header=Buffer.alloc(64),n=64+image.length,top=(image.length+15)&~15,sp=top+1024;
 assert.equal(symbols.get('appEnd'),image.length);assert.ok(image.length+1040>=sp&&top+1040+33280+15<65535);
 [0x5a4d,n%512,Math.ceil(n/512),0,4,64,64,0,sp,0,0,0,0x40,0].forEach((v,i)=>header.writeUInt16LE(v,2*i));
 header.write('RBCON120',32,'ascii');header.writeUInt16LE(140,40);
 const stub=Buffer.concat([header,image]),{out}=link(stub),ne=out.readUInt32LE(60);
 assert.ok(ne>=n&&ne+64<=out.length&&out.length<=32768);assert.equal(out.readUInt16LE(ne),0x454e);
 return {out,symbols,image,stub};
}
if(require.main===module){const args=process.argv.slice(2);assert.ok(!args.length||(args.length===1&&args[0]==='--check'));
 const {out}=build();if(args.length)assert.deepEqual(fs.readFileSync(destination),out);
 else{fs.mkdirSync(path.dirname(destination),{recursive:true});fs.writeFileSync(destination,out)}
 console.log('RDPCON 1.40 offline candidate:',out.length,'bytes.');}
module.exports={build,destination};
