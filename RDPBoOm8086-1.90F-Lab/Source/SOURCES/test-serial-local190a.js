'use strict';
// Run against the real 8086 device in memory, including its serial IRQ.
// No host hardware, connected client, file update or real key.
const assert=require('node:assert/strict'),{setup}=require('./skvm181-fixture');
const get=base=>setup({base});
for (const base of [0x3f8,0x2f8]){
 for(const n of [1,16,17]){
  const s=get(base),u=s.wire.uart;
  u.pending.push(...Array(n).fill(0x17));
  const old=s.ram.readUInt32LE(base===0x3f8?48:44);
  assert.match(s.command('SSTA'),/status 0 .*Last fault 00 LSR 00/);
  assert.match(s.command('SCOM'),/COM data pending.*SCLR/);
  assert.equal(u.pending.length,n,'SCOM may not consume input');
  assert.equal(s.get('uActive'),0);
  const info=s.command('SCLR');
  assert.equal(s.get('uDrain'),0);
  if(n===17){
   assert.match(info,/COM data pending/);assert.equal(s.get('uActive'),0);
   assert.equal(u.pending.length,1,'Bounded drain');
   assert.equal(s.ram.readUInt32LE(base===0x3f8?48:44),old);assert.equal(u.pic,255);
   assert.match(s.command('SCOM'),/COM data pending/);assert.equal(u.pending.length,1);
   continue;
  }
  assert.match(info,/COM listening/);assert.equal(u.pending.length,0);
  assert.match(s.command('SCOM'),/status 1 /);
  assert.match(s.command('SCLR'),/COM unavailable/);
  assert.equal(s.get('uActive'),1);
  assert.equal(s.get('skLive'),0);assert.equal(s.get('vwApproved'),0);
  s.hello();s.until('WAIT');s.until('READY');s.until('screen');s.until('K0');s.tick();
  assert.match(s.command('SSTA'),/status 2 /);
  u.errors=2;s.wire.rx([0x5a]);s.tick({fg:false,onTx(){}});
  assert.match(s.command('SSTA'),/status 1 .*Last fault 01 LSR 02/);
  assert.equal(s.get('vwApproved'),0);
  assert.match(s.command('SOFF'),/COM released/);assert.match(s.command('SOFF'),/COM released/);
  assert.match(s.command('SSTA'),/status 0 .*Last fault 01 LSR 02/);
 }
 for(const opt of [{ier:1},{lcr:0x80},{lcr:0x40},{mcr:16},{pic:0},{ready:false},{errors:2}]){
  const s=get(base),u=s.wire.uart;
  Object.assign(u,opt);u.pending.push(0x55);
  assert.match(s.command('SCLR'),/COM (unavailable|IRQ in use)/);
  assert.equal(u.pending.length,1);assert.equal(s.get('skArmed'),0);
  assert.equal(s.get('uActive'),0);assert.equal(s.get('uDrain'),0);
 }
 const s=get(base);
 assert.match(s.command('SCOM'),/COM listening/);
 s.put('uFault',5);s.tick({fg:false,onTx(){}});
 assert.equal(s.get('uActive'),0);assert.equal(s.get('skArmed'),0);
 assert.match(s.command('SSTA'),/status 0 .*Last fault 05/);
}
console.log('SCOM/SOFF/SSTA, bounded SCLR and conflict protection on both supported ports passed.');
