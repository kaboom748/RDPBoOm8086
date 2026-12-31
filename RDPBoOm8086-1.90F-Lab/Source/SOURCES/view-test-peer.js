'use strict';
// Offline peer shared by the active viewer tests. Legacy fixtures retain
// one record per fragment. Full 1.52 can pack records and the footer.
const assert=require('node:assert/strict');
const fixture=require('./view-fixture');
const reference=process.argv.includes('--reference151');
const fullOnly=reference||process.argv.includes('--full151')||process.argv.includes('--full152')||process.argv.includes('--full153')||process.argv.includes('--full154')||process.argv.includes('--full155')||process.argv.includes('--full170');
const prior=reference?require('./source/assemble')('%include "VIEW151.ASM"'):undefined;
function viewFixture(opt){
  return fixture.viewFixture(prior?{...opt,guest:prior}:opt);
}

// Require one complete WS binary fragment per TCP segment. Validate each
// row boundary before the regular stream parser checks frame order and CRC.
function fragment(r,first){
  assert.ok(r,'Missing viewer segment');
  assert.equal(r.flags,0x18);
  const p=r.payload,final=!!(p[0]&128);
  assert.equal(p[0]&127,first?2:0);
  assert.ok(p.length>=2&&p[1]<=126);
  const prefix=p[1]===126?4:2;
  const data=p.subarray(prefix);
  assert.equal(data.length,prefix===2?p[1]:p.readUInt16BE(2));
  if(prefix===4)assert.ok(data.length>=126);
  const end=data.length-(final?4:0);
  let at=first?20:0;
  assert.ok(final||at<end,'No row in non-final fragment');
  while(at<end){
    assert.ok(at+2<=end&&data[at]<60);
    const cells=data[at+1];
    assert.ok(cells>=1&&cells<=80);
    at+=2+2*cells;
  }
  assert.equal(at,end,'Row crosses a fragment boundary');
  if(final)assert.equal(data[end],255);
  return {data,final};
}
function collect(v,initial,leaveFinal=false){
  const parts=[];let r=initial;
  for(let i=0;i<2*v.rows+12;i++){
    if(!r){r=v.f.tick();continue}
    const {data,final}=fragment(r,!parts.length);
    parts.push(data);
    if(final&&leaveFinal)return r;
    r=v.ack(r);
    if(final){
      assert.equal(r,undefined);
      assert.equal(v.get('txState'),0);
      return Uint8Array.from(Buffer.concat(parts));
    }
  }
  assert.fail('No completed text message');
}
module.exports={...fixture,viewFixture,fragment,collect,reference,fullOnly};
