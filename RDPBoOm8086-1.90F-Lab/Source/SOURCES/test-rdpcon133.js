'use strict';
// Private 8086 memory and a synthetic IOCTL block stream only. Reaching
// upSigned proves format compatibility, never a successful installation.
// An invalid signature and, with --signed-j, the approved release package
// are also run through the guest verifier. Never call the disk installer.
const assert = require('assert').strict;
const fs = require('fs');
const path = require('path');
const {CPU} = require('../lab/cpu');
const assemble = require('./source/assemble');
const {build, destination} = require('./build-rdpcon133');
const old = build(132), next = build(133);
const original = name => fs.readFileSync(path.join(__dirname, name));
assert.ok(old.stub.equals(original('win16/dosstub.exe')));
assert.ok(old.out.equals(original('dist/RDPCON.EXE')));
assert.ok(old.out.equals(original('../DOS/RDPCON.EXE')));
if (fs.existsSync(destination)) assert.ok(next.out.equals(fs.readFileSync(destination)));
assert.equal(old.out.length, 30992);
assert.equal(next.out.length, old.out.length);
assert.equal(next.out.readUInt16LE(0), 0x5a4d);
assert.equal(next.out.readUInt16LE(40), 133);
const ne = next.out.readUInt32LE(60);
assert.equal(next.out.readUInt16LE(ne), 0x454e);
assert.ok(next.out.subarray(ne).equals(old.out.subarray(ne)));
// Exactly one header, three labels and two immediate constants differ.
// Locks the original 8086 instruction layout and the unchanged NE overlay.
const delta = [];
for (let i=0; i<old.out.length; ++i)
  if (old.out[i] !== next.out[i]) delta.push([i, old.out[i], next.out[i]]);
assert.deepEqual(delta, [[40,132,133],[7331,50,51],[13546,50,51],
                         [19768,132,133],[19845,64,96],[20498,50,51]]);

