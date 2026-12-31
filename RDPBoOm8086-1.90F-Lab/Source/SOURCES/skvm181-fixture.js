'use strict';
// Exercise the real 8086 image, IRQ0/IRQ3/4, UART/PIC, foreground BIOS,
// message decoder, checksums and page validation. No real ports or network.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {viewFixture,key,ESC,F10}=require('./view-fixture');
const {serial181Codec,serial181Frames}=require('./serial-console181');
const reader=new Function(require('./net-runs').decoder+'\nreturn streamReceiver;')();
const {guest,file,image}=require('./build-view181').build(process.argv.includes('--com-only'));
assert.ok(fs.readFileSync(file).equals(image),'Rebuild 181 SYS');
function setup({dual=false,base=0x3f8,mode=3,page=0,rows=25,mss,keys,allowNetwork=false,at=false,seed=0xfff9,lineBudget,session=0,mouse={},bootStack=false,dhcp=false}={}){
 if(bootStack)assert.ok(dual,'The FULL /AUTO stack requires both transports');
 const v=viewFixture({guest,lean:false,foreground:true,fixed:!bootStack&&!dhcp,bootStack,mode,page,rows,mss,route:'text',keyStore:0,consentVideo:true,serialReceipts:true,keys,
   mouse:{type:4,x:320,y:96,maxX:639,maxY:199,...mouse}});
 const {f,get,ram,stats}=v,{mem,pos:p,cpu:c}=f;
 const seg=c.cs,orig=c.bios.interrupt,wire=require('./uart181-peer').attach(c,base);
 const codec=serial181Codec(session),frames=serial181Frames(),rt=reader(),replies=[],lines=[];
 let seq=seed,inSeq=(seed+1)>>>0,local=false,app=false,steps=0,acks=0;
 const put=(n,x)=>{mem[p(n)]=x},word=(n,x)=>mem.writeUInt16LE(x,p(n));
 const getWord=n=>mem.readUInt16LE(p(n));
 const vector=(n,off,s=seg)=>ram.writeUInt32LE((s*65536+off)>>>0,n*4);
 if(!dual){put('skOnly',1);put('lanOwner',0);put('lanSlot',3);word('residentCount',p('kvmRunEnd'))}
 word('serialBase',base);word('uart',base===0x3f8?1:2);put('serialMode',25);
 ram.set([0xcd,0x1c,0xcf],0xe0290);ram[0xe0230]=0xcf;
 mem.writeUInt32LE(0xe0000290,p('ltPrior'));mem.writeUInt32LE(0xe0000230,p('lanPriorTimer'));
 vector(8,p('csSafeTick'));vector(0x1c,p('lanTimer'));ram.writeUInt32LE(10,0x46c);
 if(at)put('pfAT',1);
 c.bios.interrupt=(n,r)=>{
   if(local&&n===0x10){if(r.ah===15){r.bh=page;r.ah=v.cols;r.al=mode;return}assert.equal(r.ah,14);lines.push(String.fromCharCode(r.al));return}
   if(n===0x16&&r.ss===0x5800&&app){r.flag(64,true);return}
   if(n===0x60&&!allowNetwork)assert.fail('Unexpected packet transmission in serial test');
   return orig(n,r);
 };
 function run(label){
   const budget=c.steps+3e6;
   while(c.cs!==0x3300||c.ip!==0x1610){
     assert.ok(c.steps<budget,'timeout '+label+' '+c.state);
     // MOV SS and the immediately following MOV SP form a stack switch.
     if(c.cs===seg&&ram[c.pc]===0x2e&&ram[c.pc+1]===0x8b&&ram[c.pc+2]===0x26){c.step();continue}
     if(c.ss===seg)assert.ok(c.sp>=getWord('lanStackTop')-768&&c.sp<=getWord('lanStackTop'),'private stack '+label);
     if(c.ss===0x5800)assert.ok(c.sp>=0x7e00&&c.sp<=0x8000,'caller stack');
     c.step();
   }
 }
 function irq(n){
   const saved=c.r.slice();
   c.ss=0x5800;c.sp=0x8000;c.flags=0xf202;c.ds=0x4400;c.es=0x4100;c.cs=0x3300;c.ip=0x1610;
   if(n===0x16){c.ah=0x11;app=true}
   const caller=c.r.slice();
   c.int(n);run('INT '+n.toString(16));
   if(n===8)assert.deepEqual(c.r,caller,'timer context');
   assert.equal(get('idleLock'),0);app=false;c.r.set(saved);
 }
 function command(name){
   const saved=c.r.slice();local=true;lines.length=0;
   word('nbyte',6);mem.write(name+'\r\n',p('plain'),'ascii');c.ds=c.es=c.cs=seg;c.ss=0x5800;c.sp=0x8000;c.flags=0xf202;
   c.ip=p('closeLocal');c.push(0x3300);c.push(0x1610);
   // closeLocal returns near, so use a temporary far return in unused INIT
   // scratch owned by this model, never in the actual installed image.
   const trampoline=p('lanBuf')+256,old=mem[trampoline];mem[trampoline]=0xcb;c.push(trampoline);
   put('driverBusy',1);run(name);put('driverBusy',0);mem[trampoline]=old;local=false;c.r.set(saved);
   return lines.join('');
 }
 function send(kind,number,payload=new Uint8Array()){wire.rx(codec.pack(kind,number,Uint8Array.from(payload)))}
 function hello(token=key,nextSeed=seed){seq=nextSeed;inSeq=(nextSeed+1)>>>0;send(1,nextSeed,Buffer.from(token))}
 function input(bytes){send(3,inSeq,bytes);inSeq=(inSeq+1)>>>0}
 function tick({fg=true,ack=true,timer=true,onTx}={}){
   ++steps;ram.writeUInt32LE(10+steps,0x46c);
   const n=f.elapse(1);if(timer){mem.writeUInt32LE((n-1)>>>0,p("lanTicks"));irq(8)}if(fg)irq(0x16);
   const raw=wire.tx(lineBudget);
   if(onTx){if(raw.length)onTx(new Uint8Array(raw));return}
   for(const env of codec.push(new Uint8Array(raw))){
     assert.ok([0x81,0x82,0x83].includes(env.kind));assert.equal(env.session,session);
     if(env.seq===((seq-1)>>>0)){if(ack)send(2,env.seq);continue}
     assert.equal(env.seq,seq);
     if(ack){send(2,seq);acks++}seq=(seq+1)>>>0;
     for(const msg of frames.push(env.payload,env.kind)){
       if(msg.close)continue;
       if(typeof msg.data==='string'){replies.push(msg.data);continue}
       const data=new Uint8Array(msg.data);if(data.length===6){replies.push('mouse');continue}
       if(data.length&1){assert.equal(data.at(-1),0);replies.push('cancel');continue}
       assert.ok(rt.push(data)&&rt.finish(),'RT CRC or baseline failed');replies.push('screen');
     }
   }
 }
 function until(msg,n=240,opts){
  const first=replies.length;
  for(let i=0;i<n;i++){tick(opts);if(replies.indexOf(msg,first)>=0)return}
  throw Error('Missing '+msg+' '+JSON.stringify({replies:replies.slice(-12),seq,acks,sk:get('skLive'),u:get('uFault'),tcp:get('tcpState'),vw:get('vwState'),pf:get('pfActive'),rk:get('rkMode'),tx:get('txState'),sl:get('slBusy'),lt:getWord('ltWhen'),now:getWord('lanTicks'),cmd:getWord('rkWord'),approved:get('vwApproved')}));
 }
 function start(){
   const result=command('SCOM');assert.match(result,/COM listening/);assert.equal(get('skArmed'),1);
   hello();until('WAIT');assert.equal(get('vwApproved'),0);assert.equal(stats.videoBytes,0);
 }
 function localKey(scan){
   const saved=c.r.slice();
   c.ss=0x5800;c.sp=0x8000;c.flags=0xf203;c.ds=0x4400;c.es=0x4100;c.cs=0x3300;c.ip=0x1610;
   c.ax=0x4f00|scan;f.pic.isr=2;c.int(0x15);run('local BIOS scan');
   assert.equal(c.flags&1,0,'BIOS scan not claimed');f.pic.isr=0;c.r.set(saved);
 }
 return {localKey,v,c,f,p,mem,wire,ram,rt,replies,put,word,get,getWord,command,send,hello,input,tick,until,start,seed};
}
module.exports={setup};
