'use strict';
// Local 8086 simulator only. No host ports, firmware calls, files on the
// DOS PC or external connections. Use fresh PSPs for foreground commands.
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const {CPU}=require('../lab/cpu');
const app=require('./build-rdpcon139').build(),old=require('./build-rdpcon138').build();
const {serialPeer}=require('./test-rdpcon138');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
assert.deepEqual(app.out,fs.readFileSync(require('./build-rdpcon139').destination));
assert.equal(hash(old.out),'de570c2e2cb9feaf4500fdbef0d21d3b295b9ce1da7ae4d1ea72a97d0545e4fd');
assert.equal(app.out.readUInt16LE(40),139);
assert.ok(app.out.length<=28144);
const at=name=>{assert.ok(app.symbols.has(name),name);return app.symbols.get(name)};
const psp=0x2100,seg=psp+16,base=seg*16,sp=app.out.readUInt16LE(16);
assert.equal(app.out.readUInt16LE(10),64);
assert.equal(app.out.readUInt16LE(12),64);
assert.equal(sp,((app.image.length+15)&~15)+1024);
assert.ok(old.out.readUInt16LE(16)-sp>=3968);
const scratch=at('work139'),end=at('workEnd139');
function guest(tail){
 const cpu=new CPU({}),m=cpu.mem.subarray(base,base+65536);
 cpu.cs=cpu.ss=seg;cpu.ds=cpu.es=psp;cpu.sp=sp;
 m.fill(0xa6);app.image.copy(m);cpu.mem[psp*16+128]=tail.length;
 cpu.mem.write(tail+'\r',psp*16+129,'ascii');
 function until(stop,max=3000000){
  while(!stop()){if(cpu.steps>max)assert.fail(tail+' timed out '+cpu.state);cpu.step()}
 }
 function call(label){
  cpu.ip=at(label);cpu.push(0xffff);until(()=>cpu.ip===0xffff);
  assert.equal(cpu.sp,sp);assert.equal(cpu.ds,seg);assert.equal(cpu.cs,seg);
 }
 return {cpu,m,until,call};
}
// Compare each initialized span to its exact 1.38 representation.
// Verify the shadow does not alias the /PLAY parent or the /GEND helpers.
const ranges=[['rx',2548],['upBaseHash',64],['sdLength',644],['plain',64],
 ['frameHead',151],['incoming',71],['myMAC',36],['arp',120],
 ['acMagic',28],['measureData',55],['tempMsg',25]];
const initial=Buffer.concat(ranges.map(([name,n])=>{
 const offset=old.symbols.get(name);
 for(const [k,v] of old.symbols)if(v>=offset&&v<offset+n&&k!=='playArena'){
  assert.equal(at(k)-at(name),v-offset,k+' layout');
 }
 return old.image.subarray(offset,offset+n);
}));
assert.equal(initial.length,end-scratch);
{
 const {cpu,m,call}=guest('');cpu.ds=seg;
 for(const poison of [0x00,0x55,0xff]){
  m.fill(poison,scratch,end);
  call('initWork139');assert.equal(cpu.es,psp);
  assert.deepEqual(m.subarray(scratch,end),initial);
  assert.deepEqual(m.subarray(0,scratch),app.image.subarray(0,scratch));
  assert.deepEqual(m.subarray(end,app.image.length),app.image.subarray(end));
 }
}
// Dispatch every switch through real DOS entry code. Never dispatch a
// network or transfer command into the live dialog area, or vice versa.
const commands=['','/SNAP','/LAN','/NET','/DHCP','/MENU','/TEXT','/HW',
 '/XFER','/MAJ','/MARK','/STAT','/DEMO','/LAB','/RAM','/GMON','/GEND',
 '/PLAY GAME.EXE','/APPLY','/UPDATE'];
