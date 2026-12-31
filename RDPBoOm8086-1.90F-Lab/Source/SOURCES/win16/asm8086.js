// Subset of the project's 8086 assembler with Win16 FAR import fixups.
'use strict';
const { ordinal } = require('./ordinals');
module.exports = function assemble(code,external=new Map()){
const symbols = new Map(external), imports=[];
const regs = 'al cl dl bl ah ch dh bh ax cx dx bx sp bp si di'.split(' ');
const seg = ['es','cs','ss','ds'];
const ops = {add:0,or:1,adc:2,and:4,sub:5,xor:6,cmp:7};
const jump = {jb:0x72,jae:0x73,je:0x74,jne:0x75,jbe:0x76,ja:0x77,loop:0xe2,jmp:0xeb};
let pass, bytes, start;
function check(ok,msg='Unsupported instruction or operand'){if(!ok)throw Error(msg)}
function num(s){
  if(/^([0-9]+|0x[0-9a-f]+)$/i.test(s))return Number(s);
  if(symbols.has(s))return symbols.get(s);
  check(!pass && /^[a-z]\w*$/i.test(s),'Unknown symbol '+s);
  return 0;
}
function emit(...n){for(const b of n){check(Number.isInteger(b)&&b>=0&&b<=255,'Byte out of range');bytes.push(b)}}
function imm(v,w){if(w===1)emit(v);else {check(w===2 && v>=0 && v<=65535);emit(v&255,v>>8)}}
function operand(s){
  const i=regs.indexOf(s), j=seg.indexOf(s);
  if(i!==-1)return {r:i&7,w:i<8?1:2};
  if(j!==-1)return {s:j,w:2};
  const m=s.match(/^(?:(byte|word) )?\[(?:(es|cs):)?([\w]+)(?:\+([\d]+))?\]$/);
  if(!m)return {v:num(s)};
  if(m[2])emit(m[2]==='es'?0x26:0x2e);
  const w=m[1]?m[1]==='byte'?1:2:0;
  const rm={bx:7,si:4,di:5,bp:6}[m[3]];
  if(rm!==undefined){
    if(m[3]==="bp") check(Number(m[4])>0);
    const d=Number(m[4]||0);check(d>=0&&d<128);
    return {m:d?64+rm:rm,tail:d?[d]:[],w};
  }
  const a=num(m[3])+Number(m[4]||0);
  return {m:6,tail:[a&255,a>>8],w};
}
function rm(op,reg,p){
  check(reg!==undefined);
  if(p.r!==undefined)emit(op,0xc0+8*reg+p.r);
  else {check(p.m!==undefined);emit(op,8*reg+p.m,...p.tail)}
}
function line(s){
  if(s.endsWith(':')){
    const t=s.slice(0,-1);check(pass?symbols.get(t)===bytes.length:!symbols.has(t),'Duplicate or inconsistent label '+t);
    symbols.set(t,bytes.length);return;
  }
  if(['cpu 8086','bits 16','org 0'].includes(s))return;
  const [,o,args='']=s.match(/^(\w+)(?:\s+(.*))?$/);
  if(o==='dw'||o==='db'){
    for(const p of args.split(/,\s*/)){
      if(p.startsWith("'")){check(o==='db'&&p.endsWith("'"));emit(...Buffer.from(p.slice(1,-1),'ascii'))}
      else imm(num(p),o==='dw'?2:1);
    } return;
  }
  const one={retf:0xcb,ret:0xc3,cld:0xfc,pushf:0x9c,popf:0x9d,cli:0xfa,sti:0xfb,stc:0xf9,clc:0xf8,lodsb:0xac,lodsw:0xad,stosb:0xaa};
  if(s==='rep movsb'){emit(0xf3,0xa4);return}
  if(s==='rep stosb'){emit(0xf3,0xaa);return}
  if(s==='repe cmpsb'){emit(0xf3,0xa6);return}
  if(o==='times'){const m=/^(\d+) db 0$/.exec(args);check(m);emit(...Array(+m[1]).fill(0));return}
  if(o==='api'||o==='tail'){
    if(pass)imports.push({offset:start+1,...ordinal(args)});
    emit(o==='api'?0x9a:0xea,255,255,0,0); return;
  }
  if(o==='retf'&&args){emit(0xca);imm(num(args),2);return;}
  if(s==='in al, dx'){emit(0xec);return}
  if(s==='out dx, al'){emit(0xee);return}
  if(o==='jmp' && args.startsWith('near ')){emit(0xe9);imm((num(args.slice(5))-start-3)&65535,2);return}
  if(o in one){check(!args);emit(one[o]);return}
  if(o in jump || o==='call'){
    const delta=num(args.replace(/^short /,''))-start-(o==='call'?3:2);
    if(o==='call'){emit(0xe8);imm(delta&65535,2);return}
    check(!pass || (delta>=-128&&delta<=127),'Short jump cannot reach offset '+delta);
    emit(jump[o],delta&255);return;
  }
  const [a,b]=args.split(/,\s*/).map(operand);
  if(o==='int'){emit(0xcd,a.v);return}
  if(o==='push'||o==='pop'){
    check(a.w===2);
    if(a.s!==undefined){check(o==='push'||a.s!==1);emit((o==='push'?6:7)+8*a.s)}
    else emit((o==='push'?0x50:0x58)+a.r);
    return;
  }
  if(o==='inc'||o==='dec'){check(a.w===2);emit((o==='inc'?0x40:0x48)+a.r);return}
  if(o==='div'){rm(0xf5+a.w,6,a);return}
  if(o==='shr'){check(b.v===1);rm(0xcf+a.w,5,a);return}
  const w=a.w||b.w;check(w&&(!a.w||!b.w||a.w===b.w));
  if(o==='mov'){
    if(a.s!==undefined)rm(0x8e,a.s,b);
    else if(b.s!==undefined)rm(0x8c,b.s,a);
    else if(b.v!==undefined){
      if(a.r!==undefined)emit((w===1?0xb0:0xb8)+a.r);
      else rm(0xc5+w,0,a);
      imm(b.v,w);
    }
    else if(a.r===0&&b.m===6)emit(0x9f+w,...b.tail);
    else if(b.r===0&&a.m===6)emit(0xa1+w,...a.tail);
    else if(b.r!==undefined)rm(0x87+w,b.r,a);
    else rm(0x89+w,a.r,b);
    return;
  }
  check(o in ops);
  if(b.v!==undefined){
    const small=w===2 && b.v<128 && /,\s*[0-9]/.test(args);
    if(a.r===0&&!small)emit(8*ops[o]+3+w);
    else rm(small?0x83:0x7f+w,ops[o],a);
    imm(b.v,small?1:w);
  } else if (b.m!==undefined) rm(8*ops[o]+w+1,a.r,b);
  else rm(8*ops[o]+w-1,b.r,a);
}
for(pass=0;pass<=1;pass++){
  bytes=[];
  for(const [i,raw] of code.entries()){
    const s=raw.split(';')[0].trim();if(!s)continue;
    start=bytes.length;
    try{line(s)}catch(e){throw Error('Line '+(i+1)+' ('+s+') - '+e.message)}
  }
}
return {bytes:Buffer.from(bytes),symbols,imports};
};
