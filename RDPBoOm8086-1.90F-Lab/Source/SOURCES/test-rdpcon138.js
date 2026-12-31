'use strict';
// 8086 DOS foreground exercise with a private, polled UART model.
// Does not touch real I/O or change any host settings.
const assert=require('node:assert/strict');
const {CPU}=require('../lab/cpu');
const ports=[0x3f8,0x2f8,0x3e8,0x2e8];
const divisors=[12,6,3,2,1];
function serialPeer(cpu,options,reply){
 const port=options.port??1,base=ports[port-1],divisor=options.divisor??12;
 const initial={lcr:options.lcr??0x1b,dll:9,dlm:1,ier:options.ier??0};
 const state={...initial};
 const rx=[],frames=[];
 let tx='',reads=0,writes=0;
 cpu.mem.writeUInt16LE(base,0x400+2*(port-1));
 cpu.bios.input=p=>{
  switch(p-base){
   case 0:
    if(state.lcr&128)return state.dll;
    assert.ok(rx.length,'UART read without data');reads++;return rx.shift();
   case 1:return state.lcr&128?state.dlm:state.ier;
   case 3:return state.lcr;
   case 5:return 0x60|(rx.length?1:0);
   default:assert.fail('Unexpected port read '+p.toString(16));
  }
 };
 cpu.bios.out=(p,v)=>{
  switch(p-base){
   case 0:
    if(state.lcr&128){state.dll=v;return}
    assert.equal(state.lcr,3,'8N1');assert.equal(state.dll,divisor);
    assert.equal(state.dlm,0);writes++;tx+=String.fromCharCode(v);
    if(tx.endsWith('\r\n')){
     frames.push(tx);const ans=reply(tx,frames.length);
     if(ans)rx.push(...Buffer.from(ans,'ascii'));
     tx='';
    }
    return;
   case 1:assert.ok(state.lcr&128,'UART IRQ write');state.dlm=v;return;
   case 3:state.lcr=v;return;
   default:assert.fail('Unexpected port write '+p.toString(16));
  }
 };
 function finish(){
  assert.deepEqual(state,initial,'Line control and divisor not restored');
  assert.equal(tx,'','Incomplete UART frame');
  return {frames,reads,writes};
 }
 return {finish};
}
module.exports={serialPeer};
if(require.main===module){
 const fs=require('node:fs'),{build,destination}=require('./build-rdpcon138');
 const app=build(),prior=require('./build-rdpcon136').build();
 assert.deepEqual(fs.readFileSync(destination),app.out);
 assert.equal(app.out.readUInt16LE(40),138);
 assert.ok(app.image.includes(Buffer.from('Direct UART')));
 // Only the two immediate versions and three version labels change.
 assert.equal(app.out.length,prior.out.length);
 const diffs=Array.from(app.out.keys()).filter(i=>app.out[i]!==prior.out[i]);
 assert.deepEqual(diffs.map(i=>[i,prior.out[i],app.out[i]]),[
  [40,136,138],[7420,54,56],[13635,54,56],[19857,136,138],[20587,54,56]
 ]);
 const at=k=>{assert.ok(app.symbols.has(k),k);return app.symbols.get(k)};
 const raw=Buffer.from(Array.from({length:128},(_,i)=>(i*71+177)&255));
 function checked(body){
  let c=0xffff;for(const b of Buffer.from(body,'ascii')){c^=b;for(let n=0;n<8;n++)c=c&1?(c>>>1)^0xa001:c>>>1}
  return body+'*'+c.toString(16).toUpperCase().padStart(4,'0')+'\r\n';
 }
 function test(o){
  const seg=0x2400,stack=app.out.readUInt16LE(16),port=o.port??1,divisor=o.divisor??12;
  let text='',t=5940;
  const cpu=new CPU({interrupt(n,c){
   if(n===0x10){if(c.ah===14)text+=String.fromCharCode(c.al);else assert.equal(c.ah,2);return}
   if(n===0x11){c.ax=0x0800;return}
   if(n===0x16){assert.equal(c.ah,1);c.flag(64,true);return}
   if(n===0x21&&c.ah===0x2c){t=(t+100)%6000;c.dh=Math.floor(t/100);c.dl=t%100;return}
   assert.fail('Unexpected interrupt '+n.toString(16));
  }});
  const peer=serialPeer(cpu,o,(frame,attempt)=>{
   const type=o.sending?'S':'R',hex=raw.toString('hex').toUpperCase();
   assert.equal(frame,checked('@XF10|'+type+'0007:'+(o.sending?hex:'')));
   if(o.noReply)return;
   const number=o.wrongFirst&&attempt===1?'0008':'0007';
   let r=checked('@XA10|'+type+number+':'+(o.sending?'':hex));
   if(o.corruptFirst&&attempt===1)r=r.replace('*','#');
   return r;
  });
  cpu.cs=cpu.ds=cpu.es=cpu.ss=seg;cpu.sp=stack;
  const m=cpu.mem.subarray(seg*16,seg*16+65536);app.image.copy(m);
  const call=name=>{
   cpu.ip=at(name);cpu.push(0xffff);
   while(cpu.ip!==0xffff){if(cpu.steps>3000000)assert.fail('CPU timeout '+cpu.state);cpu.step()}
   assert.equal(cpu.sp,stack);assert.equal(cpu.ds,seg);assert.equal(cpu.es,seg);
   return cpu.flags&1;
  };
  m[at('cmd')]=5;m.writeUInt16LE(port,at('uart'));m[at('snapCom')]=port;
  m[at('serialMode')]=divisor*2+1;
  call('choosePort');assert.equal(m.readUInt16LE(at('serialBase')),ports[port-1]);
  call('uiPorts');assert.ok(text.includes('Selected         COM'+port),text);
  assert.ok(text.includes('Baud rate        '+(115200/divisor)),text);
  assert.ok(text.includes('Serial access    Direct UART'),text);
  m[at('cmd')]=8;m[at('xfType')]=o.sending?83:82;m.writeUInt16LE(7,at('xfBlock'));
  if(o.sending){raw.copy(m,at('xfData'));m.writeUInt16LE(128,at('xfSize'))}
  const error=call('xfBlockIO'),r=peer.finish();
  assert.equal(m.readUInt16LE(at('serialAddr')),0);
  assert.equal(m.readUInt32LE(at('sentBytes')),r.writes);
  assert.equal(m.readUInt32LE(at('gotBytes')),r.reads);
  if(o.ier||o.lcr||o.noReply){
   assert.equal(error,1);assert.equal(r.frames.length,o.noReply?12:0);return;
  }
  assert.equal(error,0);assert.equal(r.frames.length,(o.wrongFirst||o.corruptFirst)?2:1);
  if(!o.sending){assert.equal(m.readUInt16LE(at('xfReplySize')),128);assert.deepEqual(m.subarray(at('xfData'),at('xfData')+128),raw)}
 }
 for(const divisor of divisors)for(const port of [1,2,3,4])for(const sending of [true,false])test({port,divisor,sending});
 for(const o of [{wrongFirst:true},{corruptFirst:true},{noReply:true},{ier:1},{lcr:0x80},{lcr:0x40}])test(o);
 // Exercise the serial /MAJ path as a separate receiver with no LAN.
 // The invalid synthetic package must be rejected before any file call.
 {
  const payload=Buffer.alloc(33072);for(let i=0;i<payload.length;i++)payload[i]=(i*91+17)&255;
  const seg=0x2400,stack=app.out.readUInt16LE(16);
  let block=0,announced=false,done=false,output='';
  const cpu=new CPU({interrupt(n,c){
   if(n===0x16){assert.equal(c.ah,1);c.flag(64,true);return}
   assert.equal(n,0x21,'Unexpected interrupt');
   if(c.ah===0x4a){c.flag(1,false);return}
   assert.equal(c.ah,9,'Unexpected DOS call in invalid /MAJ');
   const a=(c.ds<<4)+c.dx,z=c.mem.indexOf(36,a);
   assert.ok(z>=a&&z<a+200);output+=c.mem.toString('ascii',a,z);
  }});
  const peer=serialPeer(cpu,{},frame=>{
   const type=frame[6],number=block.toString(16).toUpperCase().padStart(4,'0');
   assert.equal(frame,checked('@XF10|'+type+number+':'));
   let bytes;
   if(type==='I'){
    assert.equal(announced,false);announced=true;
    bytes=Buffer.alloc(4);bytes.writeUInt32LE(payload.length);
   }else if(type==='R'){
    assert.ok(announced);bytes=payload.subarray(block*128,(block+1)*128);
    if(bytes.length)block++;
   }else{
    assert.equal(type,'D');assert.equal(block,Math.ceil(payload.length/128));
    done=true;return
   }
   return checked('@XA10|'+type+number+':'+bytes.toString('hex').toUpperCase());
  });
  cpu.cs=cpu.ds=cpu.ss=cpu.es=seg;cpu.sp=stack;
  const m=cpu.mem.subarray(seg*16,seg*16+65536);m.fill(0xaa);app.image.copy(m);
  m[at('cmd')]=9;m.writeUInt16LE(1,at('uart'));m.writeUInt16LE(seg-16,at('psp'));
  cpu.ip=at('choosePort');cpu.push(0xffff);cpu.push(at('upMain'));
  while(cpu.ip!==0xffff){if(cpu.steps>60000000)assert.fail('Serial /MAJ timeout '+cpu.state);cpu.step()}
  assert.equal(cpu.sp,stack);assert.ok(done);assert.match(output,/Update rejected/);
  const base=m.readUInt16LE(at('upBuf'));
  assert.equal(m.readUInt16LE(at('upTotal')),payload.length);
  assert.deepEqual(m.subarray(base,base+payload.length),payload);
  assert.ok(m.subarray(base+payload.length).every(b=>b===0xaa));peer.finish();
 }
 console.log('RDPCON 1.38 matches 1.36 apart from version. COM1-4, five direct speeds, /MENU, /XFER, /MAJ, retry and line restoration passed.');
}
