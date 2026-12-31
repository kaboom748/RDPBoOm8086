'use strict';
// The real 8086 RDPCON 1.38 runs against simulated DOS and a private UART model with the legacy BIOS option.
// The SYS IOCTL result is a stub: physical F10 is tested in test-apply190.
const assert=require('node:assert/strict'),{CPU}=require('../lab/cpu');
const binary138=require('./build-rdpcon138').build(),{out}=binary138;
const {serialPeer}=require('./test-rdpcon138');
const psp=0x2100,load=psp+16,base=load<<4;
function crc(s){let c=65535;for(const b of Buffer.from(s,'ascii')){c^=b;for(let n=0;n<8;n++)c=c&1?(c>>>1)^0xa001:c>>>1}return c.toString(16).toUpperCase().padStart(4,'0')}
function run(options={}){
 const {image,symbols}=options.binary||binary138,top=(image.length+15)&~15;
 const cpu=new CPU({});cpu.ds=cpu.es=psp;cpu.cs=cpu.ss=load;cpu.sp=top+1024;
 image.copy(cpu.mem,base);const tail=' /APPLY';cpu.mem[psp*16+128]=tail.length;cpu.mem.write(tail+'\r',psp*16+129,'ascii');
 let output='',wire='',rx=[],opened=false,code,applies=0;const sent=[];
 function profile(id){
  const body='@'+(options.dhcp?'DH':'IP')+'03|'+id+'|'+(options.dhcp?'000000000000000000000000C00002010000000000000000':'C000024DFFFFFF0000000000C00002010000000000000000');
  const checksum=options.badCRC?'0000':crc(body);return body+'*'+checksum+'\r\n';
 }
 function answer(frame){
  sent.push(frame);
  const q=/^@RQ03\|([0-9A-F]{4})\*[0-9A-F]{4}\r\n$/.exec(frame);
  return q?profile(q[1]):'';
 }
 const peer=options.bios?null:serialPeer(cpu,options,answer);
 cpu.int=function(n){
  if(n===0x10){assert.equal(this.ah,14);output+=String.fromCharCode(this.al);return}
  if(n===0x14){
   assert.ok(options.bios,'Unexpected BIOS fallback from direct COM mode');
   if(this.ah===0){this.ah=0;return}
   if(this.ah===3){this.ah=rx.length?1:0;return}
   if(this.ah===2){assert.ok(rx.length,'Read empty simulated UART');this.al=rx.shift();this.ah=0;return}
   assert.equal(this.ah,1);wire+=String.fromCharCode(this.al);this.ah=0;
   if(wire.endsWith('\r\n')){rx=Array.from(Buffer.from(answer(wire),'ascii'));wire=''}return;
  }
  assert.equal(n,0x21,'Unexpected interrupt '+n);const data=(this.ds<<4)+this.dx;
  this.flag(1,false);
  if(this.ah===0x4c){code=this.al;return}
  if(this.ah===9){const end=this.mem.indexOf(36,data);assert.ok(end>=data);output+=this.mem.toString('ascii',data,end);return}
  if(this.ah===2){output+=String.fromCharCode(this.dl);return}
  if(this.ax===0x3d02){opened=true;this.ax=7;return}
  if(this.ah===0x3e){opened=false;return}
  if(this.ax===0x4400){if(this.bx===7)this.dx=0x80;else this.dx=options.redirected?0:(this.bx===0?0x81:0x82);return}
  if(this.ax===0x4403&&this.cx===6&&options.loan){
   const v=options.loan(this.mem.subarray(data,data+6));if(v.status!==0x100)this.flag(1,true);
   this.ax=v.length;return;
  }
  if(this.ax===0x4402&&this.cx===77){
   const state=Buffer.alloc(77);
   if(options.readState){
    if(!options.readState(state)){this.flag(1,true);this.ax=1;return}
   }else{
    state.write('RB11');state.writeUInt16LE(options.port??1,8);
    state[14]=2;state[16]=options.bios?24:(options.divisor??12)*2+1;state[17]=0x60;
   }
   if(options.noLAN)state[14]=1;
   state.copy(this.mem,data);this.ax=77;return
  }
  if(this.ax===0x4403&&this.cx===77){
   if(options.writeState&&!options.writeState(this.mem.subarray(data,data+77))){this.flag(1,true);this.ax=1;return}
   this.ax=77;return
  }
  if(this.ax===0x4403&&this.cx===28){applies++;const b=this.mem.subarray(data,data+28);if(options.dhcp){
    assert.equal(b.toString('ascii',0,4),'RBD1');assert.ok(b.subarray(4).every(x=>x===0));
    assert.match(output,/Enable DHCP/);
   }else{
    assert.equal(b.toString('ascii',0,4),'RBA1');
    assert.deepEqual(b.subarray(4,12),Buffer.from('c000024dffffff00','hex'));
    assert.match(output,/192\.0\.2\.77 mask 255\.255\.255\.0/);
   }
   assert.match(output,/F10 locally/);
   const result=options.sys?options.sys(Buffer.from(b)):null;
   if(options.declined||(result&&result.status!==0x100)){this.flag(1,true);this.ax=1}else this.ax=28;return}
  assert.fail('Unexpected DOS call '+this.state);
 };
 while(code===undefined){if(cpu.steps>3000000)assert.fail('Guest timeout '+cpu.state);cpu.step()}
 if(peer)assert.deepEqual(peer.finish().frames,sent);
 assert.equal(opened,false);assert.equal(cpu.sp,top+1024);return {code,output,applies,sent};
}
const good=run();assert.equal(good.code,0);assert.equal(good.applies,1);assert.match(good.output,/updated for this boot only/);
assert.ok(good.sent.some(s=>/^@RN03\|[0-9A-F]{4}\|16\|/.test(s)),'Candidate receipt does not mean committed');
assert.ok(good.sent.some(s=>/^@RN03\|[0-9A-F]{4}\|17\|/.test(s)),'Missing applied receipt');
const no=run({declined:true});assert.equal(no.code,1);assert.equal(no.applies,1);assert.match(no.output,/No change/);
assert.ok(no.sent.some(s=>/^@RN03\|[0-9A-F]{4}\|18\|/.test(s)),'Missing refusal receipt');
for(const port of [1,2,3,4])for(const divisor of [12,6,3,2,1])for(const dhcp of [true,false]){
 const r=run({port,divisor,dhcp});assert.equal(r.code,0,r.output);assert.equal(r.applies,1);
}
assert.equal(run({bios:true}).code,0,'Originally supported BIOS foreground option');
for(const options of [{badCRC:true},{noLAN:true},{redirected:true},{ier:1},{lcr:0x80}]){
 const r=run(options);assert.equal(r.code,1,JSON.stringify(options));assert.equal(r.applies,0,JSON.stringify(options));
}
assert.equal(out.readUInt16LE(40),138);
console.log('RDPCON 1.38 /APPLY: simulated direct COM + legacy BIOS profile exchange, local prompt, IOCTL and refusal paths passed.');
