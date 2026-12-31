'use strict';
// Isolated experiment. Never invoke the legacy assembler / linker CLIs,
// which replace the original DOS stub and the historical RDPCON.EXE.
const assert = require('assert').strict;
const fs = require('fs');
const path = require('path');
const assemble = require('./source/assemble');
const link = require('./win16/build-ne');
const destination = path.join(__dirname, 'dist', 'RDPCON133.EXE');

function build(release = 133) {
  assert.ok(release === 132 || release === 133);
  const input = release === 133 ? 'RDPCON133.ASM' : 'RDPCON.ASM';
  const {bytes, symbols} = assemble('%include "' + input + '"');
  const image = Buffer.from(bytes);
  // The two shared menu sources remain byte-for-byte historical. Stamp
  // only their known labels in this private copy, before the NE link.
  const label = 'RDPBoOm8086 1.32 LAB';
  for (const name of ['banner', 'uiTitle']) {
    const pos = symbols.get(name);
    assert.equal(image.toString('ascii', pos, pos + label.length), label);
    if (release === 133) image.write('RDPBoOm8086 1.33 LAB', pos, 'ascii');
  }
  const intro = 'RDPBoOm 1.' + (release % 100) + ' LAB';
  const pos = symbols.get('upIntro');
  assert.equal(image.toString('ascii', pos, pos + intro.length), intro);
  const header = Buffer.alloc(64);
  const n = header.length + image.length;
  const top = (image.length + 15) & ~15;
  const sp = top + 1024;
  assert.equal(symbols.get('appEnd'), image.length);
  assert.ok(image.length + 1040 >= sp && top + 1040 + 33280 + 15 < 65535);
  [0x5a4d,n%512,Math.ceil(n/512),0,4,64,64,0,sp,0,0,0,0x40,0]
    .forEach((v,i) => header.writeUInt16LE(v, i*2));
  header.write('RBCON120', 32, 'ascii');
  header.writeUInt16LE(release, 40);
  const stub = Buffer.concat([header, image]);
  const {out} = link(stub);
  const ne = out.readUInt32LE(60);
  assert.ok(ne >= n && ne + 64 <= out.length && out.length <= 32768);
  assert.equal(out.readUInt16LE(ne), 0x454e);
  return {out, symbols, image, stub};
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== '--check'))
    throw Error('Usage: node build-rdpcon133.js [--check]');
  const {out} = build();
  if (args.length) assert.ok(fs.readFileSync(destination).equals(out), 'Candidate differs');
  else {
    fs.mkdirSync(path.dirname(destination), {recursive:true});
    fs.writeFileSync(destination, out);
  }
  console.log('RDPCON133.EXE 1.33, ' + out.length + ' bytes, MZ/NE. Unsigned candidate only.');
}
module.exports = {build, destination};
