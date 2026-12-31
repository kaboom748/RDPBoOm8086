'use strict';
// 8086 installer boundary and command parser, in memory. No real update.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
function moduleFrom(filename,source){const m=new Module(filename,module);m.filename=filename;m.paths=module.paths;m._compile(source,filename);return m.exports}
const builder=require('./build-rdpcon135'),v135=builder.build(),v134=require('./build-rdpcon134').build();
if(fs.existsSync(builder.destination))assert.deepEqual(fs.readFileSync(builder.destination),v135.out);
assert.equal(v135.out.readUInt16LE(40),135);assert.ok(v135.out.length<=32768);
const ne=v135.out.readUInt32LE(60),oldNE=v134.out.readUInt32LE(60);
function segments(image,header){
 const tab=header+image.readUInt16LE(header+34),code=image.readUInt16LE(tab)*16,data=image.readUInt16LE(tab+8)*16;
 return [image.subarray(code,data),image.subarray(data)];
}
assert.deepEqual(segments(v135.out,ne),segments(v134.out,oldNE),'Win16 code/data changed');
{
 const file=path.join(__dirname,'test-rdpcon133.js');let src=fs.readFileSync(file,'utf8');
 const cut=src.indexOf('for(const n of [1023,1024');assert.ok(cut>0);src=src.slice(0,cut)+'\nmodule.exports={check,envelope,sys,next};\n';
 const {check,envelope,sys,next}=moduleFrom(file,src);
 check(next,envelope(v135.out,1,135),true,{blocks:true});
 check(v134,envelope(v135.out,1,135),true,{blocks:true});
 check(v135,envelope(v135.out,1,135),false,{blocks:true});
 for(const n of [1024,24577,32768,32769])check(v135,envelope(sys(n),2,190),n<=32768,{blocks:true,transportReject:n>32768});
 check(v135,envelope(sys(32768),2,190),false,{blocks:true,badSig:true});
}
{
 const file=path.join(__dirname,'test-console.js');let src=fs.readFileSync(file,'utf8');
 const target="const {bytes,symbols}=assemble(fs.readFileSync(path.join(__dirname,'source/RDPCON.ASM'),'ascii'));";
 assert.equal(src.split(target).length,2);src=src.replace(target,"const {image:bytes,symbols}=require('./build-rdpcon135').build();");
 const cut=src.indexOf('// Stop at dispatch');assert.ok(cut>0);src=src.slice(0,cut)+'\nmodule.exports={run};\n';
 const {run}=moduleFrom(file,src);
 for(const [option,n] of [['',0],['/SNAP',1],['/LAN',2],['/NET',3],['/DHCP',4],['/MENU',5],['/TEXT',6],['/HW',7],['/XFER',8],['/MAJ',9],['/MARK',10],['/STAT',11],['/DEMO',12],['/LAB',13],['/RAM',14],['/GMON',15],['/GEND',16],['/UPDATE',9],['/APPLY',18]])assert.equal(run(' '+option,{parseOnly:true}),n,option);
 for(const bad of ['/APPL','/APPLYX','/APPLY /LAN','/APPLYX2'])assert.equal(run(' '+bad).code,2,bad);
}
console.log('RDPCON 1.35: prior updater compatibility, SYS size boundary, invalid signature and old/new CLI parsing passed.');