for(const [k,cmd] of commands.entries()){
 const {cpu,m,until}=guest(' '+cmd.toLowerCase());
 until(()=>cpu.ip===at('dispatchReady139'));
 const id=k===19?9:k;assert.equal(m[at('cmd')],id,cmd);
 const needsDialog=[12,13,14,17].includes(id);
 assert.deepEqual(m.subarray(scratch,end),needsDialog?app.image.subarray(scratch,end):initial,cmd);
 assert.equal(cpu.sp,sp);
}
// Verify F10, cancellation, the interactive LAB and the original 4096-byte
// parent on a non-zero BIOS page, including VBE's full 256-byte write.
function exercise(tail,{vbe=false,cols=80,decline=false,timeout=false}={}){
 const {cpu,m,until}=guest(' '+tail);
 const screen=Uint16Array.from({length:cols*25},(_,k)=>(k*317+0x7604)&65535);
 const before=screen.slice(),allocated=0x4001,first=psp-1;
 let code,ms=0,cursor=0x0708,shape=0x0607,page=3,writes=0,gate=0x24,beeps=0;
 let delivered=false,launched=false,vbeQueries=0,output='',block=false;
 function mcb(segment,kind,owner,size){
  const p=segment*16;cpu.mem[p]=kind.charCodeAt(0);
  cpu.mem.writeUInt16LE(owner,p+1);cpu.mem.writeUInt16LE(size,p+3);
 }
 function arena(taken){
  mcb(first,'M',psp,allocated-1-psp);
  if(taken)mcb(allocated-1,'M',psp,150);
  const free=allocated-1+(taken?151:0);
  mcb(free,'Z',0,0xa000-free-1);
 }
 arena(false);cpu.mem.writeUInt16LE(first,0x1100+2);
 cpu.bios.input=p=>{assert.equal(p,0x61);return gate};
 cpu.bios.out=(p,v)=>{assert.ok([0x42,0x43,0x61].includes(p));if(p===0x61){gate=v;if(v&3)beeps++}};
 cpu.bios.interrupt=(n,c)=>{
  if(n===0x28)return;
  if(n===0x12){c.ax=640;return}
  if(n===0x10){
   if(c.ah===15){c.ah=cols;c.al=vbe?0x44:cols<80?1:3;c.bh=page;return}
   if(c.ax===0x1130){c.cx=0;return}
   if(c.ax===0x4f03){c.bx=0x109;c.ax=0x4f;return}
   if(c.ax===0x4f01){
    assert.equal(c.es,seg);assert.equal(c.di,at('vbeInfo'));vbeQueries++;
    const info=m.subarray(c.di,c.di+256);
    assert.ok(info.every(b=>!b));info.fill(0x91);info[0]=15;info[27]=0;
    info.writeUInt16LE(cols,18);info.writeUInt16LE(25,20);c.ax=0x4f;return
   }
   if(c.ah===1){shape=c.cx;return}
   assert.equal(c.bh,page);const i=(cursor>>>8)*cols+(cursor&255);
   if(c.ah===2){assert.ok(c.dl<cols&&c.dh<25);cursor=c.dx;return}
   if(c.ah===3){c.dx=cursor;c.cx=shape;return}
   if(c.ah===8){c.ax=screen[i];return}
   assert.equal(c.ah,9);assert.ok((cursor&255)+c.cx<=cols);
   screen.fill(c.al|(c.bl<<8),i,i+c.cx);writes+=c.cx;return
  }
  if(n===0x16){
   const ready=!timeout&&ms>=400;
   if(c.ah===1){c.flag(64,!ready);return}
   assert.equal(c.ah,0);assert.ok(ready);
   c.ax=decline||delivered?0x011b:0x4400;delivered=true;return
  }
  assert.equal(n,0x21);c.flag(1,false);
  if(c.ax===0x4400){c.dx=c.bx?0x82:0x81;return}
  if(c.ah===0x30){c.al=6;return}
  if(c.ah===0x52){c.es=0x110;c.bx=4;return}
  if(c.ah===0x48){assert.equal(c.bx,150);c.ax=allocated;arena(true);block=true;return}
  if(c.ah===0x49){
   assert.equal(c.es,allocated);assert.ok(block);block=false;
   assert.ok(cpu.mem.subarray(allocated*16,allocated*16+2400).every(b=>!b));
   arena(false);return
  }
  if(c.ah===0x2c){ms+=40;c.dh=Math.floor(ms/100)%60;c.dl=ms%100;return}
  if(c.ah===0x4a){
   assert.equal(c.es,psp);assert.equal(c.bx,255);assert.equal(c.sp+6,3824); // includes the INT 21h frame
   m.fill(0xf4,3824);return
  }
  if(c.ax===0x4b00){
   assert.equal(m.toString('ascii',c.dx,c.dx+10),'.\\GAME.EXE');
   assert.equal(m[c.dx+10],0);assert.equal(c.es,seg);assert.equal(c.bx,at('playBlock'));
   for(let i=400;i<2800;i+=2)assert.equal(m.readUInt16LE(i),0xa55a);
   launched=true;return
  }
  if(c.ah===0x4d){c.ax=0;return}
  if(c.ah===9){output+=m.toString('ascii',c.dx,m.indexOf(36,c.dx));return}
  assert.equal(c.ah,0x4c,c.state);code=c.al;
 };
 until(()=>code!==undefined);
 assert.equal(code,timeout?3:decline?2:0,tail+' '+output);assert.ok(writes>0&&beeps>0);
 assert.equal(block,false);assert.equal(gate,0x24);assert.equal(cursor,0x0708);
 assert.equal(shape,0x0607);assert.deepEqual(screen,before);
 if(vbe)assert.ok(vbeQueries>=3);
 if(tail==='/RAM')assert.match(output,decline?/Buffer released/:/2416/);
 else assert.ok(m.subarray(400,2800).every(b=>!b));
 if(tail.startsWith('/PLAY')&&!decline){assert.ok(launched);assert.match(output,/2400 bytes intact/)}
}
for(const tail of ['/DEMO','/LAB','/RAM','/PLAY GAME.EXE']){
 exercise(tail);exercise(tail,{vbe:true,cols:40});exercise(tail,{cols:20,decline:true});
}
exercise('/DEMO',{timeout:true});

