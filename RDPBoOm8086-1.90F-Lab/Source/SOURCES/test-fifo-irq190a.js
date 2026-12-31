'use strict';
// Execute the assembled 8086 ISR against a modeled UART. No physical I/O.
// This is an IRQ/ordering test. CTI is raised explicitly, without a clock.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const filename = require.resolve('./test-uart181');
const source = fs.readFileSync(filename, 'utf8').replace(/\r/g, '');
const end = source.indexOf('\nfor(const base of [0x3f8,0x2f8]){');
assert.ok(end > 0, 'Unknown UART test fixture');
const fixture = new Module(filename, module);
fixture.filename = filename;
fixture.paths = module.paths;
fixture._compile(source.slice(0, end) + '\nmodule.exports={setup,p};', filename);
const {setup, p} = fixture.exports;

function fifo(trigger, base = 0x3f8) {
  const f = setup(base);
  const {u, c} = f;
  const input = c.bios.input;
  u.cti = false;
  u.causes = [];
  c.bios.input = function(port, cpu) {
    if (port === base && !(u.lcr & 0x80)) u.cti = false;
    if (port !== base + 2) return input.call(this, port, cpu);
    // IIR[7:6] = 11 for an active 16550A FIFO. Reading RBR clears CTI.
    // Reading IIR acknowledges THRE only when THRE wins arbitration.
    let cause = 0xc1;
    if ((u.ier & 4) && u.errors) cause = 0xc6;
    else if ((u.ier & 1) && u.rx.length >= trigger) cause = 0xc4;
    else if ((u.ier & 1) && u.rx.length && u.cti) cause = 0xcc;
    else if ((u.ier & 2) && u.txPending) {
      u.txPending = false;
      cause = 0xc2;
    }
    u.causes.push(cause);
    return cause;
  };
  return f;
}

let cases = 0, timeouts = 0;
for (const trigger of [1, 4, 8, 14]) {
  for (let count = 1; count <= 16; count++) {
    for (const tx of [false, true]) {
      const {u, m, call, irq, chained} = fifo(trigger);
      const label = 'trigger=' + trigger + ' bytes=' + count + ' tx=' + tx;
      assert.equal(call('uOpen').carry, false, label);
      assert.equal(m[p('uFifo')], 0xc0, label);
      u.causes.length = 0;
      const bytes = Array.from({length: count}, (_, i) => (i * 37 + count) & 255);
      u.rx.push(...bytes);
      if (tx) assert.equal(call('uPut', 0x41).carry, false, label);
      if (count < trigger && !tx) {
        u.cti = true;
        timeouts++;
      }
      irq();
      assert.equal(u.causes[0], count >= trigger ? 0xc4 : tx ? 0xc2 : 0xcc, label);
      assert.equal(u.eoi, 1, label);
      assert.equal(chained(), 0, label);
      assert.equal(u.rx.length, 0, label);
      assert.equal(u.cti, false, label);
      for (const byte of bytes) assert.deepEqual(call('uGet'), {al: byte, carry: false}, label);
      assert.equal(call('uGet').carry, true, label);
      assert.deepEqual(u.tx, tx ? [0x41] : [], label);
      if (tx) {
        u.ready = true;
        u.txPending = true;
        irq();
        assert.equal(u.eoi, 2, label);
      }
      assert.equal(u.ier, 5, label);
      assert.equal(m[p('uFault')], 0, label);
      assert.equal(call('uClose').carry, false, label);
      assert.equal(u.ier, 0, label);
      assert.ok(!u.writes.some(([port]) => port === u.base + 2), 'Unexpected FCR write');
      cases++;
    }
  }

  // An unclaimed IRQ must chain even if bytes below the trigger are present.
  const {u, call, irq, chained} = fifo(trigger, 0x2f8);
  assert.equal(call('uOpen').carry, false);
  if (trigger > 1) u.rx.push(0x55);
  irq();
  assert.equal(chained(), 1);
  assert.equal(u.eoi, 0);
  assert.equal(call('uGet').carry, true);
  if (trigger > 1) {
    assert.deepEqual(u.rx, [0x55]);
    u.cti = true;
    irq();
    assert.equal(u.eoi, 1);
    assert.deepEqual(call('uGet'), {al: 0x55, carry: false});
  }
  assert.equal(call('uClose').carry, false);
}
assert.equal(cases, 128);
assert.equal(timeouts, 23);

// A change to DLAB means base+1 aliases the divisor. Keep the installed
// vector and leave hardware untouched until normal access is restored.
for (const base of [0x3f8, 0x2f8]) {
  for (const enabled of [false, true]) {
    const {u, c, m, call} = enabled ? fifo(14, base) : setup(base);
    const vector = (base === 0x3f8 ? 0x0c : 0x0b) * 4;
    const original = c.mem.readUInt32LE(vector);
    assert.equal(call('uOpen').carry, false);
    assert.equal(m[p('uFifo')], enabled ? 0xc0 : 0);
    const installed = c.mem.readUInt32LE(vector);
    assert.notEqual(installed, original);
    u.lcr |= 0x80;
    const before = [u.writes.length, u.ier, u.pic, u.lcr, u.dll, u.dlm, u.mcr];
    assert.equal(call('uClose').carry, true);
    assert.deepEqual([u.writes.length, u.ier, u.pic, u.lcr, u.dll, u.dlm, u.mcr], before);
    assert.equal(c.mem.readUInt32LE(vector), installed);
    assert.equal(m[p('uActive')], 1);
    assert.ok(m[p('uFault')] & 8);
    u.lcr &= 0x7f;
    assert.equal(call('uClose').carry, false);
    assert.equal(c.mem.readUInt32LE(vector), original);
    assert.equal(m[p('uActive')], 0);
    assert.equal(u.ier, 0);
    assert.equal(u.pic, 255);
  }
}
console.log('Simulated 16550A: 128 bursts, triggers 1/4/8/14, 23 CTI cases, THRE and unclaimed IRQs passed.');
console.log('Simulated COM1/COM2: DLAB close refusal and safe retry passed with FIFO on and off.');
