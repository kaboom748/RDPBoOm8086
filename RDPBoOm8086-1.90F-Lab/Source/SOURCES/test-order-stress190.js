'use strict';
// Deliberate inversions, duplication and arbitrary read boundaries on the
// browser side. This is independent of VirtualHere's actual packetization.
const assert=require('node:assert/strict'),{serial181Codec,serial190Order}=require('./serial-console181');
const sid=0x855148c4,first=0xffff61a2,order=serial190Order(first,sid),codec=serial181Codec(sid);
let expected=first,accepted=0,duplicates=0,seed=0x89562768;
function rnd(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed}
const count=100000;
for(let base=0;base<count;base+=4){
 const frames=Array.from({length:4},(_,i)=>{
  const seq=(first+base+i)>>>0;
  return codec.pack(0x81,seq,Uint8Array.of(seq,seq>>>8,seq>>>16,seq>>>24));
 });
 for(let i=3;i>=1;i--){const j=rnd()%(i+1);[frames[i],frames[j]]=[frames[j],frames[i]]}
 frames.push(frames[rnd()%4]);
 for(const frame of frames){
   const cut=rnd()%(frame.length+1);
   for(const piece of [frame.slice(0,cut),frame.slice(cut)]){
     for(const rec of codec.push(piece)){
       for(const item of order.accept(rec)){
        if(item.duplicate){duplicates++;continue}
        assert.equal(item.env.seq,expected);assert.equal(Buffer.from(item.env.payload).readUInt32LE(),expected);
        expected=(expected+1)>>>0;accepted++;
       }
     }
   }
 }
}
assert.equal(accepted,count);assert.equal(duplicates,25000);
console.log('Ordering stress, synthetic browser: '+accepted+' in order, '+duplicates+' duplicates, one 32-bit rollover.');