// /GEND reuses ramSurvey and ramRow even though it does not run the
// dialog. Simulate a process MCB followed by one free block, then a
// complete set of timing and memory counters returned by RDPINFO.
for(const cmd of ['/GMON','/GEND','/MARK','/STAT']){
 const {cpu,m,until}=guest(' '+cmd);let closed=false,output='',code;
 const first=psp-1,free=0x4000,left=0xa000-free-1;
 cpu.mem.writeUInt16LE(first,0x1102);
 cpu.mem[first*16]=77;cpu.mem.writeUInt16LE(psp,first*16+1);
 cpu.mem.writeUInt16LE(free-psp,first*16+3);
 cpu.mem[free*16]=90;cpu.mem.writeUInt16LE(left,free*16+3);
 cpu.bios.interrupt=(n,c)=>{
  if(n===0x12){c.ax=640;return}
  assert.equal(n,0x21);c.flag(1,false);
  if(c.ah===0x30){c.al=6;return}
  if(c.ah===0x52){c.es=0x110;c.bx=4;return}
  if(c.ax===0x3d02){c.ax=7;return}
  if(c.ax===0x4400){c.dx=0x80;return}
  if(c.ax===0x4402&&c.cx===77){
   assert.equal(c.dx,at('control'));c.ax=77;return
  }
  if(c.ax===0x4403){
   assert.equal(c.cx,cmd==='/MARK'?8:16);
   assert.equal(m.toString('ascii',c.dx,c.dx+8),'RB25MARK');
   if(c.cx===16)assert.deepEqual([8,10,12,14].map(n=>m.readUInt16LE(c.dx+n)),[first,0xa000,left,left]);
   c.ax=c.cx;return
  }
  if(c.ax===0x4402){
   assert.equal(c.dx,at('measureData'));assert.equal(c.cx,cmd==='/STAT'?24:42);
   const block=m.subarray(c.dx,c.dx+c.cx);
   block.write('RB25');block.writeUInt16LE(1,4);block.writeUInt32LE(4294967295,8);block.writeUInt32LE(45893,12);
   if(c.cx===42)[first,0xa000,left,left,0,89,24,8,0].forEach((v,i)=>block.writeUInt16LE(v,24+i*2));
   c.ax=c.cx;return
  }
  if(c.ah===9){output+=m.toString('ascii',c.dx,m.indexOf(36,c.dx));return}
  if(c.ah===0x3e){closed=true;return}
  assert.equal(c.ah,0x4c);code=c.al;
 };
 until(()=>code!==undefined);assert.equal(code,0,cmd+' '+output);assert.ok(closed);
 if(cmd==='/GEND'||cmd==='/STAT'){assert.match(output,/4294967295/);assert.match(output,/45893/)}
 if(cmd==='/GEND'){assert.match(output,/Start = End/);assert.match(output,/Samples + = 89/)}
}
// EMS and snapshot reporting use a single vector/descriptor check.
for(const [vector,tag,found] of [[0,'EMMXXXX0',false],[0xf000,'EMMXXXX0',false],
 [0x500,'EMMXXXX0',true],[0x500,'EMMXXXX1',false],[0x500,'BADXXXXX',false]]){
 const {cpu,m,call}=guest('');let calls=0;cpu.ds=cpu.es=seg;
 cpu.mem.write(tag,vector*16+10,'ascii');
 cpu.bios.interrupt=(n,c)=>{
  if(n===0x21&&c.ah===0x35){c.es=c.al===0x67?vector:0;c.bx=0;return}
  if(n===0x2f){c.al=0;return}
  assert.equal(n,0x67);assert.ok(found);calls++;
  if(c.ah===0x46)c.al=0x40;
  if(c.ah===0x42){c.bx=15;c.dx=30}
  c.ah=0;
 };
 call('initWork139');call('checkEms');call('snapServices');
 assert.equal(calls,found?3:0);
 assert.equal(m[at('plain')+62],Number(found));
 assert.equal(m.toString('ascii',at('freeE'),at('freeE')+4),found?'000F':'0000');
}

