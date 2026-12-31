'use strict';
// Functional 8086 UART/PIC model only. No real COM, serial device or network.
const assert=require('node:assert/strict');
const {CPU}=require('../lab/cpu');
const assemble=require('./source/assemble');
const guest=assemble('cpu 8086\nbits 16\norg 0\nserialBase:\n dw 0\nserialMode:\n db 0\n%include "UART181.INC"');
console.log('UART181 experiment assembled:',guest.bytes.length,'bytes');
const p=n=>{assert.ok(guest.symbols.has(n),n);return guest.symbols.get(n)};
function setup(base=0x3f8,options={}){
 const u={base,lcr:options.lcr??3,ier:options.ier??0,mcr:options.mcr??0,dll:12,dlm:0,
  pic:options.pic??255,rx:[],tx:[],errors:0,ready:true,txPending:false,eoi:0,writes:[],stuck:false};
 const input=(port)=>{
  if(port===0x21)return u.pic;
  assert.ok(port>=base&&port<=base+7,'unexpected IN '+port.toString(16));
  switch(port-base){
   case 0:return u.lcr&128?u.dll:(u.rx.shift()??0);
   case 1:return u.lcr&128?u.dlm:u.ier;
   case 2:{if(u.stuck)return 4;if((u.ier&4)&&u.errors)return 6;if((u.ier&1)&&u.rx.length)return 4;
    if((u.ier&2)&&u.txPending){u.txPending=false;
     if(u.injectOnTxIir!==undefined){u.rx.push(u.injectOnTxIir);delete u.injectOnTxIir}return 2}return 1}
   case 3:return u.lcr;
   case 4:return u.mcr;
   case 5:{const a=(u.ready?0x60:0)|(u.rx.length?1:0)|u.errors;u.errors=0;return a}
   case 6:return 0;
   default:return 0;
  }
 };
 const out=(port,value)=>{
  u.writes.push([port,value]);
  if(port===0x21){u.pic=value;return}
  if(port===0x20){assert.equal(value,0x20);u.eoi++;return}
  assert.ok(port>=base&&port<=base+7,'unexpected OUT '+port.toString(16));
  switch(port-base){
   case 0:if(u.lcr&128)u.dll=value;else{u.tx.push(value);u.ready=false}break;
   case 1:if(u.lcr&128)u.dlm=value;else{if(!(u.ier&2)&&(value&2)&&u.ready)u.txPending=true;u.ier=value}break;
   case 3:u.lcr=value;break;
   case 4:u.mcr=value;break;
   default:assert.fail('unexpected register write '+(port-base));
  }
 };
 let chained=0;
 const c=new CPU({input,out,interrupt:n=>{assert.ok(n===0x0b||n===0x0c);chained++}});
 const seg=0x2200,phys=seg<<4;guest.bytes.copy(c.mem,phys);const m=c.mem.subarray(phys,phys+65536);
 c.cs=c.ds=seg;c.es=0x3100;c.ss=0x3200;c.sp=0xf000;c.flags=0xf202;
 m.writeUInt16LE(base,p('serialBase'));m[p('serialMode')]=25;
 function call(name,ax=0){
  c.ax=ax;c.bx=0x5432;c.cx=0x6453;c.dx=0x7564;c.si=0x8675;c.di=0x9786;c.bp=0xa897;
  const oldsp=c.sp,oldes=c.es,oldif=c.flags&0x200;
  c.ip=p(name);c.push(0xffff);let n=0;while(c.ip!==0xffff){assert.ok(n++<10000,name+' did not return');c.step()}
  assert.equal(c.sp,oldsp,name+' stack');assert.equal(c.es,oldes,name+' ES');assert.equal(c.flags&0x200,oldif,name+' IF');
  if(['uGet','uPut','uIdle'].includes(name)){
   assert.equal(c.bx,0x5432);assert.equal(c.cx,0x6453);assert.equal(c.dx,0x7564);
   assert.equal(c.si,0x8675);assert.equal(c.di,0x9786);assert.equal(c.bp,0xa897);
  }else assert.equal(c.bp,0xa897);
  return {carry:!!(c.flags&1),al:c.al};
 }
 function irq(){const old=Array.from(c.r);c.ip=0xfffe;c.int(base===0x3f8?0x0c:0x0b);let n=0;
  while(c.ip!==0xfffe||c.cs!==seg){assert.ok(n++<30000,'IRQ did not return');c.step()}
  for(let i=0;i<12;i++)assert.equal(c.r[i],old[i],`ISR reg ${i}`);
 }
 return {u,c,m,call,irq,chained:()=>chained};
}
for(const base of [0x3f8,0x2f8]){
 const f=setup(base),{u,m,call,irq}=f,vec=base===0x3f8?0x0c:0x0b;
 const oldVector=f.c.mem.subarray(vec*4,vec*4+4).toString('hex');
 assert.equal(call('uOpen').carry,false);assert.equal(m[p('uActive')],1);
 assert.equal(u.pic&(base===0x3f8?16:8),0);assert.equal(u.ier,5);assert.equal(u.dll,12);
 assert.equal(call('uOpen').carry,true);assert.equal(call('uGet').carry,true);
 assert.equal(call('uPut',0x0041).carry,false);assert.equal(call('uIdle').carry,true);
 irq();assert.deepEqual(u.tx,[0x41]);assert.equal(m[p('uTxBuf')],0);
 u.ready=true;u.txPending=true;irq();assert.equal(u.ier,5);assert.equal(call('uIdle').carry,false);
 u.rx.push(0x7f,0x80,0xff);irq();
 for(const b of [0x7f,0x80,0xff]){assert.deepEqual(call('uGet'),{carry:false,al:b})}
 assert.equal(m.subarray(p('uRxBuf'),p('uRxBuf')+3).toString('hex'),'000000');
 assert.equal(call('uGet').carry,true);
 for(let n=0;n<127;n++)assert.equal(call('uPut',n).carry,false);
 assert.equal(call('uPut',0xaa).carry,true);
 assert.equal(call('uClose').carry,false);assert.equal(m[p('uActive')],0);
 assert.equal(u.pic,255);assert.equal(u.ier,0);assert.equal(u.lcr,3);assert.equal(u.mcr,0);
 assert.equal(f.c.mem.subarray(vec*4,vec*4+4).toString('hex'),oldVector);
 assert.ok(m.subarray(p('uRxBuf'),p('uRxBuf')+256).every(x=>x===0));
}
for(const opt of [{pic:0xef},{lcr:0x80},{lcr:0x40},{ier:1},{mcr:0x10}]){
 const f=setup(0x3f8,opt),before=f.u.writes.length;
 assert.equal(f.call('uOpen').carry,true);assert.equal(f.u.writes.length,before,'refusal must not write hardware');
}
{
 const f=setup();f.m[p('serialMode')]=24;assert.equal(f.call('uOpen').carry,true);
 assert.equal(f.u.writes.length,0);
 f.m[p('serialMode')]=9;assert.equal(f.call('uOpen').carry,true);
 assert.equal(f.u.writes.length,0);
}
{
 const f=setup();f.c.flags&=~0x200;
 assert.equal(f.call('uOpen').carry,false);assert.equal(f.c.flags&0x200,0);
 assert.equal(f.call('uPut',0x55).carry,false);assert.equal(f.c.flags&0x200,0);
 assert.equal(f.call('uClose').carry,false);assert.equal(f.c.flags&0x200,0);
}
{
 const f=setup();assert.equal(f.call('uOpen').carry,false);
 f.irq();assert.equal(f.chained(),1);assert.equal(f.u.eoi,0);
 assert.equal(f.call('uPut',0x44).carry,false);f.u.injectOnTxIir=0x99;
 f.irq();assert.deepEqual(f.u.tx,[0x44]);assert.equal(f.call('uGet').al,0x99);
}
{
 const f=setup();assert.equal(f.call('uOpen').carry,false);
 f.c.mem.writeUInt16LE(0x1234,0x0c*4);
 assert.equal(f.call('uClose').carry,true);assert.equal(f.m[p('uActive')],1);assert.ok(f.m[p('uFault')]&8);
}
{
 const f=setup();assert.equal(f.call('uOpen').carry,false);
 f.u.rx.push(...Array.from({length:16},(_,i)=>i));f.irq();
 for(let i=0;i<16;i++)assert.equal(f.call('uGet').al,i);
 f.u.errors=2;f.u.rx.push(1);f.irq();assert.ok(f.m[p('uFault')]&1);
 assert.equal(f.call('uIdle').carry,true);
}
{
 const f=setup();assert.equal(f.call('uOpen').carry,false);
 for(let i=0;i<8;i++){f.u.rx.push(...Array(16).fill(i));f.irq()}
 assert.ok(f.m[p('uFault')]&2,'RX overflow should fault');
 assert.equal(f.call('uPut',1).carry,true);
 assert.equal(f.call('uClose').carry,false);
 assert.ok(f.m.subarray(p('uRxBuf'),p('uRxBuf')+256).every(x=>x===0));
}
{
 const f=setup();assert.equal(f.call('uOpen').carry,false);f.u.stuck=true;
 f.irq();assert.ok(f.m[p('uFault')]&4);assert.equal(f.u.ier,0);
}
{
 const f=setup();assert.equal(f.call('uOpen').carry,false);
 for(let n=0;n<400;n++){
  const value=(n*43+11)&255;
  f.u.rx.push(value);f.irq();assert.equal(f.call('uGet').al,value);
  assert.equal(f.call('uPut',value).carry,false);f.irq();
  f.u.ready=true;f.u.txPending=true;f.irq();
 }
 assert.deepEqual(f.u.tx,Array.from({length:400},(_,n)=>(n*43+11)&255));
 assert.equal(f.m[p('uFault')],0);assert.equal(f.call('uClose').carry,false);
}
{
 let delegated=0;
 const c=new CPU({input:port=>{assert.equal(port,0x77);delegated++;return 0xab},
  out:(port,val)=>{assert.equal(port,0x78);assert.equal(val,3);delegated++},
  interrupt:()=>assert.fail('Unexpected chained IRQ')});
 const seg=0x2200,phys=seg<<4;guest.bytes.copy(c.mem,phys);
 const m=c.mem.subarray(phys,phys+65536),peer=require('./uart181-peer').attach(c);
 c.cs=c.ds=seg;c.es=0x3300;c.ss=0x3200;c.sp=0xe000;c.flags=0xf202;
 m.writeUInt16LE(0x3f8,p('serialBase'));m[p('serialMode')]=25;
 function invoke(label,value=0){c.ax=value;c.ip=p(label);c.push(0xffff);let steps=0;
  while(c.ip!==0xffff){assert.ok(steps++<10000);c.step()}return !!(c.flags&1)}
 assert.equal(invoke('uOpen'),false);
 c.bx=0x7766;c.cx=0x5533;c.dx=0x4411;c.si=0x2211;c.di=0x9977;c.bp=0x6622;
 const regs=Array.from(c.r);peer.rx([0x41,0x42]);assert.deepEqual(Array.from(c.r),regs);
 assert.equal(invoke('uGet'),false);assert.equal(c.al,0x41);
 assert.equal(invoke('uGet'),false);assert.equal(c.al,0x42);
 assert.equal(invoke('uPut',0x63),false);assert.equal(invoke('uPut',0x64),false);
 const beforeTx=Array.from(c.r);assert.deepEqual(peer.tx(),Buffer.from('cd'));
 assert.deepEqual(Array.from(c.r),beforeTx);assert.deepEqual(peer.tx(),Buffer.alloc(0));
 assert.equal(c.bios.input(0x77,c),0xab);c.bios.out(0x78,3,c);assert.equal(delegated,2);
 c.flags&=~0x200;peer.rx([1,2]);assert.equal(peer.uart.overruns,1);
 c.flags|=0x200;peer.tx();assert.ok(m[p('uFault')]&1);
 assert.equal(invoke('uClose'),false);
}
console.log('Simulated COM1/COM2 open/close, vector conflict, input/output, queue limits and error checks passed.');
