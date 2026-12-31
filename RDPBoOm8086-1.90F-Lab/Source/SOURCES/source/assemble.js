// Local assembler for the 8086 instructions used by the diagnostics.
// Requires only Node.js. NASM can also assemble the source directly.
'use strict';
const fs = require('node:fs'), path = require('node:path');
// A small NASM-compatible switch keeps the reference image reproducible.
// Defines are local to a single top-level assembly, including nested files.
function expand(code,defines=new Set()){
  const out=[],parent=[];
  let active=true;
  for(const raw of code){
    const s=raw.split(';')[0].trim();
    let m;
    if((m=/^%ifdef (\w+)$/.exec(s))){
      parent.push({active,other:false});
      active=active&&defines.has(m[1]);
    }else if(s==='%else'){
      const prev=parent.at(-1);
      if(!prev||prev.other)throw Error('Unexpected %else');
      prev.other=true;active=prev.active&&!active;
    }else if(s==='%endif'){
      if(!parent.length)throw Error('Unexpected %endif');
      active=parent.pop().active;
    }else if(active){
      if((m=/^%define (\w+)$/.exec(s)))defines.add(m[1]);
      else if((m=/^%include\s+"([A-Za-z0-9_-]+\.(?:INC|ASM))"$/i.exec(s)))
        out.push(...expand(fs.readFileSync(path.join(__dirname,m[1]),'ascii').split(/\r?\n/),defines));
      else out.push(raw);
    }
  }
  if(parent.length)throw Error('Missing %endif');
  return out;
}
function assemble(codeLines){
const flags=new Set();
const code=expand(Array.isArray(codeLines)?codeLines:codeLines.split(/\r?\n/),flags);
const compact=flags.has('OPT190E');
const branches=[], short=new Set();
let index=0;
const symbols = new Map(), listing=[];
const regs = 'al cl dl bl ah ch dh bh ax cx dx bx sp bp si di'.split(' ');
const seg = ['es','cs','ss','ds'];
const ops = {add:0,or:1,adc:2,sbb:3,and:4,sub:5,xor:6,cmp:7};
const jump = {jcxz:0xe3,jp:0x7a,jb:0x72,jae:0x73,je:0x74,jne:0x75,jbe:0x76,ja:0x77,loop:0xe2,jmp:0xeb};
let pass, bytes, start;
function check(ok,msg='Unsupported instruction or operand'){if(!ok)throw Error(msg)}
function num(s){
  if(/^([0-9]+|0x[0-9a-f]+)$/i.test(s))return Number(s);
  const offset=s.match(/^([a-z]\w*)\+([0-9]+)$/i);
  if(offset)return num(offset[1])+Number(offset[2]);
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
    const d=Number(m[4]||0);check(d>=0&&d<128);
    const disp=d||rm===6;return {m:disp?64+rm:rm,tail:disp?[d]:[],w};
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
  // NASM-compatible non-emitting alias. Only earlier labels are allowed.
  const alias=/^([a-z]\w*) equ ([a-z]\w*)(?:\+([0-9]+))?$/i.exec(s);
  if(alias){
    const [,name,base,extra]=alias;
    check(symbols.has(base),'Alias base must precede its declaration');
    const offset=symbols.get(base)+Number(extra||0);
    check(offset<65536 && (pass?symbols.get(name)===offset:!symbols.has(name)),'Invalid alias '+name);
    symbols.set(name,offset);return;
  }
  if(s.endsWith(':')){
    const t=s.slice(0,-1);check(pass?symbols.get(t)===bytes.length:!symbols.has(t),'Duplicate or inconsistent label '+t);
    symbols.set(t,bytes.length);return;
  }
  if(['cpu 8086','bits 16','org 0'].includes(s))return;
  if(s==='align 2, db 0'){if(start&1)emit(0);return}
  const [,o,args='']=s.match(/^(\w+)(?:\s+(.*))?$/);
  if(o==='dw'||o==='db'){
    for(const p of args.split(/,\s*/)){
      if(p.startsWith("'")){check(o==='db'&&p.endsWith("'"));emit(...Buffer.from(p.slice(1,-1),'ascii'))}
      else imm(num(p),o==='dw'?2:1);
    } return;
  }
  const one={iret:0xcf,retf:0xcb,ret:0xc3,std:0xfd,cld:0xfc,pushf:0x9c,popf:0x9d,cli:0xfa,sti:0xfb,stc:0xf9,clc:0xf8,lodsb:0xac,lodsw:0xad,stosb:0xaa,stosw:0xab};
  if(s==='cmpsb'){emit(0xa6);return}
  if(s==='scasb'){emit(0xae);return}
  if(s==='aam'){emit(0xd4,10);return}
  if(s==='das'){emit(0x2f);return}
  if(s==='rep movsw'){emit(0xf3,0xa5);return}
  if(s==='movsw'){emit(0xa5);return}
  if(s==='movsb'){emit(0xa4);return}
  if(s==='cmpsw'){emit(0xa7);return}
  if(s==='repe scasw'){emit(0xf3,0xaf);return}
  if(s==='repe cmpsw'){emit(0xf3,0xa7);return}
  if(s==='rep stosw'){emit(0xf3,0xab);return}
  if(s==='rep movsb'){emit(0xf3,0xa4);return}
  if(s==='rep stosb'){emit(0xf3,0xaa);return}
  if(s==='repe cmpsb'){emit(0xf3,0xa6);return}
  if(o==='times'){
    const m=/^(\d+)(?:-\(\$-(\w+)\))? db 0$/.exec(args);check(m);
    const n=Number(m[1])-(m[2]?start-symbols.get(m[2]):0);
    check(Number.isInteger(n)&&n>=0&&n<=65535,'Storage boundary exceeded');
    emit(...Array(n).fill(0));return;
  }
  if(s==='in al, dx'){emit(0xec);return}
  if(s==='out dx, al'){emit(0xee);return}
  if(o==='call' && args.startsWith('far ')){
    const ptr=operand(args.slice(4));check(ptr.m===6);
    rm(0xff,3,ptr);return;
  }
  if(o==='jmp'&&args.startsWith('far ')){
    const p=operand(args.slice(4));check(p.m===6);rm(0xff,5,p);return
  }
  if(o==='call'&&args.startsWith('word [')){
    const p=operand(args);check(p.m===6);rm(0xff,2,p);return
  }
  if(o==='jmp' && args.startsWith('near ')){
    // Both encodings are relative, intrasegment, register- and flag-neutral.
    const target=args.slice(5),distance=num(target)-start;
    if(short.has(index)){
      check(!pass || (distance>=-126 && distance<=129),'Relaxed JMP out of range');
      emit(0xeb,(distance-2)&255);
    }else{
      if(compact&&!pass)branches.push({index,target,start});
      emit(0xe9);imm((distance-3)&65535,2);
    }
    return;
  }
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
  if(o==='inc'||o==='dec'){
    check(a.w===1||a.w===2);
    if(a.w===2&&a.r!==undefined)emit((o==='inc'?0x40:0x48)+a.r);
    else rm(0xfd+a.w,o==='inc'?0:1,a);
    return
  }
  if(o==='les'){
    check(a.w===2&&a.r!==undefined&&b.m!==undefined&&!b.w);
    rm(0xc4,a.r,b);return
  }
  if(o==='mul'){rm(0xf5+a.w,4,a);return}
  if(o==='div'){rm(0xf5+a.w,6,a);return}
  const shift={rol:0,ror:1,rcl:2,rcr:3,shl:4,shr:5};
  if(o in shift){check(b.v===1||(b.r===1&&b.w===1));rm((b.v===1?0xcf:0xd1)+a.w,shift[o],a);return}
  const w=a.w||b.w;check(w&&(!a.w||!b.w||a.w===b.w));
  if(o==='test'){
    check((a.r!==undefined||a.m!==undefined)&&b.v!==undefined);
    if(a.r===0)emit(0xa7+w);else rm(0xf5+w,0,a);
    imm(b.v,w);return
  }
  if(o==='xchg'){
    if(a.r!==undefined&&b.r!==undefined){
      if(w===2&&(a.r===0||b.r===0))emit(0x90+(a.r|b.r));
      else rm(0x85+w,b.r,a);
      return
    }
    check(a.r!==undefined&&a.w===w&&b.m!==undefined&&(!b.w||b.w===w));
    rm(0x85+w,a.r,b);return
  }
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
    // 83 /r sign-extends the low byte. Restrict to exact 16-bit
    // arithmetic literals. Neither address expressions nor MOV qualify.
    const small=w===2 && (b.v<128 || (compact&&b.v>=0xff80&&b.v<=0xffff))
      && /,\s*[0-9]/.test(args);
    if(a.r===0&&!small)emit(8*ops[o]+3+w);
    else rm(small?0x83:0x7f+w,ops[o],a);
    imm(small?b.v&255:b.v,small?1:w);
  } else if (b.m!==undefined) rm(8*ops[o]+w+1,a.r,b);
  else rm(8*ops[o]+w-1,b.r,a);
}
for(pass=0;pass<=1;pass++){
  bytes=[];
  if(!pass){symbols.clear();branches.length=0}
  for(const [i,raw] of code.entries()){
    const s=raw.split(';')[0].trim();if(!s)continue;
    start=bytes.length;index=i;
    try{line(s)}catch(e){throw Error('Line '+(i+1)+' ('+s+') - '+e.message)}
    if(pass)listing.push(start.toString(16).padStart(4,'0')+' '+Buffer.from(bytes.slice(start)).toString('hex').padEnd(16)+' '+s);
  }
  if(!pass&&compact){
    // Repeat layout to a fixed point. A short forward jump also moves
    // its destination unless alignment absorbs the saved byte. Leave a
    // byte of margin. Pass two validates *all* signed displacements.
    const before=short.size;
    for(const b of branches){
      const d=symbols.get(b.target)-b.start-2;
      if(d>=-127&&d<=126)short.add(b.index);
    }
    if(before!==short.size)pass=-1;
  }
}
return {bytes:Buffer.from(bytes),symbols,listing};
}
module.exports=assemble;
module.exports.assemble=assemble;
if(require.main===module){
const stub=process.argv[2]==='stub';
const {bytes,symbols,listing}=assemble(fs.readFileSync(path.join(__dirname,stub?'RDPCON.ASM':'RDPBOOM.ASM'),'ascii'));
const out=path.resolve(__dirname,'../dist');
fs.mkdirSync(out,{recursive:true});
if(stub) {
  const h=Buffer.alloc(64),n=64+bytes.length;
  const top=(bytes.length+15)&~15;
  // Local dialogs share disposable arrays. /PLAY's reduced parent stack
  // can then occupy dead code. No return to fullEntry is possible.
  const pos=k=>symbols.get(k);
  if(!(pos('playRun')<pos('playArena') && pos('playArena')===pos('rx') &&
       pos('playArena')<=400 && pos('playArenaEnd')>=2800 &&
       pos('playArenaEnd')===pos('fullEntry') && pos('orphan')<32 &&
       pos('rxTail')-pos('rx')===12 && pos('xfData')-pos('rx')===1515 &&
       pos('xfRxLimit')-pos('xfData')===678 && pos('dhPacket')===pos('xfRxLimit') &&
       pos('playArenaEnd')-pos('dhPacket')===355))
    throw Error('Invalid foreground buffer or /PLAY parent layout');
  if (!(pos('rvN')===pos('rx') && pos('rvNEnd')-pos('rvN')===256 &&
        pos('rvNEnd')===pos('rvBase') && pos('rvValue')-pos('rvBase')===256 &&
        pos('rvValueEnd')-pos('rvValue')===256 && pos('rvTmp')===pos('rvValueEnd') &&
        pos('rvTmpEnd')-pos('rvTmp')===514 && pos('rvTmpEnd')<=pos('xfData') &&
        pos('rsaSignature')===pos('xfRxMin') && pos('xfRxLimit')-pos('rsaSignature')===256))
    throw Error('Invalid shared foreground storage');
  if(symbols.get('appEnd')!==bytes.length||symbols.get('appEnd')+1040<top+1024)
    throw Error('Invalid DOS image bounds or overlap with the update buffer');
  // 1KiB private stack, CS=SS=load segment, no relocation table entries.
  [0x5a4d,n%512,Math.ceil(n/512),0,4,64,64,0,top+1024,0,0,0,0x40,0].forEach((v,i)=>h.writeUInt16LE(v,2*i));
  h.write('RBCON120',32,'ascii'); h.writeUInt16LE(132,40);
  if(top+1040+33280+15>=65535)throw Error('DOS segment or /MAJ buffer overflow');
  fs.mkdirSync(path.join(__dirname,'../win16'),{recursive:true});
  fs.writeFileSync(path.join(__dirname,'../win16/dosstub.exe'),Buffer.concat([h,Buffer.from(bytes)]));
}else {
  // The WebSocket receive buffer and stack reuse INIT after CONFIG.SYS.
  const resident=symbols.get('tcpStore')+1536+768;
  const n=Math.max(bytes.length,resident);
  console.log('SYS file',n,'resident DHCP',symbols.get('leaseEnd')+768,'WEB',resident,'ping',symbols.get('pingEnd')+768,'serial',symbols.get('residentEnd'),'log',symbols.get('residentLogEnd'));
  if(!Number.isInteger(resident)||symbols.get('controlEnd')-symbols.get('control')!==77||symbols.get('mutable')-symbols.get('control')!==18)throw Error('Invalid memory layout');
  if(symbols.get('lanOwner')+1!==symbols.get('enableLog')||symbols.get('plain')+9!==symbols.get('residentEnd')||symbols.get('refreshSize')!==symbols.get('plain')+9||symbols.get('rawLog')!==symbols.get('payload')+64||symbols.get('residentLogEnd')!==symbols.get('rawLog')+71)throw Error('Missing adjacent fields');
  const dosBytes=(x)=>Math.ceil(x/16)*16+16;
  const at=name=>symbols.get(name);
  if(at('popSave')!==at('tcpStore') || at('popKeyword')<at('leaseEnd') ||
     at('popRun')>=at('tcpStore') || at('vbeInfo')!==at('tcpStore') ||
     bytes.readUInt16LE(at('dlgOffset'))!==at('tcpStore')+256)
    throw Error('Invalid /WEB dialog memory layout');
  if(at('benchCalls')-at('benchData')!==12 || at('benchPeak')-at('benchData')!==16 ||
     at('benchLast')-at('benchData')!==20 || at('gameHead')-at('benchData')!==24 ||
     at('gameTick')-at('benchData')!==32 || at('gameEnd')-at('benchData')!==42 || at('gameBad')-at('benchData')!==40 ||
     at('benchEnd')-at('benchData')!==24 || at('benchTotal')-at('benchData')!==8 ||
     at('benchMark')<at('residentLogEnd') || at('benchClear')>=at('pingEnd'))
    throw Error('Invalid layout for local timing diagnostic');
  console.log('Maximum with DOS overhead',dosBytes(resident),'bytes. File margin',16384-n,'bytes.');
  if(n>16384||dosBytes(resident)>16384)throw Error('Driver exceeds the 16 KiB limit. Build stopped.');
  fs.writeFileSync(path.join(out,'RDPBOOM.SYS'),Buffer.concat([bytes,Buffer.alloc(n-bytes.length)]));
}
fs.writeFileSync(path.join(__dirname,stub?'RDPCON.LST':'RDPBOOM.LST'),listing.join('\n'));
console.log(bytes.length+' bytes, '+symbols.size+' symbols');
}
