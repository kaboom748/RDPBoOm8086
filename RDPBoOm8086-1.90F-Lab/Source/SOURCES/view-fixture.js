'use strict';
// Private 8086-only test peer. The prompt paints the same synthetic VRAM
// the guest scans later. Nothing here reads a host key, screen or adapter.
const assert=require('node:assert/strict');
const {fixture}=require('./tcp-fixture');
const key='0123456789ABCDEF'.repeat(2); // Fixed, public dummy value.
const F10=0x4400,ESC=0x011b;
const images=new Map();
function image(lean){
  if(!images.has(lean))images.set(lean,require('./build-view').build(lean).guest);
  return images.get(lean);
}
function request(token=key,route='view'){
  const protocol=token?['Sec-WebSocket-Protocol: k'+token]:[];
  return Buffer.from(['GET /'+route+' HTTP/1.1','Host: 192.0.2.92:8086',
    'Connection: Upgrade','Upgrade: websocket','Origin: null',
    'Sec-WebSocket-Version: 13','Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
    ...protocol,'',''].join('\r\n'));
}
function handshake(token=key){
  return Buffer.from(['HTTP/1.1 101 Switching Protocols','Upgrade: websocket',
    'Connection: Upgrade','Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=',
    ...(token?['Sec-WebSocket-Protocol: k'+token]:[]),'',''].join('\r\n'));
}
function textFrame(s){
  const bytes=Buffer.from(s,'ascii');
  assert.ok(bytes.length<=125);
  return Buffer.concat([Buffer.from([0x81,bytes.length]),bytes]);
}
function viewFixture(o={}){
  const lean=o.lean??true,guest=o.guest??image(lean);
  const mode=o.mode??3,cols=o.cols??(mode<2?40:80),rows=o.rows??25;
  const stride=o.stride??Math.ceil((cols*rows*2)/1024)*1024;
  const page=o.page??(mode===7?0:1),origin=page*stride;
  const start=(mode===7?0xb0000:0xb8000)+origin;
  const physicalKey=o.key??key,keys=(o.keys??[[48,F10]]).slice();
  const stats={reads:0,writes:0,ticks:0,feedback:0,prompt:'',result:'',taken:[],tones:[],videoBytes:0,modeQueries:0};
  if(o.foreground){stats.polls=[];stats.innerKeys=[]}
  if(o.keyStore!==undefined)stats.keyStores=[];
  // Optional, synthetic INT 33h driver. Track raw cursor requests separately
  // from the position the driver actually exposes to the DOS application.
  const mouse=o.mouse?{x:0,y:0,type:4,buttons:0,vector:0xf000,version:0x0705,
    irq:12,stepX:1,stepY:1,maxX:32767,maxY:32767,...o.mouse}:undefined;
  if(mouse){stats.mouseCalls=[];stats.mouseMoves=[]}
  function mouseService(c){
    assert.ok(mouse,'Unexpected mouse request');
    assert.ok(o.route==='desk'||o.route==='click'||o.route==='text','Mouse access on a non-mouse route');
    assert.equal(get('vwState'),3);assert.equal(get('tdAccess'),1);
    assert.equal(get('vwApproved'),1);assert.equal(get('vwStop'),0);
    if(o.serialReceipts&&get('skLive')===1&&get('txState')===2){
      assert.equal(get('tcpState'),6,'Serial fragment has no ACK yet');
      assert.equal(get('ltIRQ'),0,'Mouse service called from IRQ');
      assert.equal(get('slBusy'),0,'UART framing still owns video data');
      assert.equal(get('idleLock'),1,'No serialized foreground');
    }else assert.equal(get('txState'),0,'Mouse call inside text transfer');
    assert.equal(ram[0x449],mode);assert.equal(ram[0x462],page);
    assert.equal(mem16(0xce),0xf000,'Mouse vector changed');
    stats.mouseCalls.push(c.ax);
    if(c.ax===0x24){
      if(!mouse.iret){c.bx=mouse.version;c.ch=mouse.type;c.cl=mouse.irq}
      if(mouse.rejected)c.ax=0xffff;
    }else if(c.ax===3){
      if(!mouse.missing){c.cx=mouse.x;c.dx=mouse.y;c.bx=mouse.buttons}
    }else{
      assert.equal(c.ax,4,'Mouse reset, visibility, button or callback request');
      assert.ok(c.cx<32768&&c.dx<32768,'Signed target outside supported range');
      assert.equal(mouse.buttons&7,0,'Movement while local button held');
      stats.mouseMoves.push([c.cx,c.dx]);
      if(!mouse.noMotion){
        mouse.x=Math.floor(Math.min(c.cx,mouse.maxX)/mouse.stepX)*mouse.stepX;
        mouse.y=Math.floor(Math.min(c.dx,mouse.maxY)/mouse.stepY)*mouse.stepY;
      }
      // Function 4 has no documented return values.
      c.cx=0x2222;c.dx=0x3333;c.bx=0x1111;
    }
    if(mouse.clobber){c.ds=0x78ee;c.es=0x0090;c.bp=0x9752;c.di=0x177d}
    if(o.afterMouse)o.afterMouse({f,stats,ram,mouse});
  }
  let gate=o.speaker??0xa0,low=null;
  function location(){
    const at=mem16(0x450+2*page),x=at&255,y=at>>>8;
    assert.ok(x<cols&&y<rows,'BIOS cursor outside text page');
    return 2*(y*cols+x);
  }
  function status(fn){
    const word=keys.length&&keys[0][0]<=stats.ticks?keys[0][1]:undefined;
    stats.polls.push([fn,word]);return word;
  }
  function interrupt(n,c){
    if(n===0x33&&c.ss===0x5800){
      assert.ok(mouse);stats.applicationReads=(stats.applicationReads||0)+1;
      if(c.ax===3){c.bx=mouse.buttons;c.cx=mouse.x;c.dx=mouse.y}
      else if(c.ax===0x24){c.bx=mouse.version;c.ch=mouse.type;c.cl=mouse.irq}
      else if(c.ax===4){
        assert.equal(o.route,'text');
        assert.equal(c.cx>>>15,0);assert.equal(c.dx>>>15,0);
        assert.equal(mouse.buttons&7,0);
        assert.equal(ram[0x449],mode);assert.equal(ram[0x462],page);
        assert.equal(get('vwStop'),0);
        stats.mouseMoves.push([c.cx,c.dx]);
        if(!mouse.noMotion){
          mouse.x=Math.floor(Math.min(c.cx,mouse.maxX)/mouse.stepX)*mouse.stepX;
          mouse.y=Math.floor(Math.min(c.dx,mouse.maxY)/mouse.stepY)*mouse.stepY;
        }
        if(mouse.clobber){c.ds=0x78ee;c.es=0x0090;c.bp=0x9752;c.di=0x177d}
        if(o.afterDrag)o.afterDrag({f,stats,ram,mouse});
      }
      return;
    }
    assert.equal(c.ss,seg);
    assert.equal(get('idleLock'),1,'BIOS call outside serialized visit');
    assert.ok([2,3].includes(get('lanSlot'))||guest.symbols.has('skLive')&&get('skLive')===1&&get('lanSlot')===0);
    if(n===0x33)return mouseService(c);
    if(n===0x16){
      if(o.foreground)stats.innerKeys.push(c.ah);
      if(c.ah===5&&stats.keyStores){
        // Optional virtual BIOS insert. No host keyboard or interrupt hooks.
        assert.equal(c.al,255,'Missing unsupported BIOS sentinel');
        assert.equal(get('vwState'),3);assert.equal(get('tdAccess'),1);
        assert.equal(get('vwApproved'),1);assert.equal(get('vwStop'),0);
        assert.equal(ram[0x449],mode);assert.equal(ram[0x462],page);
        stats.keyStores.push(c.cx);c.al=o.keyStore;
        if(c.al===0){
          const tail=mem16(0x41c);
          assert.equal(tail,mem16(0x41a),'Physical key pending');
          assert.ok(tail>=0x1e&&tail<=0x3c&&!(tail&1));
          ram.writeUInt16LE(c.cx,0x400+tail);
          ram.writeUInt16LE(tail===0x3c?0x1e:tail+2,0x41c);
        }
        return;
      }
      assert.ok(c.ah===0||c.ah===1);
      const ready=keys.length&&keys[0][0]<=stats.ticks;
      if(c.ah===1){c.flag(64,!ready);if(ready)c.ax=keys[0][1];return}
      assert.ok(ready,'Guest attempted blocking read');
      c.ax=keys.shift()[1];stats.taken.push(c.ax);return;
    }
    assert.equal(n,0x10);
    if(c.ah===15){
      stats.modeQueries++;
      c.al=o.biosMode??ram[0x449];c.ah=cols;c.bh=ram[0x462];return;
    }
    if(c.ax===0x1a00){
      if(!o.legacy){c.al=0x1a;c.bx=o.dcc??(mode===7?1:8)}
      return;
    }
    if(c.ax===0x1130){if(!o.legacy){c.dl=rows-1;c.cx=rows===25?16:8}return}
    if(c.ax===0x4f03){c.ax=0x014f;return}
    assert.equal(ram[0x449],mode,'Text operation after mode change');
    assert.notEqual(c.ah,5,'BIOS page switch');
    if(c.ah===1){ram.writeUInt16LE(c.cx,0x460);return}
    assert.equal(c.bh,page,'Inactive BIOS page');
    if(c.ah===3){c.cx=mem16(0x460);c.dx=mem16(0x450+2*page);return}
    if(c.ah===2){ram.writeUInt16LE(c.dx,0x450+2*page);location();return}
    if(c.ah===8){stats.reads++;c.ax=pixels.readUInt16LE(location());return}
    if(c.ah===9){
      const at=location();
      assert.ok(c.cx>0&&at/2%cols+c.cx<=cols,'BIOS write extends past row');
      for(let i=0;i<c.cx;i++)pixels.writeUInt16LE((c.bl<<8)|c.al,at+2*i);
      stats.writes+=c.cx;return;
    }
    assert.fail('Unexpected video operation '+c.state);
  }
  function input(p){assert.equal(p,0x61);return gate}
  function out(p,v){
    if(p===0x43){assert.equal(v,0xb6);low=null;return}
    if(p===0x42){
      if(low===null)low=v;
      else{stats.tones.push(low+(v<<8));low=null}
      return;
    }
    assert.equal(p,0x61);assert.equal(v&0xfc,gate&0xfc);gate=v;
  }
  function watch(c,pc,elapse){
    if(c.cs!==seg)return;
    if(c.ip===loop||c.ip===feedback){
      assert.ok(c.flags&512);
      if(c.ip===loop&&stats.ticks===30)stats.prompt=visibleText();
      if(c.ip===feedback&&stats.feedback++===0)stats.result=visibleText();
      assert.ok(++stats.ticks<640,'Guest prompt timeout');
      elapse();
      if(o.duringPrompt)o.duringPrompt({f,stats,ram,keys});
    }
    if(o.watch)o.watch(c,pc,elapse);
  }
  const f=fixture(lean,{fixed:!!o.fixed,bootStack:!!o.bootStack,service:true,guest,now:o.now,mss:o.mss,synOptions:o.synOptions,
    foreground:o.foreground,devices:{interrupt,input,out,watch,status}});
  const {mem,pos,cpu}=f,ram=cpu.mem,seg=cpu.cs,get=k=>mem[pos(k)];
  const mem16=n=>ram.readUInt16LE(n);
  if(mouse)ram.writeUInt16LE(mouse.vector,0xce);
  if(stats.keyStores){ram.writeUInt16LE(0x1e,0x41a);ram.writeUInt16LE(0x1e,0x41c)}
  const loop=pos('popLoop'),feedback=pos('popFeedback');
  assert.ok(!physicalKey||/^[0-9A-F]{32}$/.test(physicalKey));
  if(physicalKey)mem.write(physicalKey,pos('wsKeyText'),'ascii');
  ram[0x449]=mode;ram.writeUInt16LE(cols,0x44a);ram.writeUInt16LE(stride,0x44c);
  ram.writeUInt16LE(origin,0x44e);ram[0x462]=page;ram[0x484]=o.legacy?0:rows-1;
  ram.writeUInt16LE(o.shape??0x0607,0x460);
  ram.writeUInt16LE(o.cursor??((rows-2)<<8)|(cols-8),0x450+2*page);
  ram.writeUInt16LE(mode===7?0x3b4:0x3d4,0x463);
  ram[0x465]=mode===7?0x29:0x09;
  const pixels=ram.subarray(start,start+2*cols*rows);
  const visibleText=()=>String.fromCharCode(...pixels.filter((_,i)=>!(i&1)));
  // Compare the entire video aperture to catch accidental changes on
  // hidden pages, not just differences in the visible rectangle.
  ram.fill(0xa5,0xa0000,0xc0000);
  for(let i=0;i<cols*rows;i++)pixels.writeUInt16LE(((i%7+1)<<8)|(0x21+i%90),i*2);
  const original=Buffer.from(ram.subarray(0xa0000,0xc0000)),bda=Buffer.from(ram.subarray(0x450,0x462));
  const read=cpu.rd.bind(cpu);
  cpu.rd=(a,w=2)=>{
    if(a>=0xa0000&&a<0xc0000){
      assert.ok(a>=start&&a+w<=start+pixels.length,'Read outside the visible page');
      if(o.consentVideo&&get('pfActive'))return read(a,w);
      assert.equal(get('tdAccess'),1,'Read before local consent');
      assert.equal(get('vwState'),3,'Read outside an active session');
      stats.videoBytes+=w;
    }
    return read(a,w);
  };
  function restored(){
    assert.ok(ram.subarray(0xa0000,0xc0000).equals(original),'Prompt left changed video memory');
    assert.deepEqual(ram.subarray(0x450,0x462),bda,'Prompt left a changed cursor');
    assert.equal(gate,o.speaker??0xa0,'Prompt leaked speaker gate');
  }
  function timer(flags,idle=true){
    // A single real guest timer IRQ between idle calls. Restore the
    // modifier flags before DOS resumes. tick(1) advances peer time too.
    const saved=cpu.r.slice(),prior=ram[0x417],before=mem.readUInt32LE(pos('lanTicks'));
    cpu.wr(0x1c*4,pos('lanTimer'));cpu.wr(0x1c*4+2,seg);
    mem.writeUInt32LE(0xe0000230,pos('lanPriorTimer'));
    cpu.ss=0x5800;cpu.ds=0x4400;cpu.es=0x6100;cpu.flags=0xf6d7;
    cpu.cs=0x3300;cpu.ip=0x1610;cpu.ax=0xe841;
    const caller=cpu.r.slice(),end=cpu.steps+100;
    ram[0x417]=flags;cpu.int(0x1c);
    while(cpu.cs!==caller[9]||cpu.ip!==caller[12]){
      assert.ok(cpu.steps<end&&(cpu.cs===seg||cpu.pc===0xe0230));
      cpu.step();
    }
    assert.deepEqual(cpu.r,caller);cpu.r.set(saved);ram[0x417]=prior;
    assert.equal(mem.readUInt32LE(pos('lanTicks')),(before+1)>>>0);
    assert.equal(get('vwStop'),Number((flags&7)===7&&get('vwState')>=2));
    if(idle)return f.tick(1);
    // IRQ only. Keep the peer clock in step without entering DOS idle.
    f.elapse(1);
  }
  function open(token=physicalKey){
    f.open();
    const r=f.client(request(token,o.route));
    assert.equal(r.flags,0x18);
    assert.deepEqual(r.payload,Buffer.concat([handshake(token),textFrame('WAIT')]));
    assert.equal(stats.ticks,0);assert.equal(stats.videoBytes,0);
    return r;
  }
  function ack(r){f.advance(r);return f.send()}
  function approve(){
    const r=ack(open());
    assert.deepEqual(r.payload,textFrame('READY'));
    assert.equal(get('vwState'),2);
    assert.equal(stats.videoBytes,0);
    restored();
    return r;
  }
  // A separate synthetic text application calls the actual guest vector
  // on its own stack. The private CPU has no host devices or sockets.
  function applicationMouse(fn=3){
    assert.ok(mouse);const saved=cpu.r.slice();
    cpu.cs=0x3400;cpu.ip=0x950;cpu.ds=0x1100;cpu.es=0x6200;cpu.ss=0x5800;
    cpu.sp=0x390;cpu.si=0xceb1;cpu.di=0xf2f1;cpu.bp=0xc010;cpu.flags=0xf6d7;
    cpu.ax=fn;cpu.bx=0x0123;cpu.cx=0x4567;cpu.dx=0x89ab;
    const caller=cpu.r.slice(),end=cpu.steps+300;
    cpu.int(0x33);
    while(cpu.cs!==caller[9]||cpu.ip!==caller[12]){
      assert.ok(cpu.steps<end,'Mouse did not return to caller');
      assert.ok(cpu.cs===seg||cpu.pc===0xf10cc||cpu.pc===0xe0100,'Unexpected mouse entry');
      assert.equal(cpu.ss,0x5800);assert.ok(cpu.sp>=0x350&&cpu.sp<=0x390);
      cpu.step();
    }
    assert.deepEqual(cpu.r.slice(4),caller.slice(4),'Mouse adapter changed caller registers or flags');
    const {ax,bx,cx,dx}=cpu;
    cpu.r.set(saved);return {ax,bx,cx,dx};
  }
  return {f,get,ram,pixels,stats,keys,mouse,cols,rows,page,mode,origin,open,approve,restored,ack,timer,applicationMouse};
}
module.exports={viewFixture,request,handshake,textFrame,key,F10,ESC};
