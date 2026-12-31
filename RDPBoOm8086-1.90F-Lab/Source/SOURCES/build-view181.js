'use strict';
// Reproducible 8086 build, separate from every 1.70 release.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),assemble=require('./source/assemble');
const file=path.join(__dirname,'../VIEW190/FULL/RDPBOOM.SYS');
const compactFile=path.join(__dirname,'../VIEW190/COM/RDPBOOM.SYS');
function build(compact=false){
 const guest=assemble(compact?'%include "COM190.ASM"':'%include "VIEW181.ASM"'),image=guest.bytes;
 const at=k=>{const n=guest.symbols.get(k);assert.ok(Number.isInteger(n),k);return n};
 assert.equal(image.readUInt32LE(),0xffffffff);
 assert.equal(image.readUInt16LE(4),0xc800);
 assert.equal(image.toString('ascii',10,18),'RDPINFO ');
 assert.ok(image.includes(Buffer.from('1.90F LAB')));
 assert.ok(image.length<=32768,'RDPCON 1.34 SYS size limit');
 assert.ok(at('initCodeEnd')<=image.length);
 assert.ok(at('initTextEnd')<=at('pingEnd'));
 if(!compact){
   assert.ok(at('leaseEnd')-at('pingEnd')>=768);
   assert.ok(at('idleStackTop')-768>=at('serialReady'),'Private stack overlaps live code');
   assert.equal(at('idleStackTop')&1,0);
   for(const k of ['wire','wireEnd','fields','serialBase','frameCRC','serialReport','sendFrame','hexword','hexbyte','result','pendingKB','plain'])assert.ok(at(k)<at('serialReady'),k);
   assert.ok(at('tryIP')>=at('idleStackTop'));
 }
 assert.equal(at('driverBusy')%2,0);
 for(const [lo,hi] of [['driverBusy','idleLock'],['trMode','skBootWait'],['skArmed','skLive'],['vwState','vwStop'],['ntActive','tdAccess']])assert.equal(at(hi),at(lo)+1,hi);
 assert.equal(at('txEnd'),at('tcpStore'));
 for(const n of ['uISR','skVisit','skDeferred','skObserved','slPump','pfService','ovMerge','kaHold'])
  assert.ok(at(n)>=at('leaseEnd')&&at(n)<at('tcpStore'),n);
 for(const n of ['skOnly','skArmed','skLive','skBootWait'])assert.ok(at(n)<at('residentEnd'));
 const round=n=>Math.ceil(n/16)*16+16;
 const base=at('kvmRunEnd');
 const storeEnd=at('kvmStoreEnd');
 assert.equal(base-storeEnd,compact?0:256);
 if(!compact){
   assert.equal(at('apHook')+1,at('apResult'));
   assert.equal(at('uRxBuf'),storeEnd);
   assert.equal(at('uTxBuf'),storeEnd+128);
   assert.equal(at('uTxBuf')+128,base);
   assert.ok(at('skAutoDone')<storeEnd);
   assert.ok(base<=at('initCodeEnd'));
 }
 assert.equal(storeEnd-at('tcpStore'),compact?1280:1536);
 assert.equal(storeEnd-at('pfArena'),848);
 assert.ok(at('pfArena')>=at('tcpStore')+(compact?398:515));
 assert.equal(image.readUInt16LE(at('ovWorkspace')),at('pfArena'));
 assert.ok(!guest.symbols.has('ltTick'));
 assert.ok(at('pingEnd')-at('lanBuf')>=848,'standalone popup');
 if(compact){
   for(const n of ['benchIO','benchActive','packetTable','packetGet','localIP','wsReply','apApplyIO','processFrame','probeLAN','packetProbe','leaseClock','tcpIn','tcpEmit','selectPacket'])assert.ok(!guest.symbols.has(n),n);
   assert.equal(at('leaseEnd'),at('pingEnd'));
   assert.equal(at('uRxBuf'),at('lanBuf'));
   assert.equal(at('uTxBuf'),at('uRxBuf')+128);
   assert.ok(at('uTxBuf')+128<=at('leaseEnd')-768,'COM rings and stack must be disjoint');
   assert.ok(!guest.symbols.has('fvOptions'));
 }
 return {guest,image,file:compact?compactFile:file,layout:{file:image.length,serial:round(base),...compact?{}:{static:round(base),dhcp:round(base+768),switchable:round(base),switchableLog:round(base+768)}}};
}
module.exports={build,file};
if(require.main===module){
 const args=process.argv.slice(2);assert.ok(!args.length||(args.length===1&&args[0]==='--check'));
 for(const compact of [false,true]){
 const {image,layout,file}=build(compact);
 if(args.length)assert.deepEqual(fs.readFileSync(file),image,'Stale 1.90 binary');
 else {fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,image)}
 console.log(compact?'COM 1.90F candidate':'Full 1.90F candidate',JSON.stringify(layout),createHash('sha256').update(image).digest('hex'));
}
}
