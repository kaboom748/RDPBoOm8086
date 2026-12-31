'use strict';
// Functional 8086 checks, without any I/O to a DOS machine.
// Exercise the F-specific shared branches with both accepted and refused states.
const assert=require('node:assert/strict'),{CPU}=require('../lab/cpu');
const {build}=require('./build-view181');
let checks=0;
for(const compact of [false,true]){
 const {guest}=build(compact);
 const p=k=>{assert.ok(guest.symbols.has(k),k);return guest.symbols.get(k)};
 const seg=0x2300;
 let output='';
 const c=new CPU({interrupt(n,r){
   assert.equal(n,0x10);
   if(r.ah===15){r.ax=0x5003;r.bh=0;return}
   assert.equal(r.ah,14);
   output+=String.fromCharCode(r.al);
 }});
 const b=c.mem.subarray(seg*16,seg*16+65536);
 guest.bytes.copy(b);
 function run(label){
   c.cs=c.ds=c.es=c.ss=seg;c.sp=0xf000;c.ip=p(label);c.flags=0x202;
   c.push(0xffff);
   const limit=c.steps+100000;
   while(c.ip!==0xffff){assert.ok(c.steps<limit,label);c.step()}
   assert.equal(c.sp,0xf000);assert.equal(c.ds,seg);
   assert.equal(c.flags&512,512);checks++;
   return (c.flags&1)===0;
 }
 // COM and LAN must agree on initial K, accepted A and expired B.
 for(const code of [65,66,75])for(let flag=0;flag<8;flag++){
   c.bx=0x9a00|code;c.ax=0xe000|flag;
   b.fill(0xbd,p('tcpStore'),p('tcpStore')+6);
   run('rbKeyFrame');
   assert.equal(c.ax,4);assert.equal(b[p('rkFlags')],flag);
   assert.deepEqual([...b.subarray(p('tcpStore'),p('tcpStore')+6)],[129,2,code,48+flag,189,189]);
 }
 const fields={ltIRQ:1,idleLock:1,lanSlot:3,lanOwner:2,lanWeb:1,tcpState:6,vwState:3,vwApproved:1,rkMode:2,mcStatus:0,umMode:0,pfSent:0,txState:0,vwStop:0,wsKeyText:65,ntActive:1,tdAccess:1};
 const words={vwWindow:4,tcpCtlUsed:0,rkWord:0};
 for(const [k,v] of Object.entries(fields))b[p(k)]=v;
 for(const [k,v] of Object.entries(words))b.writeUInt16LE(v,p(k));
 for(const serial of [false,true]){
   b[p('skLive')]=+serial;
   c.dx=0x75a9;
   assert.ok(run('rbLockReady'));assert.equal(c.dx,0x75a9);
   for(const [k,v] of Object.entries(fields)){
     b[p(k)]=v===0?128:0;
     assert.equal(run('rbLockReady'),serial&&['lanSlot','lanOwner'].includes(k),k);
     b[p(k)]=v;
   }
   for(const [k,v] of Object.entries(words)){
     for(const x of [0,1,3,4,256,65535]){
       b.writeUInt16LE(x,p(k));
       assert.equal(run('rbLockReady'),k==='vwWindow'?x>=4:x===0,k);
     }
     b.writeUInt16LE(v,p(k));
   }
 }
 // The printed diagnostic uses one stable snapshot. Busy reads and
 // clears must keep the original counters and leave the guard owned.
 const counters=b.subarray(p('dgCounters'),p('dgCountersEnd'));
 for(let i=0;i<19;i++)counters.writeUInt16LE((0xab00+i*53)&65535,2*i);
 const initial=Buffer.from(counters);
 b[p('dgGuard')]=1;
 for(const label of ['dgShow','dgClear']){
   output='';run(label);assert.match(output,/Diagnostics busy/);
   assert.deepEqual(counters,initial);assert.equal(b[p('dgGuard')],1);
 }
 b[p('dgGuard')]=0;output='';run('dgShow');
 const values=Array.from({length:19},(_,i)=>initial.readUInt16LE(2*i).toString(16).toUpperCase());
 assert.ok(output.includes(values.slice(0,15).join(' ')));
 assert.ok(output.includes(values.slice(15).join(' ')));
 assert.equal(b[p('dgGuard')],0);assert.deepEqual(initial,counters);
 run('dgClear');assert.ok(counters.every(x=>!x));assert.equal(b[p('dgGuard')],0);
 if(compact)continue;
 // After a static boot, the DHCP area may contain arbitrary stack data.
 // Neither the local mask nor the host checks may use its retired bytes.
 b.fill(0xcc,p('pingEnd'),p('leaseEnd'));
 const a=p('apProfile'),ip=0xc0000201;
 const masks=new Set();
 for(let j=0;j<=32;j++){
   const value=j===0?0:(0xffffffff<<(32-j))>>>0;
   masks.add(value);for(let i=0;i<32;i++)masks.add((value^(1<<i))>>>0);
 }
 for(const m of masks){
   b.writeUInt32BE(m,a+4);
   const inv=(~m)>>>0,n=Math.clz32(inv);
   const ok=n>=8&&n<=30&&((inv+1)&inv)===0;
   c.si=a+4;
   assert.equal(run('rbMask'),ok);
   for(const address of [ip,0x01020304,0x7f000001,0x00010002,0xe0000001,0xdffffffe,(ip&m)>>>0,(ip|inv)>>>0]){
     b.writeUInt32BE(address,a);
     const first=address>>>24,host=(address&inv)>>>0;
     assert.equal(run('apValidate'),ok&&first>0&&first<224&&first!==127&&host!==0&&host!==inv);
   }
 }
}
console.log(checks+' 8086 checks passed for common reply bytes, owner gates, diagnostic snapshots and IPv4 profile masks.');
