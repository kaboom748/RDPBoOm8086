'use strict';
// Link the real 8086 Full driver to the existing simulated packet driver,
// BIOS and UART. Synthetic DHCP packets use documentation-only addresses.
// No host adapter, socket, serial port or real credential is involved.
const assert=require('node:assert/strict');
const {guest}=require('./build-view181').build();
const {setup}=require('./skvm181-fixture');
const ip=Buffer.from([192,0,2,92]),mac=Buffer.from([2,14,96,1,8,9]);
const server=Buffer.from([192,0,2,1]),gateway=Buffer.from([2,15,3,4,5,6]);
const alternate=Buffer.from([192,0,2,2]),altmac=Buffer.from([2,15,3,4,5,7]);
const mask=Buffer.from([255,255,255,0]),all=Buffer.alloc(4,255),everyone=Buffer.alloc(6,255);
const checksum=b=>{
 let n=0;
 for(let i=0;i<b.length;i+=2)n+=256*b[i]+(b[i+1]||0);
 while(n>65535)n=(n&65535)+(n>>>16);
 return (~n)&65535;
};
function serverReply(tx,type,{address=ip,serverIP=server,hardware=gateway,seconds=12,dest=all,network=mask}={}){
 const b=Buffer.alloc(342);
 b.set(dest.equals(all)?everyone:mac);b.set(hardware,6);b.writeUInt16BE(0x800,12);
 b[14]=0x45;b.writeUInt16BE(328,16);b[22]=64;b[23]=17;
 b.set(serverIP,26);b.set(dest,30);b.writeUInt16BE(checksum(b.subarray(14,34)),24);
 b.writeUInt16BE(67,34);b.writeUInt16BE(68,36);b.writeUInt16BE(308,38);
 b.set([2,1,6,0],42);b.set(tx.subarray(46,50),46);
 if(type!==6)b.set(address,58);
 b.set(mac,70);
 b.set([99,130,83,99,53,1,type,54,4,...serverIP,1,4,...network,51,4],278);
 b.writeUInt32BE(seconds,299);b.set([3,4,...server,6,4,...server,255],303);
 return b;
}
function watch({waiting=false}={}){
 const s=setup({dhcp:true,dual:true,allowNetwork:true});
 const {c,f,get,mem,p,put,ram}=s;
 const old=c.bios.interrupt,packets=[],binds=[],pongs=[];
 const ticks=(n=1)=>{for(let i=0;i<n;i++)s.tick({fg:false})};
 const u32=k=>mem.readUInt32LE(p(k));
 const v4=k=>mem.subarray(p(k),p(k)+4);
 let busy=false,unplugged=false;
 function observe(){
  const top=s.getWord('lanStackTop');
  for(let a=top-768;a<top;a++)if(mem[a]!==0xa7){f.observeStack(top-a);break}
 }
 function restart(){
  observe();f.call('leaseRestart');
  assert.equal(get('leaseState'),1);assert.equal(get('leasePhase'),0);assert.equal(u32('lanIP'),0);
 }
 function receive(b){
  assert.ok(f.receive(0,b.length));mem.set(b,p('lanBuf'));assert.ok(f.receive(1,b.length));ticks();
 }
 function deliver(type,opts,tx=packets.at(-1)){receive(serverReply(tx,type,opts))}
 function last(){
  assert.ok(packets.length,'No DHCP packet');return packets.at(-1);
 }
 function request(opts={}){
  assert.equal(last()[284],1);
  const xid=last().readUInt32LE(46);
  deliver(2,opts);assert.equal(get('leaseState'),5);
  assert.equal(last()[284],3);assert.equal(last().readUInt32LE(46),xid);
  assert.deepEqual(last().subarray(291,304),Buffer.from([50,4,...ip,54,4,...server,255]));
 }
 function assign(opts={}){
  request(opts);deliver(5,opts);
  assert.equal(get('leaseState'),6);assert.equal(get('leasePhase'),1);
  assert.deepEqual(v4('lanIP'),ip);assert.deepEqual(v4('savedIP'),ip);
  assert.equal(u32('leaseTick'),u32('leaseSent'));
 }
 function untilRenew(phase,limit=300){
  for(let i=0;i<limit&&get('leasePhase')!==phase;i++)ticks();
  assert.equal(get('leasePhase'),phase);assert.equal(get('leaseState'),6);
  const x=last();
  assert.equal(x[284],3);assert.equal(x[291],255);
  assert.deepEqual(x.subarray(26,30),ip);assert.deepEqual(x.subarray(54,58),ip);
  assert.equal(x[52],0);
  if(phase===5){
   assert.deepEqual(x.subarray(0,6),everyone);assert.deepEqual(x.subarray(30,34),all);
  }
  return x;
 }
 c.bios.interrupt=(n,r)=>{
  if(n===0x60){
   if(r.ah===4&&mem[r.si+23]===17){
    assert.equal(r.cx,342);assert.ok([2,3].includes(get('lanSlot')));
    const b=Buffer.from(mem.subarray(r.si,r.si+r.cx));
    assert.equal(checksum(b.subarray(14,34)),0);
    assert.deepEqual(b.subarray(6,12),mac);assert.deepEqual(b.subarray(70,76),mac);
    assert.equal(b.readUInt16BE(34),68);assert.equal(b.readUInt16BE(36),67);
    packets.push(b);r.flag(1,unplugged);return;
   }
   if(r.ah===4&&mem[r.si+23]===1){
    assert.equal(mem[r.si+34],0);pongs.push(u32('lanTicks'));r.flag(1,false);return;
   }
   if(r.ah===2){
    assert.equal(get('lanOwner'),1);assert.equal(get('lanSlot'),3);
    binds.push(u32('lanTicks'));r.ax=r.si===p('lanARP')?0x1201:0x1202;
    r.flag(1,busy);return;
   }
   if(r.ax===0x1ff){r.cx=0x100;r.al=1;r.flag(1,false);return}
   if(r.ah===6){mem.set(mac,r.di);r.cx=6;r.flag(1,false);return}
  }
  return old(n,r);
 };
 if(waiting){
  put('lanOwner',1);put('lanSlot',3);
  mem.set(guest.bytes.subarray(p('lanBuf'),p('lanBindEnd')),p('lanBuf'));
  ram.writeUInt32LE(0,0x180);
 }
 restart();
 return {...s,packets,binds,pongs,ticks,last,receive,deliver,request,assign,untilRenew,restart,u32,v4,observe,
  install(){
   ram.writeUInt32LE(0xf0001180,0x180);ram.set(Buffer.from('PKT DRVR\0'),0xf1183);
  },busy:x=>{busy=x},disconnect:x=>{unplugged=x}};
}
{
 const w=watch({waiting:true});
 w.start();w.until('READY');w.until('screen');w.until('K0');w.ticks(30);
 const session=w.getWord('skSession');
 assert.equal(w.get('lanOwner'),1);assert.equal(w.get('vwApproved'),1);assert.equal(w.binds.length,0);
 w.install();w.busy(true);w.ticks(40);
 assert.ok(w.binds.length>=2&&w.binds.length<=3);
 assert.equal(w.binds[1]-w.binds[0],18);
 w.busy(false);w.disconnect(true);w.ticks(210);
 assert.equal(w.get('lanOwner'),2);assert.ok(w.packets.length>=3);
 assert.notEqual(w.last().readUInt32LE(46),w.packets[0].readUInt32LE(46));
 w.disconnect(false);w.assign();
 assert.equal(w.get('skLive'),1);assert.equal(w.getWord('skSession'),session);
 w.untilRenew(3);w.deliver(5,{dest:ip});assert.equal(w.get('leasePhase'),1);
 w.untilRenew(3);w.untilRenew(5);w.ticks(28);
 assert.equal(w.get('leaseState'),2);assert.equal(w.last()[284],1);assert.equal(w.u32('lanIP'),0);
 assert.equal(w.get('vwApproved'),1);assert.equal(w.getWord('skSession'),session);
 w.assign();w.untilRenew(3);w.deliver(6);assert.equal(w.get('leaseState'),2);assert.equal(w.u32('lanIP'),0);
 assert.equal(w.get('skLive'),1);assert.equal(w.get('vwApproved'),1);
 w.assign();w.ram.writeUInt32LE(0xe0000123,0x180);w.ticks();
 assert.equal(w.get('lanOwner'),3);assert.equal(w.get('skLive'),1);
 const attempts=w.binds.length;w.install();w.ticks(40);
 assert.equal(w.get('lanOwner'),3);assert.equal(w.binds.length,attempts);
 w.input([109,50]);w.until('A0');assert.equal(w.v.stats.keyStores.length,1);
 console.log('Serial grant survives a missing or busy packet driver, failed DHCP, renewal, expiry, NAK and a replaced packet vector.');
}
{
 const w=watch();w.ticks();w.assign();
 const tick=w.u32('leaseTick');
 const old=Buffer.from(w.last());
 const t1=w.untilRenew(3);
 assert.equal((w.u32('leaseSent')-tick)>>>0,108);
 assert.deepEqual(t1.subarray(0,6),gateway);assert.deepEqual(t1.subarray(30,34),server);
 for(const mutation of [b=>{b[46]^=1},b=>{b[70]^=1},b=>{b[24]^=1},b=>{b[41]^=1}]){
  const b=serverReply(t1,5,{dest:ip});mutation(b);w.receive(b);
 }
 for(const options of [{address:alternate},{serverIP:alternate},{dest:alternate},{seconds:1},{network:Buffer.from([254,0,255,0])}])w.deliver(5,options);
 w.deliver(5,{},old);w.deliver(6,{serverIP:alternate});
 assert.equal(w.u32('leaseTick'),tick);assert.equal(w.get('leasePhase'),3);
 const t2=w.untilRenew(5);
 assert.equal((w.u32('leaseSent')-tick)>>>0,189);
 assert.notEqual(t1.readUInt32LE(46),t2.readUInt32LE(46));
 w.deliver(5,{},t1);assert.equal(w.get('leasePhase'),5);
 w.deliver(5,{serverIP:alternate,hardware:altmac},t2);assert.equal(w.get('leasePhase'),1);
 const next=w.untilRenew(3);
 assert.deepEqual(next.subarray(0,6),altmac);assert.deepEqual(next.subarray(30,34),alternate);
 w.restart();w.ticks();w.deliver(5,{},next);
 assert.equal(w.get('leaseState'),2);assert.equal(w.u32('lanIP'),0);
 console.log('T1 unicast and T2 broadcast verified. Invalid, stale and mismatched replies leave the active lease unchanged.');
}
{
 const w=watch();w.ticks();w.assign({seconds:20});w.observe();
 const r=w.v.approve();assert.ok(r.payload.length);assert.equal(w.get('vwApproved'),1);
 const id=w.getWord('tcpNonce');w.untilRenew(3);w.deliver(5,{dest:ip,seconds:20});
 assert.equal(w.get('leasePhase'),1);assert.equal(w.get('vwApproved'),1);
 assert.equal(w.getWord('tcpNonce'),id);assert.ok(w.get('tcpState')>0);
 w.untilRenew(3);w.deliver(6);
 assert.equal(w.get('leaseState'),2);assert.equal(w.get('vwApproved'),0);
 assert.equal(w.get('tcpState'),0);assert.equal(w.u32('lanIP'),0);
 console.log('Approved LAN session survives a verified renewal and closes on a matching DHCPNAK.');
}
{
 const w=watch();
 w.f.elapse(0xfffffff0);w.ticks();w.assign({seconds:65535});
 assert.equal(w.u32('leaseLimit'),65535*18);assert.equal(w.u32('leaseNext'),65535*9);
 w.f.elapse(65535*9-2);w.ticks();assert.equal(w.get('leasePhase'),3);
 w.ticks(73);w.deliver(5,{seconds:4});assert.equal(w.get('leasePhase'),3);
 w.f.elapse(65535*9);w.ticks();assert.equal(w.get('leaseState'),2);
 assert.equal(w.u32('lanIP'),0);
 console.log('Long grants, timer wrap, delayed ACK and hard expiry checked with 32-bit simulated time.');
}
{
 const w=watch();w.ticks();w.assign();w.ticks(106);
 const b=Buffer.alloc(60);
 b.set(mac);b.set(gateway,6);b.writeUInt16BE(0x800,12);
 b[14]=0x45;b.writeUInt16BE(28,16);b[22]=64;b[23]=1;
 b.set(server,26);b.set(ip,30);b.writeUInt16BE(checksum(b.subarray(14,34)),24);
 b[34]=8;b.writeUInt16BE(checksum(b.subarray(34,42)),36);
 w.receive(b);assert.equal(w.get('leasePhase'),2);assert.equal(w.pongs.length,1);
 w.receive(b);assert.equal(w.get('leasePhase'),3);assert.equal(w.pongs.length,1);
 w.deliver(5,{dest:ip});assert.equal(w.get('leasePhase'),1);
 w.receive(b);assert.equal(w.pongs.length,2);
 console.log('A continuous stream of replies cannot starve DHCP. The driver emits at most one packet per visit.');
}
