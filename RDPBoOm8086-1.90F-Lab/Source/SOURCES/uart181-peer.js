'use strict';
// In-memory 8250/8259 model for an existing cpu.js instance. Never opens I/O.
// It has a one-byte receiver, no FIFO, no UART timing and no CTS/RTS model.
function attach(cpu,base=0x3f8){
 if(base!==0x3f8&&base!==0x2f8)throw Error('Only canonical COM1 or COM2');
 const bios=cpu.bios,oldInput=bios.input,oldOut=bios.out;
 const uart={base,pic:0xff,lcr:3,ier:0,mcr:0,dll:12,dlm:0,errors:0,
  pending:[],wire:[],ready:true,thre:false,eoi:0,overruns:0,irqCount:0};
 const bit=base===0x3f8?16:8,vector=base===0x3f8?0x0c:0x0b;
 function inRange(p){return p>=base&&p<base+8}
 bios.input=function(port,who){
  if(port===0x21)return uart.pic;
  if(!inRange(port))return oldInput.call(this,port,who);
  switch(port-base){
   case 0:return uart.lcr&0x80?uart.dll:(uart.pending.shift()??0);
   case 1:return uart.lcr&0x80?uart.dlm:uart.ier;
   case 2:
    if((uart.ier&4)&&uart.errors)return 6;
    if((uart.ier&1)&&uart.pending.length)return 4;
    if((uart.ier&2)&&uart.thre){uart.thre=false;return 2}
    return 1;
   case 3:return uart.lcr;
   case 4:return uart.mcr;
   case 5:{const s=(uart.ready?0x60:0)|(uart.pending.length?1:0)|uart.errors;uart.errors=0;return s}
   case 6:return 0;
   default:return 0;
  }
 };
 bios.out=function(port,value,who){
  if(port===0x21){uart.pic=value;return}
  if(port===0x20&&value===0x20){uart.eoi++;return}
  if(!inRange(port))return oldOut.call(this,port,value,who);
  switch(port-base){
   case 0:
    if(uart.lcr&0x80)uart.dll=value;
    else{uart.wire.push(value);uart.ready=false;uart.thre=false}
    return;
   case 1:
    if(uart.lcr&0x80)uart.dlm=value;
    else{if(!(uart.ier&2)&&(value&2)&&uart.ready)uart.thre=true;uart.ier=value}
    return;
   case 2: return; // FIFO is not modeled; UART181 does not program FCR.
   case 3:uart.lcr=value;return;
   case 4:uart.mcr=value;return;
   default:throw Error('Unexpected UART OUT '+(port-base));
  }
 };
 function pending(){return !!((uart.mcr&8)&&!(uart.pic&bit)&&
  (((uart.ier&4)&&uart.errors)||((uart.ier&1)&&uart.pending.length)||((uart.ier&2)&&uart.thre)))}
 function service(){
  if(!(cpu.flags&0x200)||!pending())return false;
  const cs=cpu.cs,ip=cpu.ip,sp=cpu.sp;uart.irqCount++;cpu.int(vector);
  for(let n=0;n<100000;n++){
   if(cpu.cs===cs&&cpu.ip===ip&&cpu.sp===sp)return true;
   cpu.step();
  }
  throw Error('Simulated UART IRQ did not return');
 }
 function rx(bytes){
  for(const b of bytes){
   if(uart.pending.length){uart.errors|=2;uart.overruns++}
   else uart.pending.push(b&255);
   service();
  }
 }
 function tx(capacity=65536){
  for(let n=0;n<65536;n++){
   if(uart.wire.length>=capacity)break;
   if(!uart.ready){uart.ready=true;if(uart.ier&2)uart.thre=true}
   if(!service())break;
   if(n===65535)throw Error('Simulated TX never quiesced');
  }
  return Buffer.from(uart.wire.splice(0));
 }
 return {rx,tx,uart};
}
module.exports={attach};