const full = assemble('%include "VIEW170F.ASM"').bytes;
function sys(n) {
  const image = Buffer.alloc(n, 0x76);
  full.copy(image, 0, 0, 18);
  return image;
}
function envelope(image, kind=2, version=170) {
  const p = Buffer.alloc(image.length + 304, 0xff);
  p.write('RBUPD120', 0, 'ascii');
  [version,kind,image.length,0x3131].forEach((n,i)=>p.writeUInt16LE(n, 8+2*i));
  image.copy(p,48);
  return p;
}
let count = 0;
function check(app, data, expect, opts={}) {
  ++count;
  const at = name => {
    assert.ok(app.symbols.has(name), name);
    return app.symbols.get(name);
  };
  const base = at('appEnd') + 1040;
  const wire = Buffer.alloc(Math.ceil(data.length / 512) * 512);
  data.copy(wire);
  if (opts.badTail) wire[wire.length-1] = 1;
  const seg = 0x2400, sp = app.out.readUInt16LE(16);
  let cursor = 0, resize = 0;
  const cpu = new CPU({
    interrupt(n,c) {
      if (n === 0x21 && c.ah === 0x4a) {
        assert.equal(c.bx, 16 + Math.ceil((base + 33280)/16));
        assert.equal(++resize,1);
        c.flag(1,false);
        return;
      }
      if (opts.blocks) {
        if (n === 0x28 || (n === 0x21 && c.ah === 9)) return;
        if (n === 0x16 && c.ah === 1) { c.flag(64,true); return; }
        if (n === 0x21 && c.ah === 0x2c) { c.cx=c.dx=0; return; }
        if (n === 0x21 && c.ax === 0x4402) {
          assert.equal(c.cx,512);
          assert.equal(c.ds,seg);
          assert.equal(c.dx,base+cursor);
          assert.ok(cursor+512 <= wire.length && cursor+512 <= 33280);
          wire.copy(mem,c.dx,cursor,cursor+512);
          cursor += 512;
          c.ax=512;
          c.flag(1,false);
          return;
        }
      }
      throw Error('Unexpected guest interrupt '+n.toString(16)+' '+c.state);
    }
  });
  cpu.cs=cpu.ss=cpu.es=cpu.ds=seg;
  const mem=cpu.mem.subarray(seg<<4,(seg+4096)<<4);
  mem.fill(0xcd);
  app.out.copy(mem,0,64,64+app.image.length);
  mem.writeUInt16LE(seg-16,at('psp'));
  const get = name => mem.readUInt16LE(at(name));
  function invoke(name,stop=0xffff) {
    cpu.ip=at(name);
    cpu.sp=sp;
    cpu.push(0xffff);
    let verifier=false;
    const verify=at('verifySignature');
    while (cpu.ip!==0xffff && cpu.ip!==stop) {
      if (cpu.ip===verify && cpu.cs===seg) verifier=true;
      cpu.step();
      if(cpu.steps>60000000) throw Error('Guest timeout '+cpu.state);
    }
    assert.equal(cpu.cs,seg);
    assert.equal(cpu.sp,cpu.ip===0xffff ? sp : sp-2);
    assert.ok(mem.subarray(sp,base).every(x=>x===0xcd));
    assert.ok(mem.subarray(base+33280).every(x=>x===0xcd));
    return verifier;
  }
  invoke('upMain',at('upReady'));
  assert.equal(cpu.ip,at('upReady'));
  assert.equal(resize,1);
  assert.equal(get('upBuf'),base);
  if (opts.blocks) {
    invoke('ulReceive');
    assert.equal(cpu.al,opts.transportReject ? 2 : 1);
    if (opts.transportReject) return;
    assert.equal(cursor,wire.length);
    assert.equal(get('upTotal'),data.length);
    assert.ok(mem.subarray(base,base+data.length).equals(data));
  } else {
    data.copy(mem,base);
    mem.writeUInt16LE(data.length,at('upTotal'));
  }
  if (opts.badSig) {
    assert.ok(invoke('upValidate'), 'Guest verifier never reached');
    assert.equal(cpu.flags&1,1,'Unsigned image must fail');
    return;
  }
  if (opts.validSig) {
    assert.ok(invoke('upValidate'), 'Guest verifier never reached');
    assert.equal(cpu.flags&1,0,'Signed package refused by 8086 RDPCON');
    assert.deepEqual(mem.subarray(at('upBaseHash'),at('upBaseHash')+32),data.subarray(16,48));
    assert.equal(get('upVersion'),178);
    assert.equal(get('upPath'),at('upSys'));
    assert.equal(get('upSize'),23156);
    assert.equal(mem.toString('ascii',at('upBackNo'),at('upBackNo')+4),'00B2');
    return;
  }
  invoke('upValidate',at('upSigned'));
  assert.equal(cpu.ip===at('upSigned'),expect,'Format at '+(data.length-304)+' bytes');
  if (!expect) {
    assert.equal(cpu.flags&1,1);
    return;
  }
  const target = data.readUInt16LE(10)===2 ? 'upSys' : 'upExe';
  assert.equal(get('upPath'),at(target));
  assert.equal(get('upTemp'),at(target+'New'));
  assert.equal(get('upVersion'),data.readUInt16LE(8));
  assert.equal(get('upSize'),data.length-304);
  assert.equal(get('upImage'),base+48);
}
for(const n of [1023,1024,16383,16384,16385,16698,24575,24576,24577,32768]) {
  const p=envelope(sys(n));
  check(old,p,n>=1024 && n<=16384);
  check(next,p,n>=1024 && n<=24576);
}
const blocks={blocks:true};
check(old,envelope(next.out,1,133),true,blocks);
check(next,envelope(next.out,1,133),false,blocks);
check(next,envelope(old.out,1,132),false);
const future=Buffer.from(next.out);
future.writeUInt16LE(134,40);
check(next,envelope(future,1,134),true,blocks);
check(next,envelope(future,1,135),false);
for(const off of [0,32,ne]) {
  const damaged=Buffer.from(future);
  damaged[off]^=1;
  check(next,envelope(damaged,1,134),false);
}
for(const off of [0,12,14,48,50,52,58]) {
  const damaged=envelope(sys(24576));
  damaged[off]^=1;
  check(next,damaged,false);
}
check(next,envelope(sys(24576),3),false);
check(next,envelope(sys(24576),2,133),false);
check(next,envelope(sys(24576),2,134),true);
check(old,envelope(sys(24576)),false,blocks);
check(next,envelope(sys(24576)),true,blocks);
check(next,envelope(sys(24577)),false,blocks);
check(next,envelope(sys(32768)),false,blocks);
check(next,envelope(sys(24576)),false,{blocks:true,badTail:true,transportReject:true});
check(next,envelope(sys(32769)),false,{blocks:true,transportReject:true});
check(next,envelope(sys(1023)),false,{blocks:true,transportReject:true});
assert.ok(full.length>16384 && full.length<=24576);
check(old,envelope(full),false,blocks);
check(next,envelope(full),true,blocks);
// Exercise the actual candidate over the simulated 512-byte transport.
// Stop before signature validation; this checks format and size only.
const candidateI=path.join(__dirname,'../VIEW170I/FULL/RDPBOOM.SYS');
if(fs.existsSync(candidateI)){
  const imageI=fs.readFileSync(candidateI);
  assert.deepEqual(imageI,require('./build-view170i').build().image);
  check(old,envelope(imageI,2,177),false,blocks);
  check(next,envelope(imageI,2,177),true,blocks);
}
const candidateJ=path.join(__dirname,'../VIEW170J/FULL/RDPBOOM.SYS');
if(fs.existsSync(candidateJ)){
  const imageJ=fs.readFileSync(candidateJ);
  assert.deepEqual(imageJ,require('./build-view170j').build().image);
  const updateJ=envelope(imageJ,2,178);
  assert.equal(updateJ.length,23460);
  assert.equal(Math.ceil(updateJ.length/512),46);
  check(old,updateJ,false,blocks);
  check(next,updateJ,true,blocks);
}
check(next,envelope(sys(24576)),false,{blocks:true,badSig:true});
if(process.argv.includes('--signed-j')){
  const pack=original('../../maj170J/SYS170J.RBU');
  assert.equal(pack.length,23460);
  assert.deepEqual(pack.subarray(48,-256),fs.readFileSync(candidateJ));
  assert.deepEqual(pack.subarray(16,48),require('node:crypto').createHash('sha256').update(fs.readFileSync(candidateI)).digest());
  check(next,pack,true,{blocks:true,validSig:true});
  console.log('Guest RDPCON 1.33 verified the signed SYS 1.70J in memory after 46 blocks.');
}
console.log('RDPCON 1.33: '+count+' offline 8086 cases passed. SYS limit 24576, VIEW170F '+full.length+
            ' bytes. MZ/NE 30992 bytes, six changed bytes. No signed installation attempted.');
