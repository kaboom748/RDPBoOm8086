'use strict';
// Synthetic 512-byte transfer and updater format tests. No installation.
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),Module=require('module');
const {createHash}=require('node:crypto');
function use(file,convert) {const f=path.join(__dirname,file),m=new Module(f,module);m.filename=f;m.paths=module.paths;m._compile(convert(fs.readFileSync(f,'utf8')),f);return m.exports;}
const {transport}=use('test-view-update152.js',s=>s.replace('image.bytes.length<=16384','image.bytes.length<=32768'));
const {check,envelope,next}=use('test-rdpcon133.js',s=>s.slice(0,s.indexOf('for(const n of [1023,1024')).replace("  invoke('upMain',at('upReady'));","  if(app.symbols.has('initWork139'))invoke('initWork139');\n  invoke('upMain',at('upReady'));")+'\nmodule.exports={check,envelope,next};\n');
// Frozen 1.90C, 1.90D and 1.37 guests. These offsets were exported from their
// release assembler maps. Verify the whole image before using any label.
function release(file,digest,map){
 const bytes=fs.readFileSync(path.join(__dirname,'dist',file));
 assert.equal(createHash('sha256').update(bytes).digest('hex'),digest,file+' differs from the installed image');
 return {bytes,symbols:new Map(Object.entries(map))};
}
const c=release('SYS190C.SYS','b814c99c719c7fab26b1840f1c76818f102be193501fe2caaa73684b6f1a3f37',{
 clockOnly:2246, tcpStore:27466, lanBuf:4682, leaseEnd:7352,
 pingEnd:6198, lanCall:3775, ovWorkspace:21037, lanIP:1603,
 lanMAC:1636, lanOwner:437, lanWeb:1634, idleLock:1662,
 lanSlot:1664, residentCount:429, lanStackTop:1671, driverSeg:427,
 tcpNonce:13847, lanTicks:1674, lanHandleIP:1648, packetTable:1609,
 packetEntry:1607, lanVector:1650, lanIdle:2764, idleOld:1658,
 popLoop:16117, popFeedback:16291, wsKeyText:14864, lanReceive:3786,
 lanPump:2337, tcpState:13839, vwState:22789, tdAccess:27423,
 txState:27432, umIO:15545, umMode:13879, leaseState:1635,
 leaseTick:6198, leaseLimit:6202
});
const d=release('SYS190D.SYS','661bd8585dfc80f1bc87c1e24f95dee7180675ce8d3d2a0121ac9260cda3b787',{
 "clockOnly": 2446,
 "tcpStore": 28882,
 "lanBuf": 4906,
 "leaseEnd": 7576,
 "pingEnd": 6422,
 "lanCall": 4000,
 "ovWorkspace": 22491,
 "lanIP": 1803,
 "lanMAC": 1836,
 "lanOwner": 455,
 "lanWeb": 1834,
 "idleLock": 1862,
 "lanSlot": 1864,
 "residentCount": 447,
 "lanStackTop": 1871,
 "driverSeg": 445,
 "tcpNonce": 15301,
 "lanTicks": 1874,
 "lanHandleIP": 1848,
 "packetTable": 1809,
 "packetEntry": 1807,
 "lanVector": 1850,
 "lanIdle": 2982,
 "idleOld": 1858,
 "popLoop": 17571,
 "popFeedback": 17745,
 "wsKeyText": 16318,
 "lanReceive": 4011,
 "lanPump": 2537,
 "tcpState": 15293,
 "vwState": 24245,
 "tdAccess": 28839,
 "txState": 28848,
 "umIO": 16999,
 "umMode": 15333,
 "leaseState": 1835,
 "leaseTick": 6422,
 "leaseLimit": 6426
});
const e=release('SYS190E.SYS','f9ae3d12c4cdbd0b295bcdcaf8e1efddc3745e51296f16f7f2fee0d3323b0730',{
 "clockOnly": 2583,
 "tcpStore": 28364,
 "lanBuf": 4974,
 "leaseEnd": 7644,
 "pingEnd": 6490,
 "lanCall": 4068,
 "ovWorkspace": 22020,
 "lanIP": 1941,
 "lanMAC": 1974,
 "lanOwner": 445,
 "lanWeb": 1972,
 "idleLock": 2000,
 "lanSlot": 2002,
 "residentCount": 437,
 "lanStackTop": 2009,
 "driverSeg": 435,
 "tcpNonce": 14851,
 "lanTicks": 2012,
 "lanHandleIP": 1986,
 "packetTable": 1947,
 "packetEntry": 1945,
 "lanVector": 1988,
 "lanIdle": 3050,
 "idleOld": 1996,
 "popLoop": 17120,
 "popFeedback": 17294,
 "wsKeyText": 15867,
 "lanReceive": 4079,
 "lanPump": 2607,
 "tcpState": 14843,
 "vwState": 23756,
 "tdAccess": 28321,
 "txState": 28330,
 "umIO": 16548,
 "umMode": 14883,
 "leaseState": 1973,
 "leaseTick": 6490,
 "leaseLimit": 6494,
 "pfArena": 29052,
 "tcpEmit": 14325,
 "kvmStoreEnd": 29900,
 "idleStackTop": 1810
});
const exe=release('RDPCON137.EXE','0d683078f7fafeec3ae2588acdcdd68369b54ff89f4f3721138b795f17766973',{
 appEnd:30438,psp:30,upBuf:20211,upMain:19164,upReady:19205,ulReceive:23722,
 upValidate:19541,upSigned:19717,verifySignature:23269,upBaseHash:21406,upVersion:20205,
 upPath:20215,upSys:20267,upSize:20209,upBackNo:20297,upTemp:20217,upSysNew:20280,
 upExe:20243,upExeNew:20255,upImage:20213,upTotal:20207
});
const installed={out:exe.bytes,symbols:exe.symbols,image:exe.bytes.subarray(64,64+exe.symbols.get('appEnd'))};
const rb=require('./build-rdpcon135').build(),before=require('./build-rdpcon136').build();
const dcomp=require('./build-rdpcon138').build(),prior=require('./build-rdpcon139').build(),now=require('./build-rdpcon140').build(),v=require('./build-view181').build();
assert.equal(installed.out.readUInt16LE(40),137);
assert.equal(now.out.readUInt16LE(40),140);
assert.ok(v.image.includes(Buffer.from('1.90F LAB')));
const sysPacket=envelope(v.image,2,196),exePacket=envelope(now.out,1,140);
check(rb,envelope(before.out,1,136),true,{blocks:true});
check(before,envelope(before.out,1,136),false,{blocks:true});
for(const old of [rb,before,installed,dcomp,prior]){
 check(old,exePacket,true,{blocks:true});
 check(old,sysPacket,true,{blocks:true});
}
check(now,envelope(dcomp.out,1,138),false,{blocks:true});
check(now,envelope(prior.out,1,139),false,{blocks:true});
check(now,exePacket,false,{blocks:true});
check(now,envelope(installed.out,1,137),false,{blocks:true});
check(now,sysPacket,true,{blocks:true});
check(now,sysPacket,false,{blocks:true,badSig:true});
check(next,envelope(rb.out,1,135),true,{blocks:true});
check(next,sysPacket,false,{blocks:true});
console.log('Offline 1.38 / 1.39 -> 1.40 and 1.90D / E -> 1.90F: update format, size and invalid signature rejection passed.');
for(const file of ['build-view170i','build-view170j']){
 const old=require('./'+file).build().guest;
 assert.equal(transport(old,{bytes:rb.out},file+' => EXE 135'),Math.ceil((rb.out.length+304)/512));
 assert.equal(transport(old,{bytes:v.image},file+' => SYS 190F'),Math.ceil(sysPacket.length/512));
}
for(const [name,guest] of [['archived 1.90C',c],['installed 1.90D',d],['archived 1.90E',e],['candidate 1.90F',v.guest]]){
 assert.equal(transport(guest,{bytes:now.out},name+' => EXE 140'),Math.ceil(exePacket.length/512));
 assert.equal(transport(guest,{bytes:v.image},name+' => SYS 190F'),Math.ceil(sysPacket.length/512));
}
console.log('Receiver format and offline block delivery passed. Simulated only.');