// Feed 1.39 through the previous version's emulated serial matrix. Raw
// calls bypass the PSP dispatch, so run the workspace initializer explicitly.
function fixture(file,adapt){
 const name=path.resolve(__dirname,file),source=fs.readFileSync(name,'utf8');
 const mod=new Module(name,module);mod.filename=name;mod.paths=module.paths;
 mod._compile(adapt(source),name);return mod.exports;
}
function swap(s,start,text){assert.ok(s.includes(start),start);return s.replace(start,text)}
fixture('test-rdpcon138.js',s=>{
 const begin=s.indexOf(' const fs='),end=s.indexOf(' const at=',begin);
 assert.ok(begin>=0&&end>begin);
 s=s.slice(0,begin)+" const app=require('./build-rdpcon139').build();\n"+s.slice(end);
 s=swap(s,'if(require.main===module){','{');
 s=swap(s,"  m[at('cmd')]=5;","  call('initWork139');m[at('cmd')]=5;");
 s=swap(s,"cpu.ip=at('choosePort');cpu.push(0xffff);cpu.push(at('upMain'));",
  "cpu.ip=at('initWork139');cpu.push(0xffff);cpu.push(at('upMain'));cpu.push(at('choosePort'));");
 return swap(s,'1.38 matches 1.36 apart from version.','1.39 virtual UART.');
});
fixture('test-apply-exe190.js',s=>swap(swap(s,'build-rdpcon138','build-rdpcon139'),
 'out.readUInt16LE(40),138','out.readUInt16LE(40),139').replaceAll('1.38','1.39'));

// The saved dialog labels and parser are unrelated to the packet buffer.
// Confirm that one 64-byte snapshot frame and its empty final frame are
// byte-identical, and that /DHCP emits the original discovery template.
function wire(binary){
 const cpu=new CPU({}),m=cpu.mem.subarray(base,base+65536);
 const a=name=>binary.symbols.get(name);
 cpu.cs=cpu.ds=cpu.es=cpu.ss=seg;cpu.sp=binary.out.readUInt16LE(16);
 binary.image.copy(m);
 const call=name=>{cpu.ip=a(name);cpu.push(0xffff);while(cpu.ip!==0xffff){
  if(cpu.steps>1000000)assert.fail(cpu.state);cpu.step()
 }};
 if(binary===app)call('initWork139');
 const peer=serialPeer(cpu,{},()=>null);
 cpu.bios.interrupt=(n,c)=>{assert.equal(n,0x21);assert.equal(c.ah,0x2c);c.dh=39;c.dl=15};
 m.writeUInt16LE(1,a('uart'));m[a('serialMode')]=25;call('choosePort');
 for(let i=0;i<64;i++)m[a('plain')+i]=(i*13+172)&255;
 m.writeUInt16LE(64,a('nbyte'));call('emitSnap');call('emitSnap');
 const frames=peer.finish().frames;
 assert.equal(frames.length,2);assert.equal(frames[0].length,151);
 assert.equal(frames[1].length,23);
 m.set([2,20,88,99,117,150],a('myMAC'));call('makeDiscovery');
 return {frames,packet:m.subarray(a('dhPacket'),a('dhPacket')+355)};
}
assert.deepEqual(wire(app),wire(old));

// The same signed-update validation code runs with fully independent
// scratch arrays. Check executable version order, read boundaries and
// rejection of synthetic unsigned packages. No installation or signing.
const {check,envelope,sys}=fixture('test-rdpcon133.js',s=>{
 const end=s.indexOf('for(const n of [1023,1024');assert.ok(end>0);
 return swap(s.slice(0,end),"  invoke('upMain',at('upReady'));",
  "  if(app.symbols.has('initWork139'))invoke('initWork139');\n  invoke('upMain',at('upReady'));")+
  '\nmodule.exports={check,envelope,sys};\n';
});
const blocks={blocks:true},upgrade=envelope(app.out,1,139);
check(old,upgrade,true,blocks);check(app,upgrade,false,blocks);
check(app,envelope(old.out,1,138),false,blocks);
const future=Buffer.from(app.out);future.writeUInt16LE(140,40);
check(app,envelope(future,1,140),true,blocks);
check(app,envelope(future,1,141),false,blocks);
const biggest=envelope(sys(32768),2,195);
assert.ok(biggest.length>app.out.length);
check(app,biggest,true,blocks);
check(app,biggest,false,{blocks:true,badSig:true});
console.log('RDPCON 1.39. 20 dispatch paths, 13 dialog and RAM exercises, packet templates, 1.38 upgrade and maximum SYS envelope passed.');
