'use strict';
// Real-mode 8086 interpreter with a 20-bit bus. Guest memory only.
// This functional model omits cycle timing and the instruction prefetch queue.
const CF=1, P=4, AF=16, Z=64, S=128, T=256, I=512, D=1024, O=2048;
const parity=Uint8Array.from({length:256},(_,i)=>!(i.toString(2).split('1').length%2===0)?4:0);
const fmt=(n,w=4)=>n.toString(16).padStart(w,'0');
const names='ax cx dx bx sp bp si di es cs ss ds ip flags'.split(' ');
class CPU {
 constructor(bios) {
   this.bios=bios;
   this.mem=Buffer.alloc(1<<20);
   this.r=new Uint16Array(14);
   this.flags=0xf202; this.steps=0; this.ticks=0; this.isr=new Uint32Array(256);
   this.trace=new Uint32Array(128); this.opcodes=new Uint32Array(256);
   this.watch=null;
   for(let n=0;n<256;n++){
     this.mem.writeUInt16LE(0x1000+n*4,n*4);
     this.mem.writeUInt16LE(0xf000,n*4+2);
     this.mem[0xf1000+n*4]=0xcf;
   }
 }
 get pc(){return ((this.cs<<4)+this.ip)&0xfffff}
 get state(){return names.map((s,i)=>s+'='+fmt(this.r[i])).join(' ')}
 recent(){return Array.from({length:Math.min(28,this.steps)},(_,i)=>this.trace[(this.steps-1-i)&127]).reverse().map(a=>fmt(a,5)+'/'+fmt(this.mem[a],2)).join(' ')}
 rd(a,w=2){const m=this.mem;return w===1?m[a&0xfffff]:m[a&0xfffff]|(m[(a+1)&0xfffff]<<8)}
 wr(a,x,w=2){this.mem[a&0xfffff]=x;if(w===2)this.mem[(a+1)&0xfffff]=x>>>8}
 get8(i){return (this.r[i&3]>>>((i&4)*2))&255}
 set8(i,v){const sh=(i&4)*2,k=i&3;this.r[k]=(this.r[k]&~(255<<sh))|((v&255)<<sh)}
 readReg(i,w){return w===2?this.r[i]:this.get8(i)}
 writeReg(i,v,w){if(w===2)this.r[i]=v;else this.set8(i,v)}
 next(w=1){const a=this.pc;this.ip+=w;return this.rd(a,w)}
 s8(){return this.next()<<24>>24}
 rel(){const d=this.s8();this.ip+=d}
 push(n){this.sp-=2;this.wr((this.ss<<4)+this.sp,n)}
 pop(){const v=this.rd((this.ss<<4)+this.sp);this.sp+=2;return v}
 flag(f,v){if(v)this.flags|=f;else this.flags&=~f}
 restore(n){this.flags=(n&0xfd5)|0xf002}
 int(n){
   this.isr[n]++;this.push(this.flags|0xf002);this.push(this.cs);this.push(this.ip);
   this.flags&=~(T|I);this.ip=this.rd(n*4);this.cs=this.rd(n*4+2);
 }
 biosCall(n){
   const a=(this.ss<<4)+((this.sp+4)&65535),saved=this.rd(a);
   this.restore(saved);
   this.bios.interrupt(n,this);
   this.ip=this.pop();this.cs=this.pop();this.pop();
   this.restore((saved&~0x8d5)|(this.flags&0x8d5));
 }
 // A negative integer denotes a register. Memory uses a physical address.
 modrm(seg) {
   const b=this.next(),m=b>>>6,k=b&7;this.reg=(b>>>3)&7;
   if(m===3)return -1-k;
   let v=0,bp=false;
   switch(k){
    case 0:v=this.bx+this.si;break; case 1:v=this.bx+this.di;break;
    case 2:bp=true;v=this.bp+this.si;break; case 3:bp=true;v=this.bp+this.di;break;
    case 4:v=this.si;break;case 5:v=this.di;break;
    case 6:if(!m)v=this.next(2);else{bp=true;v=this.bp}break;case 7:v=this.bx;
   }
   if(m===1)v+=this.s8();else if(m===2)v+=this.next(2);
   this.ea=v&65535;
   return ((seg<0?(bp?this.ss:this.ds):seg)<<4)+this.ea;
 }
 get(a,w){return a<0?this.readReg(~a,w):this.rd(a,w)}
 put(a,n,w){if(a<0)this.writeReg(~a,n,w);else this.wr(a,n,w)}
 szp(n,w){
   n&=w===1?255:65535;
   this.flags=(this.flags&~(S|Z|P))|parity[n&255]|(!n?Z:0)|((n&(w===1?128:32768))?S:0);
   return n;
 }
 alu(k,a,b,w){
   const mask=w===1?255:65535, sign=(mask+1)>>1,carry=this.flags&CF;
   a&=mask;b&=mask;
   let x,of=0,af=0;const sub=k===3||k===5||k===7;
   if(k===1)x=a|b;
   else if(k===4)x=a&b;
   else if(k===6)x=a^b;
   else {
     const d=b+((k===2||k===3)?carry:0);
     x=sub?a-d:a+d;
     of=((sub?(a^b):~(a^b))&(a^x)&sign)?O:0;
     af=(a^b^x)&AF;
   }
   this.flags=(this.flags&~(O|AF|CF))|of|af|((x<0||x>mask)?CF:0);
   return this.szp(x,w)
 }
 incdec(a,dec,w){
   const c=this.flags&CF,v=this.alu(dec?5:0,a,1,w);this.flags=(this.flags&~CF)|c;return v;
 }
 condition(k){
   const f=this.flags;let x;
   switch(k>>>1){
     case 0:x=f&O;break;case 1:x=f&CF;break;case 2:x=f&Z;break;case 3:x=f&(CF|Z);break;
     case 4:x=f&S;break;case 5:x=f&P;break;case 6:x=!!(f&S)!==!!(f&O);break;
     case 7:x=(f&Z)||(!!(f&S)!==!!(f&O));break;
   }
   return !!x!==!!(k&1)
 }
 shift(k,v,c,w) {
   if(!c)return v;
   const hi=w===1?128:32768,mask=(hi<<1)-1;let out=0,carry=this.flags&CF;
   for(let i=0;i<c;i++){
     const prev=v;
     if(k===0||k===2||k===4||k===6){
       out=+(!!(v&hi));v=((v<<1)&mask)|(k===0?out:k===2?carry:0)
     }else{
       out=v&1;v=(v>>>1)|(k===1?out*hi:k===3?carry*hi:k===7?v&hi:0)
     }
     carry=out;
     if(k===1||k===3)this.flag(O,(v^(v<<1))&hi);else this.flag(O,(v^prev)&hi);
   }
   this.flag(CF,out);
   return k>=4?this.szp(v,w):v
 }
 muldiv(k,v,w){
   const sign=k&1,shift=w*8,limit=2**shift;
   const cast=n=>sign?(n<<(32-shift))>>(32-shift):n;
   const a=cast(this.readReg(0,w)),b=cast(v);
   if(k<6){
     let p=a*b;
     this.ax=p;if(w===2)this.dx=p>>>16;
     this.flag(CF|O,p!==cast(p&(limit-1)));
   }else{
     let wide=w===1?this.ax:this.dx*65536+this.ax;
     if(sign)wide=w===1?(wide<<16)>>16:wide|0;
     const q=Math.trunc(wide/b);
     if(!b||q<(sign?-limit/2:0)||q>=(sign?limit/2:limit)){this.int(0);return}
     if(w===1){this.al=q;this.ah=wide%b}else{this.ax=q;this.dx=wide%b}
   }
 }
 string(op,seg,rep,w){
   const d=(this.flags&D)?-w:w,src=(seg<0?this.ds:seg)<<4,dest=this.es<<4;
   let count=rep?this.cx:1;
   while(count--){
     switch(op&254){
       case 0xa4:this.wr(dest+this.di,this.rd(src+this.si,w),w);this.si+=d;this.di+=d;break;
       case 0xa6:this.alu(7,this.rd(src+this.si,w),this.rd(dest+this.di,w),w);this.si+=d;this.di+=d;break;
       case 0xaa:this.wr(dest+this.di,this.readReg(0,w),w);this.di+=d;break;
       case 0xac:this.writeReg(0,this.rd(src+this.si,w),w);this.si+=d;break;
       case 0xae:this.alu(7,this.readReg(0,w),this.rd(dest+this.di,w),w);this.di+=d;break;
     }
     if(rep){
       this.cx--;
       if(((op&254)===0xa6||(op&254)===0xae)&&!!(this.flags&Z)!==(rep===0xf3))break;
     }
   }
 }
 step(){
   const pc=this.pc;
   this.trace[this.steps++&127]=pc;
   if(this.watch)this.watch(this,pc);
   if(pc>=0xf1000&&pc<0xf1400&&(pc&3)===0){this.biosCall((pc-0xf1000)>>>2);return}
   let seg=-1,rep=0,op;
   for(let count=0;;count++){
     if(count>32)throw Error('Too many instruction prefixes');
     op=this.next();
     if((op&0xe7)===0x26)seg=this.r[8+((op>>>3)&3)];
     else if(op===0xf2||op===0xf3)rep=op;
     else if(op!==0xf0)break;
   }
   this.opcodes[op]++;
   const w=1+(op&1),i=op&7;
   let a,b,v,k,x,y;
   if(op<0x40&&i<=5){
     k=op>>>3;
     if(i>=4){a=-1;v=this.next(w)}
     else{
       a=this.modrm(seg);b=~this.reg;
       if(op&2){const t=a;a=b;b=t}
       v=this.get(b,w)
     }
     x=this.alu(k,this.get(a,w),v,w);if(k!==7)this.put(a,x,w);return
   }
   if(op>=0x40&&op<=0x4f){this.r[i]=this.incdec(this.r[i],op&8,2);return}
   if(op>=0x50&&op<=0x57){this.push(this.r[i]-(i===4?2:0));return}
   if(op>=0x58&&op<=0x5f){this.r[i]=this.pop();return}
   if(op>=0x70&&op<=0x7f){if(this.condition(op&15))this.rel();else this.ip++;return}
   if(op>=0x90&&op<=0x97){v=this.ax;this.ax=this.r[i];this.r[i]=v;return}
   if(op>=0xb0&&op<=0xbf){k=op<0xb8?1:2;this.writeReg(i,this.next(k),k);return}
   switch(op){
     case 0x06:case 0x0e:case 0x16:case 0x1e:this.push(this.r[8+(op>>>3)]);break;
     case 0x07:case 0x0f:case 0x17:case 0x1f:this.r[8+(op>>>3)]=this.pop();break;
     case 0x27:case 0x2f:{
       const old=this.al,c=this.flags&CF,neg=op===0x2f?-1:1;
       if((old&15)>9||(this.flags&AF)){this.al+=neg*6;this.flags|=AF}else this.flags&=~AF;
       if(old>0x99||c){this.al+=neg*96;this.flags|=CF}else this.flags&=~CF;
       this.szp(this.al,1);break
     }
     case 0x37:case 0x3f:
       if((this.al&15)>9||(this.flags&AF)){this.al+=op===0x37?6:-6;this.ah+=op===0x37?1:-1;this.flags|=AF|CF}
       else this.flags&=~(AF|CF);
       this.al&=15;break;
     case 0x80:case 0x81:case 0x82:case 0x83:
       a=this.modrm(seg);k=this.reg;v=op===0x83?this.s8():this.next(w);x=this.alu(k,this.get(a,w),v,w);
       if(k!==7)this.put(a,x,w);break;
     case 0x84:case 0x85:
       a=this.modrm(seg);this.alu(4,this.get(a,w),this.readReg(this.reg,w),w);break;
     case 0x86:case 0x87:
       a=this.modrm(seg);v=this.get(a,w);this.put(a,this.readReg(this.reg,w),w);this.writeReg(this.reg,v,w);break;
     case 0x88:case 0x89:case 0x8a:case 0x8b:
       a=this.modrm(seg);if(op&2)this.writeReg(this.reg,this.get(a,w),w);
       else this.put(a,this.readReg(this.reg,w),w);break;
     case 0x8c:case 0x8e:
       a=this.modrm(seg);k=8+(this.reg&3);if(op===0x8c)this.put(a,this.r[k],2);else this.r[k]=this.get(a,2);break;
     case 0x8d:a=this.modrm(seg);if(a<0)throw Error('Invalid LEA operand');this.r[this.reg]=this.ea;break;
     case 0x8f:a=this.modrm(seg);this.put(a,this.pop(),2);break;
     case 0x98:this.ax=this.al<<24>>24;break;
     case 0x99:this.dx=this.ax&0x8000?0xffff:0;break;
     case 0x9a:x=this.next(2);y=this.next(2);this.push(this.cs);this.push(this.ip);this.ip=x;this.cs=y;break;
     case 0x9b:break;
     case 0x9c:this.push(this.flags|0xf002);break;
     case 0x9d:this.restore(this.pop());break;
     case 0x9e:this.restore((this.flags&0xff00)|this.ah);break;
     case 0x9f:this.ah=this.flags;break;
     case 0xa0:case 0xa1:case 0xa2:case 0xa3:
       a=((seg<0?this.ds:seg)<<4)+this.next(2);
       if(op&2)this.wr(a,this.readReg(0,w),w);else this.writeReg(0,this.rd(a,w),w);break;
     case 0xa4:case 0xa5:case 0xa6:case 0xa7:case 0xaa:case 0xab:case 0xac:case 0xad:case 0xae:case 0xaf:
       this.string(op,seg,rep,w);break;
     case 0xa8:case 0xa9:this.alu(4,this.readReg(0,w),this.next(w),w);break;
     case 0xc2:case 0xc3:case 0xca:case 0xcb:
       v=(op&1)?0:this.next(2);this.ip=this.pop();if(op&8)this.cs=this.pop();this.sp+=v;break;
     case 0xc4:case 0xc5:
       a=this.modrm(seg);if(a<0)throw Error('Invalid LDS/LES operand');
       this.r[this.reg]=this.rd(a);this.r[op===0xc4?8:11]=this.rd(a+2);break;
     case 0xc6:case 0xc7:a=this.modrm(seg);this.put(a,this.next(w),w);break;
     case 0xcc:this.int(3);break;case 0xcd:this.int(this.next());break;case 0xce:if(this.flags&O)this.int(4);break;
     case 0xcf:this.ip=this.pop();this.cs=this.pop();this.restore(this.pop());break;
     case 0xd0:case 0xd1:case 0xd2:case 0xd3:
       a=this.modrm(seg);x=this.shift(this.reg,this.get(a,w),op&2?this.cl:1,w);this.put(a,x,w);break;
     case 0xd4:v=this.next();if(!v){this.int(0);break}this.ah=Math.floor(this.al/v);this.al=this.szp(this.al%v,1);break;
     case 0xd5:this.ax=this.szp(this.al+this.ah*this.next(),1);break;
     case 0xd6:this.al=(this.flags&CF)?255:0;break;
     case 0xd7:this.al=this.rd(((seg<0?this.ds:seg)<<4)+((this.bx+this.al)&65535),1);break;
     case 0xd8:case 0xd9:case 0xda:case 0xdb:case 0xdc:case 0xdd:case 0xde:case 0xdf:this.modrm(seg);break;
     case 0xe0:case 0xe1:case 0xe2:case 0xe3:
       if(op!==0xe3)this.cx--;
       if(op===0xe3?this.cx===0:this.cx&&(op===0xe2||!!(this.flags&Z)===(op===0xe1)))this.rel();
       else this.ip++;break;
     case 0xe4:case 0xe5:case 0xec:case 0xed:
       a=op&8?this.dx:this.next();this.al=this.bios.input(a,this);if(w===2)this.ah=this.bios.input((a+1)&65535,this);break;
     case 0xe6:case 0xe7:case 0xee:case 0xef:
       a=op&8?this.dx:this.next();this.bios.out(a,this.al,this);if(w===2)this.bios.out((a+1)&65535,this.ah,this);break;
     case 0xe8:case 0xe9:v=this.next(2);if(op===0xe8)this.push(this.ip);this.ip+=v;break;
     case 0xea:x=this.next(2);this.cs=this.next(2);this.ip=x;break;
     case 0xeb:this.rel();break;
     case 0xf4:throw Error('HLT');
     case 0xf5:this.flags^=CF;break;
     case 0xf6:case 0xf7:
       a=this.modrm(seg);k=this.reg;x=this.get(a,w);
       if(k<2)this.alu(4,x,this.next(w),w);
       else if(k===2)this.put(a,~x,w);
       else if(k===3)this.put(a,this.alu(5,0,x,w),w);
       else this.muldiv(k,x,w);break;
     case 0xf8:case 0xf9:this.flag(CF,op&1);break;
     case 0xfa:case 0xfb:this.flag(I,op&1);break;
     case 0xfc:case 0xfd:this.flag(D,op&1);break;
     case 0xfe:case 0xff:
       a=this.modrm(seg);k=this.reg;v=this.get(a,w);
       if(k<2)this.put(a,this.incdec(v,k,w),w);
       else if(k===2||k===4){if(k===2)this.push(this.ip);this.ip=v}
       else if(k===3||k===5){
         if(a<0)throw Error('Invalid far address');
         x=this.rd(a+2);if(k===3){this.push(this.cs);this.push(this.ip)}this.cs=x;this.ip=v
       }else if(k===6)this.push(v-(a===-5?2:0));
       else throw Error('Undefined FF group operation');
       break;
     default:throw Error('Unsupported 8086 opcode '+fmt(op,2)+' at '+fmt(pc,5));
   }
 }
 run(limit=4e6){
   for(let i=0;i<limit;i++){
     if(this.steps&&this.steps%50000===0){this.ticks++;this.bios.tick(this)}
     this.step()
   }
   throw Error('Reached the limit of '+limit+' instructions')
 }
}
names.forEach((name,i)=>Object.defineProperty(CPU.prototype,name,{get(){return this.r[i]},set(v){this.r[i]=v}}));
'al cl dl bl ah ch dh bh'.split(' ').forEach((name,i)=>Object.defineProperty(CPU.prototype,name,{get(){return this.get8(i)},set(v){this.set8(i,v)}}));
module.exports={CPU};
