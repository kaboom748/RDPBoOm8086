'use strict';
// Record real guest output in memory. Only WebSocket payloads and TCP
// sequence numbers are needed to replay the eight sweeps in a browser.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {fixture}=require('./tcp-fixture');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const decoder=[read('delta-vm.js').split('function textLab(')[0],read('stream-rx.js'),read('net-rx.js')].join('\n');
const receiver=new Function(decoder+'\nreturn netReceiver;')();
const cols=80,rows=25,scoreRow=9,prompt='C:\\ARCADE>',cursor={x:prompt.length,y:21};
function screen(rev,page){
  const out=Buffer.alloc(2*cols*rows);
  function put(y,x,text,color=0x1f){
    assert.ok(x>=0&&x+text.length<=cols);
    for(let i=0;i<text.length;i++)out.writeUInt16LE(color*256+text.charCodeAt(i),2*(y*cols+x+i));
  }
  const bar=(y,color)=>put(y,0,' '.repeat(cols),color);
  for(let y=0;y<rows;y++)bar(y,0x1f);
  bar(0,0x70);
  put(0,2,' File    View    Sort    Options    Help ',0x70);
  put(0,61,'ARCADE MANAGER',0x70);
  put(2,3,'C:\\ARCADE',0x1e);
  put(2,63,'PAGE 0'+page+'   DOS',0x1b);
  const rule=y=>put(y,2,'-'.repeat(76),0x1b);
  rule(3);
  put(4,4,'NAME                    SIZE        MODIFIED          DESCRIPTION',0x1b);
  const files=[
    ['..','<DIR>','08-12-91','Parent directory'],
    ['SAVES','<DIR>','12-17-92','Saved games'],
    ['ARCADE.EXE','64,352','12-17-92','Game launcher'],
    ['LEVELS.DAT','32,768','12-16-92','Map data'],
    ['SCORES.DAT','1,024','12-17-92','Revision '+String(rev).padStart(2,'0')],
    ['SETUP.EXE','8,704','09-12-92','Configuration'],
    ['SOUND.CFG','128','09-12-92','PC speaker'],
    ['README.TXT','2,048','06-21-92','Instructions']
  ];
  for(const [i,[name,size,date,description]] of files.entries()){
    const y=5+i,selected=y===scoreRow;
    if(selected)put(y,2,' '.repeat(76),0x30);
    put(y,4,name,selected?0x30:i<2?0x1e:0x1f);
    put(y,21,size.padStart(11),selected?0x30:0x1f);
    put(y,40,date,selected?0x30:0x1b);
    put(y,58,description,selected?0x30:0x1f);
  }
  rule(17);
  put(18,4,'6 files     2 directories',0x1b);
  put(18,53,'109,024 bytes in files',0x1b);
  for(let y=20;y<=23;y++)bar(y,0x07);
  put(cursor.y,0,prompt,0x0f);
  bar(24,0x30);
  ['Help','Menu','View','Edit','Copy','Move','MkDir','Delete','Sort','Quit'].forEach((text,i)=>{
    put(24,i*8,String(i+1).padStart(2),0x0f);
    put(24,i*8+2,text,0x30);
  });
  return out;
}
function record(lean=true,fixed=false){
  const f=fixture(lean,{fixed}),rx=receiver(),events=[];
  const get=k=>f.mem[f.pos(k)];
  const video=page=>f.cpu.mem.subarray(0xb8000+4096*page,0xb8000+4096*page+2*cols*rows);
  let page=1,rev=1;
  video(1).set(screen(1,1));video(0).set(screen(3,0));
  function select(p){
    page=p;
    f.mem.set([3,page,cols,rows,0,16*page,0,128,2-page,0],f.pos('tdSource'));
  }
  function edit(n){
    const at=2*cols*scoreRow;
    video(page).set(screen(n,page).subarray(at,at+2*cols),at);
    rev=n;
  }
  function sweep(title,note,expected,{reopen=false,lose=false,flip=false,show=false}={}){
    if(reopen){
      f.live();rx.reset();select(page);
      f.mem[f.pos('tdAccess')]=1;
    }
    const firstPage=page,old=rx.front,expectedScreen=Buffer.from(video(page));
    const packets=[],sent=[];
    function save(kind,r){
      packets.push({kind,seq:r.seq,bytes:r.payload.toString('base64'),rev});
    }
    f.cpu.dx=show?cursor.y*256+cursor.x:0xffff;
    assert.equal(f.call('ntStart'),undefined);
    assert.equal(get('ntActive'),1);assert.equal(get('txState'),1);
    for(let i=0;i<rows+3&&get('txState');i++){
      const r=f.tick();
      if(!r)continue;
      assert.equal(r.seq,f.ack);assert.equal(r.ack,f.seq);
      if(r.flags===0x14){
        assert.ok(flip);assert.equal(r.payload.length,0);
        assert.equal(f.state,0);assert.equal(get('ntActive'),0);
        save('reset',r);
        assert.equal(rx.finish(),false);assert.equal(rx.front,old);
        break;
      }
      assert.equal(r.flags,0x18);assert.equal(f.state,5);
      const final=!!(r.payload[0]&128);
      assert.equal(r.payload[0],(sent.length?0:2)+(final?128:0));
      if(!final){
        const at=(r.payload[1]===126?4:2)+(sent.length?0:20);
        sent.push(r.payload[at]);
      }
      save(final?'commit':lose?'lost':'row',r);
      assert.equal(rx.push(r.payload),true);assert.equal(rx.front,old);
      f.advance(r);
      if(!final&&lose){
        // The peer received the row. Delay only its ACK, then discard
        // the duplicate by sequence number before WebSocket processing.
        edit(3);
        assert.equal(f.tick(35),undefined);
        const retry=f.tick(1);
        assert.deepEqual(retry,r);
        save('retry',retry);
      }
      assert.equal(f.send(),undefined);assert.equal(f.state,6);
      if(!final&&flip){
        select(0);rev=3;
      }
    }
    assert.equal(get('txState'),0);assert.deepEqual(sent,expected);
    assert.equal(rx.front,old);
    if(flip){
      assert.deepEqual(packets.map(p=>p.kind),['row','reset']);
      assert.deepEqual(Buffer.from(old.bytes),screen(3,1));
    }else if(expected.length||show){
      assert.equal(packets.at(-1).kind,'commit');
      assert.equal(rx.finish(),true);assert.equal(rx.front.full,reopen);
      assert.equal(rx.front.count,expected.length);assert.equal(rx.front.page,firstPage);
      assert.deepEqual(rx.front.cursor,show?cursor:null);
      assert.deepEqual(Buffer.from(rx.front.bytes),expectedScreen);
      if(lose){
        assert.deepEqual(packets.map(p=>[p.kind,p.rev]),[['lost',2],['retry',3],['commit',3]]);
        assert.deepEqual(expectedScreen,screen(2,1));
        assert.deepEqual(video(page),screen(3,1));
      }
    }else{
      assert.equal(packets.length,0);assert.equal(rx.pending,0);
      assert.deepEqual(Buffer.from(old.bytes),expectedScreen);
    }
    events.push({title,note,packets,page:firstPage,reopen,rev,count:flip?0:expected.length});
  }
  const all=Array.from({length:rows},(_,i)=>i);
  sweep('First screen','All 25 rows come from page 1, starting 4,096 bytes into color memory.',all,{reopen:true});
  edit(2);
  sweep('Lost ACK','After 36 ticks the guest repeats revision 02 byte for byte. Video memory already holds 03.',[scoreRow],{lose:true});
  sweep('Next edit','The next scan sends revision 03 in a single row.',[scoreRow]);
  sweep('Idle scan','No cells or cursor moved. The guest sends no data.',[]);
  sweep('Row repair','The guest refreshes one unchanged row as a periodic check.',[1]);
  sweep('Cursor only','The cursor appears at the prompt without sending any rows.',[],{show:true});
  edit(4);
  sweep('Page flip','Page 0 becomes active before the footer. The receiver discards revision 04.',[scoreRow],{show:true,flip:true});
  sweep('Recovery','A new session sends all 25 rows from page 0.',all,{reopen:true,show:true});
  return events;
}
module.exports={record,decoder};
if(require.main===module){
  const events=record(),packets=events.flatMap(e=>e.packets);
  console.log(events.length,'sweeps,',packets.length,'packets,',
    packets.reduce((sum,p)=>sum+Buffer.byteLength(p.bytes,'base64'),0),'WebSocket bytes,',
    events.reduce((sum,e)=>sum+e.count,0),'committed rows.');
}
