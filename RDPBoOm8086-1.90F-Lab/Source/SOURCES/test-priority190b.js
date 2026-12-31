'use strict';
// A real IRQ0 visit with a completed Ethernet packet and full UART frame.
// Both programs are simulated. Never touch the local computer's ports.
const assert=require('node:assert/strict'),{setup}=require('./skvm181-fixture');
const ready=(profile)=>{
 const s=setup({dual:true,allowNetwork:true});
 assert.match(s.command(profile),/COM listening/);
 assert.equal(s.get('lanOwner'),2);
 s.f.setTimer(()=>{}); // Queue the SYN without running foreground yet.
 return s;
};
function offer(s,extra={}){
 s.hello();s.f.send({flags:2,...extra});
 assert.equal(s.get('lanSlot'),2);assert.equal(s.get('skLive'),0);
 s.tick({fg:false});
 assert.equal(s.get('vwApproved'),0);assert.equal(s.v.stats.keyStores.length,0);
}
{
 const s=ready('AUTO');offer(s);
 assert.equal(s.get('skLive'),0);assert.equal(s.get('tcpState'),1);
 assert.equal(s.f.replies.length,1);assert.equal(s.f.replies[0].flags,0x12);
 s.tick({fg:false});assert.equal(s.get('skLive'),0);
 assert.match(s.command('TCOM'),/Busy/);
 s.f.elapse(2000);for(let i=0;i<10&&s.get('tcpState');i++)s.tick({fg:false});
 assert.equal(s.get('tcpState'),0);assert.equal(s.get('skLive'),0);
 s.hello(undefined,0x8111);s.until('WAIT');assert.equal(s.get('vwApproved'),0);
 s.until('READY');s.until('screen');assert.equal(s.get('skLive'),1);
 assert.match(s.command('TLAN'),/Busy/);assert.equal(s.get('vwApproved'),1);
}
{
 const s=ready('ACOM');offer(s);
 assert.equal(s.get('skLive'),1);assert.equal(s.f.replies.length,0);
 s.until('READY');s.until('screen');s.until('K0');s.tick();
 assert.equal(s.get('vwApproved'),1);
 s.send(4,s.seed);s.tick();s.tick();
 assert.equal(s.get('skLive'),0);assert.equal(s.get('vwApproved'),0);
 assert.equal(s.get('skArmed'),1);
 const top=s.getWord('lanStackTop');
 for(let a=top-768;a<top;a++)if(s.mem[a]!==0xa7){s.f.observeStack(top-a);break}
 s.f.setTimer(null);
 s.f.open();assert.equal(s.get('vwApproved'),0);
 assert.equal(s.get('skLive'),0);assert.equal(s.get('tcpState'),2);
}
{
 const s=ready('AUTO');offer(s,{bad:true});
 assert.equal(s.get('tcpState'),0);assert.equal(s.get('skLive'),0);
 s.tick({fg:false});assert.equal(s.get('skLive'),1);
}
{
 const s=ready('AUTO');s.hello();
 // A packet driver's unfinished copy must not block the dedicated UART.
 assert.ok(s.f.receive(0,60));assert.equal(s.get('lanSlot'),1);
 s.tick({fg:false});assert.equal(s.get('skLive'),1);
 assert.equal(s.get('lanSlot'),1);assert.equal(s.get('vwApproved'),0);
}
console.log('Simultaneous offers, LAN timeout to COM, serial disconnect to LAN, partial packet and fresh approval passed.');

for(const policy of ['ACOM','AUTO']){
 const s=ready(policy);s.f.setTimer(null);s.hello();
 const syn=s.f.send({flags:2});
 assert.equal(s.get('vwApproved'),0);
 if(policy==='ACOM'){
  assert.equal(s.get('skLive'),1);assert.equal(syn,undefined);assert.equal(s.f.replies.length,0);
 }else{
  assert.equal(s.get('skLive'),0);assert.equal(syn.flags,0x12);
 }
}
console.log('Foreground INT 16h uses the same policy as IRQ0.');
