'use strict';
// Exercise the assembled RDPCON from its DOS entry point. Only a simulated
// console and a synthetic RDPINFO device are available to the guest.
const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path');
const {CPU}=require('../lab/cpu'), {assemble}=require('./source/assemble');
const {bytes,symbols}=assemble(fs.readFileSync(path.join(__dirname,'source/RDPCON.ASM'),'ascii'));
const psp=0x2100, load=psp+16, base=load*16, handle=7;
const top=(bytes.length+15)&~15;
const defaults=[1234567,123456,65536,4095];
let passed=0;

function run(tail,o={}) {
  const cpu=new CPU({});
  // DOS MZ startup convention, including the 1 KiB stack from assemble.js.
  cpu.ds=cpu.es=psp;
  cpu.cs=cpu.ss=load;
  cpu.sp=top+1024;
  bytes.copy(cpu.mem,base);
  cpu.mem.writeUInt16LE(0x3f8,0x400);
  cpu.mem[psp*16+128]=tail.length;
  cpu.mem.write(tail+'\r',psp*16+129,'ascii');
  let output='',open=false,code;
  const io=[];
  cpu.int=function(n){
    assert.equal(n,0x21,'Unexpected interrupt');
    const data=(this.ds<<4)+this.dx;
    const fail=err=>{this.ax=err;this.flag(1,true)};
    this.flag(1,false);
    if(this.ah===0x4c){code=this.al;return}
    if(this.ah===9){
      const end=this.mem.indexOf(36,data);
      assert.ok(end>=data && end<base+bytes.length,'Bad DOS console string');
      output+=this.mem.toString('ascii',data,end);
      this.al=36;return;
    }
    if(this.ah===2){output+=String.fromCharCode(this.dl);this.al=this.dl;return}
    if(this.ax===0x3d02){
      assert.equal(this.mem.toString('ascii',data,data+8),'RDPINFO\0');
      assert.ok(!open);
      io.push('open');
      if(o.missing)return fail(2);
      open=true;this.ax=handle;return;
    }
    assert.ok(open,'Not holding an RDPINFO handle');
    assert.equal(this.bx,handle);
    if(this.ah===0x3e){open=false;io.push('close');return}
    if(this.ax===0x4400){this.dx=o.regularFile?0:0x80;io.push('device');return}
    assert.ok(data>=base && data+this.cx<=base+bytes.length,'Invalid IOCTL buffer');
    if(this.ax===0x4402 && this.cx===77){
      io.push('state');
      const state=Buffer.alloc(77);
      state.write(o.badState?'????':'RB11');
      state.writeUInt16LE(1,8); // COM1
      state[14]=2;state[15]=1;state[16]=25;state[17]=0x60;
      state.copy(this.mem,data);
      this.ax=o.shortState?76:77;return;
    }
    if(this.ax===0x4403 && this.cx===8){
      io.push('mark');
      assert.deepEqual(this.mem.subarray(data,data+8),Buffer.from('RB25MARK'));
    }else if(this.ax===0x4402 && this.cx===24){
      io.push('stat');
      assert.equal(output,'','Take the final sample before printing');
      const reply=Buffer.alloc(24);
      reply.write(o.magic??'RB25');
      reply.writeUInt16LE(o.active??1,4);
      reply.writeUInt16LE(o.reserved??0,6);
      (o.values??defaults).forEach((v,i)=>reply.writeUInt32LE(v,8+i*4));
      reply.copy(this.mem,data);
    }else assert.fail('Unexpected DOS request: '+this.state);
    if(o.oldDriver)return fail(1);
    if(o.carry)return fail(this.cx); // Error number happens to match request length.
    this.ax=o.short?this.cx-1:this.cx;
  };
  while(code===undefined){
    if(cpu.steps>50000)assert.fail('Timeout: '+tail+' '+cpu.state);
    if(o.parseOnly && cpu.ip===symbols.get('dispatch')){
      assert.deepEqual(io,[]);
      return cpu.mem[base+symbols.get('cmd')];
    }
    cpu.step();
  }
  assert.ok(!open,'Handle left open');
  assert.equal(cpu.sp,top+1024,'Unbalanced stack');
  assert.ok(!o.parseOnly,'Rejected legacy option '+tail);
  return {code,output,io};
}

// Stop at dispatch for legacy operations. None of them may run in this fixture.
for(const [i,option] of ['', '/SNAP','/LAN','/NET','/DHCP','/MENU','/TEXT','/HW',
  '/XFER','/MAJ','/MARK','/STAT','/DEMO','/LAB','/RAM','/UPDATE'].entries()){
  assert.equal(run(' '+option,{parseOnly:true}),option==='/UPDATE'?9:i,option);
  passed++;
}
for(const tail of [' /MAR',' /STATX',' /MARK /STAT',' /STAT extra',' /MARK123',' /UPDAT',' /LABX',' /LAB /DEMO',' /LA',' /RA',' /RAMX',' /RAM /LAB']){
  const {code,io}=run(tail);
  assert.equal(code,2,tail);assert.deepEqual(io,[]);passed++;
}
function check(option,o={},expected=0){
  const {code,output,io}=run(' \t/'+option+'  ',o);
  const op=option.toLowerCase();
  const expectedIO=['open'];
  if(!o.missing){
    expectedIO.push('device');
    if(!o.regularFile){
      expectedIO.push('state');
      if(!o.badState&&!o.shortState)expectedIO.push(op);
    }
    expectedIO.push('close');
  }
  const info=option+' '+JSON.stringify(o)+'\n'+output;
  assert.deepEqual(io,expectedIO,info);
  assert.equal(code,expected,info);
  assert.ok(output.trim(),info);
  const values=Array.from(output.matchAll(/= *([0-9]+) *\r?$/gm),m=>m[1]);
  if(op==='stat'&&!expected){
    const data=o.values??defaults;
    assert.deepEqual(values,data.map(String),info);
    assert.equal(/No ticks observed/i.test(output),data[0]===0,info);
    assert.equal(/No LAN calls/i.test(output),data[1]===0,info);
  }else assert.deepEqual(values,[],info);
  if(!expected && op==='mark')assert.match(output,/RDPCON \/STAT/);
  if(o.active===0)assert.match(output,/RDPCON \/MARK/);
  passed++;
}
for(const option of ['MaRk','sTaT']){
  check(option);
  for(const o of [{missing:true},{regularFile:true},{badState:true},{shortState:true},
    {oldDriver:true},{carry:true},{short:true}])check(option,o,1);
}
for(const o of [{magic:'XR25'},{magic:'RB24'},{active:0},{active:2},{reserved:1}])check('STAT',o,1);
for(const values of [[0,0,0,0],[0,42,0,0],[900,0,900,900],[65536,65535,65535,1],
  [4294967295,4294967294,2147483648,2147483647]])check('STAT',{values});
console.log(passed+' DOS console tests passed (simulated INT 21h, no device access).');
