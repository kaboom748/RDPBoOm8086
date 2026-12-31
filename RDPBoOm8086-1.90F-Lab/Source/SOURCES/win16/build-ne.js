'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const asm=require('./asm8086');
const {api}=require('./ordinals');
const align=n=>(n+15)&~15;
function words(...a){const b=Buffer.alloc(a.length*2);a.forEach((n,i)=>b.writeUInt16LE(n,i*2));return b}
function lp(s){assert.ok(s.length<256);return Buffer.concat([Buffer.from([s.length]),Buffer.from(s,'ascii')])}
function link(stub){
 assert.equal(stub.readUInt16LE(0),0x5a4d);
 assert.ok(stub.readUInt16LE(8)>=4&&stub.length>=64);
 assert.equal(stub.readUInt16LE(24),0x40);
 const source=fs.readFileSync(path.join(__dirname,'panel.asm'),'ascii');
 const [d,c]=source.split('section .data')[1].split('section .text');
 const data=asm(d.split(/\r?\n/));
 const code=asm(c.split(/\r?\n/),data.symbols);
 const fix=Buffer.concat([words(code.imports.length),...code.imports.map(r=>words(0x0103,r.offset,r.module,r.ordinal))]);
 const base=align(stub.length);
 const h=Buffer.alloc(64);const w=(off,n)=>h.writeUInt16LE(n,off);
 const seg=Buffer.alloc(16);
 const res=words(4,0);
 const names=Buffer.concat([lp('RDPCON'),Buffer.alloc(3)]);
 const modules=words(1,8);
 const imports=Buffer.concat([Buffer.alloc(1),...Object.keys(api).map(lp)]);
 const entries=Buffer.alloc(2);
 const description=Buffer.concat([lp('RDPBoOm8086 Windows link'),Buffer.alloc(3)]);
 let pos=64;
 const tables=[h];
 function tab(n,b){w(n,pos);pos+=b.length;tables.push(b)}
 w(0,0x454e);w(2,0x0a05);
 w(12,0x0301);w(14,2);w(16,1024);w(18,8192);
 w(20,code.symbols.get('entry'));w(22,1);w(26,2);
 w(28,2);w(30,2);w(32,description.length);
 tab(34,seg);tab(36,res);tab(38,names);tab(40,modules);tab(42,imports);
 tab(4,entries);w(6,entries.length);h.writeUInt32LE(base+pos,44);
 w(50,4);w(54,2);w(56,84);w(58,64);w(62,0x030a);
 const start=align(base+pos+description.length);
 const db=align(start+code.bytes.length+fix.length);
 // Fixed non-discardable code, automatic writable instance data.
 words(start>>4,code.bytes.length,0x0d60,code.bytes.length,db>>4,data.bytes.length,0x0c51,align(data.bytes.length)).copy(seg);
 let out=Buffer.alloc(align(db+data.bytes.length));
 stub.copy(out);
 assert.ok(out.length<=32768,'Signed update images must fit the DOS update buffer');
 out.writeUInt32LE(base,60);
 Buffer.concat(tables).copy(out,base);
 description.copy(out,base+pos);
 code.bytes.copy(out,start);fix.copy(out,start+code.bytes.length);data.bytes.copy(out,db);
 return {out,code,data};
}
if(require.main===module){
 const {out,code,data}=link(fs.readFileSync(path.join(__dirname,'dosstub.exe')));
 fs.writeFileSync(path.join(__dirname,'../dist/RDPCON.EXE'),out);
 console.log('RDPCON.EXE',out.length,'bytes. NE code',code.bytes.length,'data',data.bytes.length,'relocations',code.imports.length);
}
module.exports=link;
