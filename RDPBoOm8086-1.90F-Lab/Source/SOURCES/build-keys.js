'use strict';
// Build an uninstalled guest from the 1.34 SYS plus the pulse and key modules.
// The HTML runs the keyboard and ordered-event guard at linked guest offsets.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const asm=require('./source/assemble');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
const target=path.join(__dirname,'..','RDPBoOm8086-Keys137.html');
function build(withPointer=false,withText=false,lean=false,stream=false,net=false){
 if(net)assert.ok(stream);
 if(stream)assert.ok(withText);
 if(lean)assert.ok(withText);
 const src=read('source/RDPBOOM.ASM'),sys=asm(src);
 const modules=['PULSE','KEYS','KEYGATE'];
 if(withPointer)modules.push('POINTER');
 if(withText){assert.ok(withPointer);modules.push('DELTA')}
 const lan=read('source/LAN.INC').replace(/^webEnd:/m,modules.map(s=>'%include "'+s+'.INC"\n').join('')+'webEnd:');
 const guest=asm(withText?(net?'%define NET142\n':'')+(stream?'%define STREAM141\n':'')+read(lean?'source/LEAN.ASM':'source/SMALL.ASM'):src.replace('%include "LAN.INC"',()=>lan));
 const at=name=>{const p=guest.symbols.get(name);assert.ok(Number.isInteger(p),name);return p};
 const dos=raw=>Math.ceil(raw/16)*16+16;
 const from=at('kbStep'),end=at('kbEnd'),state=at('kbMode'),stop=at('kbStateEnd');
 const size=end-from,raw=at('tcpStore')+1536+768;
 const base=dos(sys.symbols.get('tcpStore')+1536+768);
 assert.equal(base,13872);
 assert.equal(at('tcpStore'),at(stream?'txEnd':withText?'tdEnd':withPointer?'msEnd':'kgEnd'));assert.equal(end,at('kgStart'));assert.equal(at('pulseEnd'),from);
 assert.equal(at('kbFlags'),state+1);assert.equal(at('kbNumber'),state+2);
 assert.equal(at('kbConsumed'),state+3);assert.equal(at('kbHeld'),state+4);
 assert.equal(stop-state,36);
 assert.equal(end-from,asm('%include "KEYS.INC"').bytes.length);
 assert.ok(size<=1024 && dos(raw)<=16384 && guest.bytes.length<=16384,
   '16 KiB budget exceeded. Resident '+dos(raw)+', image '+guest.bytes.length);
 assert.deepEqual(sys.bytes,fs.readFileSync(path.join(__dirname,'../DOS/RDPBOOM.SYS')));
 const layout={from,end,state,stop,size,base,raw,dos:dos(raw),keyboard:dos(end+2304),guard:at('kgEnd')-end,pulse:dos(from+2304),file:guest.bytes.length};
 Object.assign(layout,{first:at('kgStart'),pause:at('kgPause'),resume:at('kgResume'),
  close:at('kgStop'),input:at('kgEvent'),epoch:at('kgEpoch'),limit:at('kgEnd')});
 if(withPointer){
   assert.equal(at('msPause'),at('kgEnd'));assert.equal(at('msEnd')-at('msData'),20);
   assert.equal(at('msOwner'),at('msSeen')+1);
   assert.equal(at('msRows'),at('msCols')+1);
   layout.pointer=at('msEnd')-at('kgEnd');
   for(const key of ['Pause','Stop','Release','Key','Init','Remote','Local','Tick','Beat','Data','Cell','Owner','Buttons','Physical','WaitUp','Life','End'])
     layout['ms'+key]=at('ms'+key);
 }
 if(withText){
   assert.equal(at('pingEnd')-at('lanBuf'),1516);
   for(const n of ['lanBuf','pingEnd','leaseEnd','pulseLast','msData','tdSource','tdSaved','tcpStore'])
     assert.equal(at(n)&1,0,'Unaligned '+n);
   assert.ok(at('leaseEnd')-at('pingEnd')>=768);
   assert.ok(at('lanBindEnd')<=at('pingEnd'));
   layout.staticDos=dos(raw-768);
   layout.dhcp=dos(at('leaseEnd')+768);
   layout.staticIP=dos(at('pingEnd')+768);
   layout.log=lean?null:dos(at('residentLogEnd'));
   layout.serial=dos(at('residentEnd'));
   layout.high=dos(at('residentHighEnd'));
   layout.lean=lean;
   assert.equal(at('toneOwn'),at('toneBusy')+1);
   assert.equal(at('popAudio'),at('popArmed')+1);
   assert.equal(at('pulseEnd')-at('pulseStep'),265);
   assert.equal(at('tdBegin'),at('msEnd'));
   layout.delta=at('tdEnd')-at('msEnd');
   for(const key of ['tdBegin','tdStep','tdAck','tdTrim','tdCancel','tdClose','tdSource','tdAccess','tdSaved','tdRow','tdState','tdFull','tdEnd','tcpStore','idleLock','umMode','tcpState'])
     layout[key]=at(key);
 }
 if(stream){
   for(const k of ['txStart','txStep','txAck','txAbort','txCommit','txClose','txState','txHead','txId','txTail','txPair','txEnd','crcNext','crcEnd'])layout[k]=at(k);
   assert.equal(layout.txStart,layout.tdEnd);
   assert.equal(layout.txPair+2,layout.tcpStore);
   for(const label of ['wire','modeWire',...(net?[]:['txHead']),...(lean?[]:['logWire'])])
     assert.ok(at(label)<layout.txTail);
   assert.ok(layout.txPair>layout.txTail);
   assert.equal(layout.txState+(net?14:4),layout.txHead);
   assert.equal(at(net?'ntCursor':'txCursor')+2,layout.txHead+20);
   assert.ok(at('crcEnd')<=at('residentEnd'));
   layout.crc=Array.from(guest.bytes.subarray(layout.crcNext,layout.crcEnd));
   layout.stream=layout.txEnd-layout.txStart;
 }
 if(net){
   assert.ok(at('tempMsg')>=at('lanBuf')+150 && at('tempEnd')<=at('lanBuf')+278);
   assert.equal(at('tempEnd')-at('tempMsg'),25);
   assert.ok(at('initTextEnd')<=at('pingEnd'));
   assert.equal(raw,guest.bytes.length);
   assert.equal(at('txHead'),at('ntFirst'));
   assert.equal(at('txCursor'),at('txLast')+2);
   assert.equal(at('txTail')+4,at('ntPrefix'));
   assert.equal(at('ntPrefix')+24,at('txPair'));
   assert.equal(at('ntPrefix')+4,at('ntFirst'));
   assert.equal(at('ntFirst')+20,at('txPair'));
   assert.ok(at('ntStart')<at('pulseStep'));
 }
 return {guest,layout,bytes:guest.bytes.subarray(from,layout.txEnd||layout.tdEnd||layout.msEnd||layout.limit)};
}
function cpuSource(){
 const cpu=read('../lab/cpu.js').replace('Buffer.alloc(1<<20)','new Uint8Array(1<<20)')
  .replace('this.mem.writeUInt16LE(0x1000+n*4,n*4);','this.wr(n*4,0x1000+n*4);')
  .replace('this.mem.writeUInt16LE(0xf000,n*4+2);','this.wr(n*4+2,0xf000);')
  .replace('module.exports={CPU};','');
 assert.ok(!/Buffer\.|writeUInt16LE|module\.exports/.test(cpu));
 return cpu;
}
function page(){
 const {layout,bytes}=build();
 const code=[cpuSource(),'const layout='+JSON.stringify(layout)+';',
  'const image=Uint8Array.from(atob("'+bytes.toString('base64')+'"),ch=>ch.charCodeAt(0));',
  read('keys-vm.js'),read('keys-ui.js')].join('\n');
 return read('keys.html').replace('/*BUNDLE*/',()=>code).replace(/\r\n/g,'\n');
}
module.exports={build,page,target,cpuSource};
if(require.main===module){
 const html=page();
 if(process.argv[2]==='--check')assert.equal(fs.readFileSync(target,'utf8'),html,'Rebuild the keyboard lab');
 else if(process.argv.length===2)fs.writeFileSync(target,html);
 else throw Error('Expected --check or no arguments');
 console.log('Keyboard lab 1.37',build().layout);
}
