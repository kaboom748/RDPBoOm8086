'use strict';
// 8086 functional simulation only: no host network, serial port or secrets.
// Reuse earlier actual test bodies while replacing their guest with 1.81.
const assert=require('node:assert/strict'),fs=require('node:fs');
const path=require('node:path'),Module=require('node:module');
const built=require('./build-view181').build(),guest=built.guest;
function replaceOne(s,a,b){assert.equal(s.split(a).length,2,'Missing/duplicate marker '+a);return s.replace(a,b)}
function execute(name,source){
 const file=path.join(__dirname,name),m=new Module(file,module);m.filename=file;m.paths=module.paths;
 m._compile(source,file);return m.exports;
}
{
 let s=fs.readFileSync(path.join(__dirname,'test-torture-kvm170h.js'),'utf8');
 s=replaceOne(s,"const guest=require('./source/assemble')('%include \"VIEW170H.ASM\"');",
  'const guest=globalThis.__lan181Guest;');
 globalThis.__lan181Guest=guest;
 try{execute('lan181-torture-fixture.js',s)}finally{delete globalThis.__lan181Guest}
 console.log('1.81 LAN: earlier four-session KVM torture test passed.');
}
{
 let s=fs.readFileSync(path.join(__dirname,'test-key-video-arbitration-lab.js'),'utf8');
 s=replaceOne(s,"const builtJ=require('./build-view170j').build();",
  "const builtJ=require('./build-view181').build();");
 s=replaceOne(s,"assert.deepEqual(builtJ.image,fs.readFileSync(builtJ.file),'J on disk differs from linked source');",
  "assert.deepEqual(builtJ.image,builtJ.guest.bytes,'1.81 guest/image mismatch');");
 s=replaceOne(s,"assert.ok(next.bytes.includes(Buffer.from('1.70J LAB')));",
  "assert.ok(next.bytes.includes(Buffer.from('1.90F LAB')));");
 s=replaceOne(s,'Linked I and J match their disk images byte for byte.',
  'I matches disk; 1.81 guest equals the image assembled for this test.');
 s=replaceOne(s,'Linked J layout:', '1.81 candidate layout:');
 execute('lan181-arbiter-fixture.js',s);
 console.log('1.81 LAN: earlier 1.70J key/video arbitration tests passed.');
}
// Reuse actual 1.81 serial session setup, not a fabricated skLive state.
const setup=opts=>require('./skvm181-fixture').setup({...opts,allowNetwork:true,bootStack:process.argv.includes('--boot-stack')});
function checksum(buf){let x=0;for(let i=0;i<buf.length;i+=2)x+=buf[i]*256+(buf[i+1]||0);
 while(x>65535)x=(x&65535)+(x>>>16);return (~x)&65535}
{
 const s=setup({dual:true});s.start();s.until('READY');s.until('screen');s.until('K0');s.tick();
 const {f,p,mem,c}=s;assert.equal(s.get('skLive'),1);assert.equal(s.get('vwApproved'),1);
 // The serial fixture drives IRQ0 directly, outside tcp-fixture's stack
 // depth tracker. Account for its already-used bytes without disabling the
 // remaining bottom-of-stack canary.
 const stackTop=mem.readUInt16LE(p('lanStackTop'));
 for(let i=stackTop-768;i<stackTop;i++)if(mem[i]!==0xa7){f.observeStack(stackTop-i);break}
 const initialKeys=s.v.stats.keyStores.length,session=s.getWord('skSession'),viewer=s.get('vwState');
 const beforeReplies=f.replies.length;
 // SYN, including a complete synthetic IPv4/TCP checksum, is handed to
 // the real packet callback and scheduler while the serial viewer owns KVM.
 for(let i=0;i<8;i++){
  for(let a=stackTop-768;a<stackTop;a++)if(mem[a]!==0xa7){f.observeStack(stackTop-a);break}
  const response=f.send({flags:2,seq:0x10203040+i});
  assert.equal(response,undefined,'LAN SYN unexpectedly admitted');
  s.tick();
  assert.equal(s.get('lanSlot'),0,'LAN input not released');
  assert.equal(s.get('skLive'),1);assert.equal(s.getWord('skSession'),session);
  assert.equal(s.get('vwState'),viewer);assert.equal(s.get('vwApproved'),1);
 }
 assert.equal(f.replies.length,beforeReplies);assert.equal(s.v.stats.keyStores.length,initialKeys);
 // ICMP is captured from the simulated packet driver, separately from
 // the TCP-only capture helper in tcp-fixture.
 const packets=[],oldInterrupt=c.bios.interrupt;
 c.bios.interrupt=function(n,r){
  if(n===0x60&&r.ax===0x0400&&mem[r.si+23]===1){
   packets.push(Buffer.from(mem.subarray(r.si,r.si+r.cx)));r.flag(1,false);return;
  }
  return oldInterrupt(n,r);
 };
 const len=60,b=mem.subarray(p('lanBuf'),p('lanBuf')+len);
 assert.ok(f.receive(0,len));b.fill(0);b.set([2,14,96,1,8,9]);b.set([2,15,3,4,5,6],6);
 b.writeUInt16BE(0x800,12);b[14]=0x45;b.writeUInt16BE(28,16);b[22]=64;b[23]=1;
 b.set([192,0,2,93],26);b.set([192,0,2,92],30);b.writeUInt16BE(checksum(b.subarray(14,34)),24);
 b[34]=8;b[35]=0;b.writeUInt16BE(0x1234,38);b.writeUInt16BE(1,40);
 b.writeUInt16BE(checksum(b.subarray(34,42)),36);assert.ok(f.receive(1,len));
 for(let a=stackTop-768;a<stackTop;a++)if(mem[a]!==0xa7){f.observeStack(stackTop-a);break}
 f.call('ltPoll');
 if(!packets.length)s.tick();
 assert.equal(packets.length,1,'ICMP echo not answered during serial viewer');
 const reply=packets[0];assert.equal(reply[23],1);assert.equal(reply[34],0);
 assert.equal(checksum(reply.subarray(14,34)),0);assert.equal(checksum(reply.subarray(34,42)),0);
 assert.equal(reply.readUInt16BE(38),0x1234);assert.equal(reply.readUInt16BE(40),1);
 assert.equal(s.get('skLive'),1);assert.equal(s.getWord('skSession'),session);
 // The active serial connection must still deliver a keyboard response
 // after competing Ethernet requests and ICMP.
 s.input([109,50]);s.until('A0');assert.equal(s.v.stats.keyStores.length,initialKeys+1);
 assert.equal(s.get('skLive'),1);
 assert.match(s.command('SOFF'),/COM released/);assert.equal(s.get('skLive'),0);
 console.log('1.81 dual simulated: serial viewer rejects 8 LAN SYNs; ICMP echo and serial key remain functional.');
}
{
 const s=setup({dual:true});assert.match(s.command('SCOM'),/COM listening/);
 const ready=s.v.approve();assert.equal(s.get('skLive'),0);
 const lanState=s.get('tcpState'),vw=s.get('vwState'),originalSession=s.getWord('skSession');
 s.hello();
 for(let i=0;i<4;i++)s.tick({fg:false});
 assert.equal(s.get('skLive'),0,'Serial HELLO displaced LAN owner');
 assert.equal(s.get('tcpState'),lanState);assert.equal(s.get('vwState'),vw);
 assert.equal(s.getWord('skSession'),originalSession);
 assert.deepEqual(s.replies,[],'Serial peer should not receive a viewer reply');
 assert.ok(ready.payload.length);assert.equal(s.get('vwApproved'),1);
 console.log('1.81 dual simulated: serial HELLO is rejected while LAN viewer owns KVM.');
}
