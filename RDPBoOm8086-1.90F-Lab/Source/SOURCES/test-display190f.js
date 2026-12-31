'use strict';
// Run against the assembled SYS images only. A fresh permission prompt
// must not acquire the broader aperture or layouts allowed after consent.
const assert=require('node:assert/strict');
const {CPU}=require('../lab/cpu');
const {build}=require('./build-view181');
const assemble=require('./source/assemble');
const {viewFixture}=require('./view-fixture');

function videoModel(guest){
  const invalid=()=>assert.fail('A BDA-only probe invoked an external service');
  const c=new CPU({interrupt:invalid,input:invalid,out:invalid});
  const seg=0x2400,base=seg*16;
  const mem=c.mem.subarray(base,base+65536),p=name=>guest.symbols.get(name);
  guest.bytes.copy(mem);
  const source=p('tdSource'),read=c.rd.bind(c),write=c.wr.bind(c);
  c.rd=(a,w=2)=>{
    if(a<base||a+w>base+65536)assert.ok(a>=0x449&&a+w<=0x485,'Read outside BDA and SYS');
    return read(a,w);
  };
  c.wr=(a,x,w=2)=>{
    assert.ok(a>=base&&a+w<=base+65536,'Attempted write outside SYS');
    write(a,x,w);
  };
  function call(name){
    c.cs=c.ds=c.es=c.ss=seg;
    c.sp=0xf000;c.flags=0xf203;c.ip=p(name);c.push(0xffff);
    const limit=c.steps+256;
    while(c.ip!==0xffff){
      assert.ok(c.steps<limit&&c.sp>=0xefe0&&c.sp<=0xf000,'Bad probe stack or timeout');
      c.step();
    }
    assert.equal(c.es,seg);assert.equal(c.sp,0xf000);
    assert.equal(c.flags&0x600,0x200);
    return !(c.flags&1);
  }
  return (d,fresh)=>{
    const {mode,page,stride,last,cols,origin,port,control,oldMode,oldLimit}=d;
    c.mem[0x449]=mode;c.mem[0x462]=page;c.mem[0x484]=last;
    c.mem.writeUInt16LE(cols,0x44a);c.mem.writeUInt16LE(stride,0x44c);
    c.mem.writeUInt16LE(origin,0x44e);c.mem.writeUInt16LE(port,0x463);c.mem[0x465]=control;
    mem.fill(0xa5,source,source+10);
    mem[source]=oldMode;mem.writeUInt16LE(oldLimit,source+6);
    const ok=call(fresh?'pfBDAProbe':'vgProbe');
    assert.equal(mem.readUInt16LE(source+8),Number(ok));
    if(!ok)return null;
    assert.ok(call('vgDescriptor'),'Published invalid geometry');
    const description=mem.subarray(source,source+10).toString('hex');
    // A later page or cursor-independent geometry change revokes the read.
    c.mem[0x462]^=1;
    assert.equal(call('vgDescriptor'),false);
    return [description,mem[p('vtLast')],mem.readUInt16LE(p('vtSize'))];
  };
}

const models=[assemble('%include "VIEW170J.ASM"'),build(false).guest,build(true).guest].map(videoModel);
let cases=0,allowed=0;
function check(d){
  for(const fresh of [true,false]){
    const [expected,...actual]=models.map(run=>run(d,fresh));
    for(const result of actual)assert.deepEqual(result,expected,JSON.stringify({fresh,...d}));
    if(expected){
      const data=Buffer.from(expected[0],'hex'),limit=data.readUInt16LE(6);
      if(fresh){
        assert.equal(data[3],25);
        assert.equal(expected[2],d.cols===40?2048:4096);
      }
      const enhanced=!fresh&&d.oldLimit===32768&&((d.oldMode===7)===(d.mode===7));
      assert.equal(limit,enhanced?32768:d.mode===7?4096:16384);
      assert.ok(data.readUInt16LE(4)+expected[2]<=limit);
      allowed++;
    }
    cases++;
  }
}
for(const mode of [0,1,2,3,7]){
  const cols=mode<=1?40:80,port=mode===7?0x3b4:0x3d4;
  const normal=cols===40?2048:4096;
  for(const [oldMode,oldLimit] of [[3,16384],[3,32768],[7,4096],[7,32768]]){
    const base={mode,cols,oldMode,oldLimit,port,control:9,page:0,stride:normal,origin:0,last:24};
    for(const last of [0,23,24,42,49,59,60,255]){
      for(const stride of new Set([normal,normal*2,10240])){
        for(let page=0;page<9;page++)check({...base,last,stride,page,origin:(stride*page)&65535});
      }
    }
    for(const patch of [{stride:0},{stride:normal-1},{stride:65534},{page:255},
      {origin:2},{cols:0},{cols:cols+256},{cols:120},{control:11},{port:port^96},
      {mode:4},{mode:6},{mode:8},{mode:19},{mode:255}])check({...base,...patch});
  }
}
assert.ok(allowed>200);

// The keyboard status hook enters through the actual guest ISR. Guarded
// passes must leave the application registers and the diagnostics intact.
{
  const {f}=viewFixture({guest:build(false).guest,lean:false,foreground:true,fixed:true});
  const {pos,mem,cpu,pic}=f,word=k=>mem.readUInt16LE(pos(k));
  for(const name of ['driverBusy','idleLock']){
    mem[pos(name)]=1;
    f.tick(1);
    assert.equal(word('dgWork'),0);
    mem[pos(name)]=0;
  }
  let rejected=0;
  for(const [reason,field,a] of [['dgNoDos','ltDos'],['dgDosBusy',null,0x52031],
    ['dgDosBusy',null,0x52032],['dgVector','lanVector'],['dgPicBusy']]){
    const n=word(reason);
    const before=field&&word(field);
    if(field)mem.writeUInt16LE(0,pos(field));
    if(a)cpu.mem[a]=1;
    if(reason==='dgPicBusy'){pic.isr=2;mem[pos('lanSlot')]=2}
    f.tick(1);
    assert.equal(word(reason),n+1,reason);
    assert.equal(word('dgBail'),++rejected);
    if(field)mem.writeUInt16LE(before,pos(field));
    if(a)cpu.mem[a]=0;
    pic.isr=0;mem[pos('lanSlot')]=0;
  }
  // An application above the SYS has chained a BIOS status request.
  // Publish its simulated vector only once the guest has entered the
  // saved SYS handler. One idle DOS read is allowed, never a nested one.
  const vector=cpu.mem.readUInt32LE(0x58),watch=cpu.watch;
  let relay=false;
  cpu.watch=(c,a)=>{
    watch(c,a);
    if(c.cs!==word('driverSeg'))return;
    if(c.ip===pos('ltWork'))cpu.mem.writeUInt32LE(0xe0001510,0x58);
    if(c.ip===pos('ltBound'))relay=mem[pos('ldRelayed')]===1;
  };
  mem[pos('lanSlot')]=2;mem[pos('ltDOSIdle')]=1;
  for(const level of [2,1]){
    cpu.mem[0x52032]=level;
    f.tick(1);
    cpu.mem.writeUInt32LE(vector,0x58);
    assert.equal(relay,level===1);
    assert.equal(word('dgPass'),level===1?1:0);
    assert.equal(word('dgBail'),rejected+1);
    assert.equal(mem[pos('ldRelayed')],0);
  }
}
console.log(cases+' BDA layouts per build ('+allowed+' accepted), original 1.70J vs FULL/COM, and BIOS keyboard guards passed.');
