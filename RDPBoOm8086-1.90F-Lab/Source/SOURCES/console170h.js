// The local 8086 guest produces BIOS words. Mouse status and an explicit
// position, single click or left drag share the locally approved /text connection.
const reader=viewReader(),screen=$('screen'),type=$('type'),held=new Set(),toggled=new Set();
const put=(id,t)=>{const el=$(id),s=String(t);if(el.textContent!==s)el.textContent=s};
let vm,events=0,flags=null,typing=false,phase='idle',socket=null,verified=false;
let resuming=false,barrier=false;
let frames=0,last=0,selected=9,pending=null,queue=[];
const live=()=>phase==='live'&&verified&&flags!==null;
const enabled=()=>live()||phase==='demo';
const interactive=()=>enabled()&&!document.hidden&&!pending?.discard&&!clickBusy();
const now=()=>performance.now();
function info(label,note,style=''){
  put('state',label);$('state').className=style;put('note',note);
}
function hint(note,warning=false){
  put('feedback',note);$('feedback').className=warning?'amber':'';
}
// Requests are serialized with the keyboard. A poll cannot mask a
// keyboard acknowledgement. Only a deliberate, single-cell action moves
// the pointer. The button lamps always show the physical device.
const mouseTypes=['Unavailable','Bus','Serial','InPort','PS/2','HP'];
const buttonLamps=[['leftBtn',1,'Left'],['midBtn',4,'Middle'],['rightBtn',2,'Right']];
let mouse=null,aiming=false,waitingMove=null,mouseNotice='';
// One visible, deliberate click at the last confirmed raw coordinates.
// A poll already in flight may delay a selection for at most 350 ms.
// Once transmitted the only permitted requests are status polls.
const clickButtons=[['sendLeft',1,'Left'],['sendMiddle',4,'Middle'],['sendRight',2,'Right']];
let clickArm=null,waitingClick=null,clickReceipt=null,clickOutcome=null,drag=null;
function clickResult(text,ok=false){
  clickOutcome={text,ok};
  clickReceipt=null;
}
const clickBusy=()=>!!(waitingClick||clickReceipt);
function clearArm(){
  clickArm=null;waitingClick=null;drag=null;
}
function sameTarget(target){
  return mouse&&target.type===mouse.type&&target.x===mouse.x&&target.y===mouse.y&&!mouse.buttons;
}
function chooseClick(target){
  if(pending||!pointerAllowed(range())||!sameTarget(target)||now()-target.at>350){
    clickResult((target.dest?'Drag':'Click')+' cancelled. Check the pointer.');paint();return;
  }
  const {x,y,label,bit,dest}=target;
  if(phase==='demo'){
    const row=Math.floor(y*reader.front.rows/range().height);
    if(dest){
      mouse={...mouse,x:dest.x,y:dest.y};
      if(row>=5&&row<=12&&dest.row>=5&&dest.row<=12)sampleSelect(dest.row,row);
      clickResult('Sample left drag to X '+dest.x+', Y '+dest.y+'.',true);
      paintMouse();return;
    }
    if(bit===1&&row>=5&&row<=12)sampleSelect(row);
    clickResult('Sample '+label.toLowerCase()+' click at X '+x+', Y '+y+'.',true);
    paintMouse();return;
  }
  clickReceipt={label:dest?'Left drag':label+' click',action:dest?'Drag':'Click',at:now(),queuedAt:null};
  const a=dest?dest.x|0x8000:0x8000|bit,b=dest?dest.y:0xffff;
  sendRequest(Uint8Array.of(x,x>>8,y,y>>8,a,a>>8,b,b>>8),{kind:'click'});
  readyHint();paint();
}
function intentional(e){
  return e.isTrusted!==false&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey;
}
$('armClick').addEventListener('click',e=>{
  if(!intentional(e)||!pointerAllowed(range()))return;
  const activate=!clickArm;
  release();mouseNotice='';clickOutcome=null;
  if(activate)clickArm={type:mouse.type,x:mouse.x,y:mouse.y};
  paintMouse();
});
for(const [id,bit,label] of clickButtons)$(id).addEventListener('click',e=>{
  if(!intentional(e)||!clickArm||!pointerAllowed(range())||!sameTarget(clickArm))return;
  const target={...clickArm,bit,label,at:now()};
  clickArm=null;
  if(pending){waitingClick=target;readyHint();paint()}
  else chooseClick(target);
});
// The source remains the last confirmed physical reading. Selecting
// a cell only draws a preview. Confirmation emits one bounded request.
$('drag').addEventListener('click',e=>{
  if(!intentional(e)||!pointerAllowed(range()))return;
  const activate=!drag;
  release();mouseNotice='';clickOutcome=null;
  if(activate)drag={type:mouse.type,x:mouse.x,y:mouse.y,dest:null};
  paintMouse();
});
$('sendDrag').addEventListener('click',e=>{
  if(!intentional(e)||!drag?.dest||!pointerAllowed(range())||!sameTarget(drag))return;
  const target={...drag,at:now()};
  drag=null;
  if(pending){waitingClick=target;readyHint();paint()}
  else chooseClick(target);
});
screen.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&(drag||aiming)){clearArm();aiming=false;paintMouse()}
});
$('mousePanel').addEventListener('keydown',e=>{
  if(!clickArm&&!drag)return;
  if(['Tab','Enter',' '].includes(e.key)&&!e.repeat)return;
  clearArm();paintMouse();
});
$('mousePanel').addEventListener('focusout',e=>{
  if(clickArm&&!$('mousePanel').contains(e.relatedTarget)){clearArm();paintMouse()}
});
function range(){
  const width=Number($('spanX').value),height=Number($('spanY').value);
  if(!reader.front||!Number.isInteger(width)||!Number.isInteger(height)||
     width<reader.front.cols||height<reader.front.rows||width>32768||height>32768)return null;
  return {width,height};
}
function pointerAllowed(span){
  return interactive()&&!!mouse?.type&&!!span&&!mouse.buttons&&
    mouse.x<span.width&&mouse.y<span.height&&!pending?.isLock&&
    (!pending||pending.kind==='poll')&&!waitingMove&&!queue.length;
}
function paintMouse(){
  $('mousePanel').hidden=!enabled();
  const span=range(),driver=mouse?.type,inside=!!(driver&&span&&mouse.x<span.width&&mouse.y<span.height);
  if(!inside||mouse.buttons||!interactive())aiming=false;
  $('move').disabled=!pointerAllowed(span);
  $('move').setAttribute('aria-pressed',String(aiming));
  put('move',aiming?'Cancel move':'Move pointer');
  put('driver',!mouse?'Checking mouse':driver?mouseTypes[driver]+' mouse':'Mouse unavailable');
  put('position',driver?'X '+mouse.x+'  Y '+mouse.y:'—');
  put('dimensions',span?span.width+' × '+span.height:'Check range');
  for(const [id,bit,label] of buttonLamps){
    const down=!!(mouse?.buttons&bit);
    $(id).classList.toggle('lit',down);
    $(id).setAttribute('aria-label',label+' button '+(!driver?'unknown':down?'down':'up'));
  }
  screen.classList.toggle('tracking',inside);
  screen.classList.toggle('aiming',aiming||!!drag);
  if(inside){
    const {cols,rows}=reader.front;
    screen.style.setProperty('--mx',Math.floor(mouse.x*cols/span.width)*100/cols+'%');
    screen.style.setProperty('--my',Math.floor(mouse.y*rows/span.height)*100/rows+'%');
  }
  const available=pointerAllowed(span);
  if(!available){clickArm=null;drag=null}
  $('drag').disabled=!available;
  $('drag').setAttribute('aria-pressed',String(!!drag));
  put('drag',drag?'Cancel drag':'Drag to cell');
  $('dragSet').hidden=$('sendDrag').disabled=!drag?.dest;
  screen.classList.toggle('destination',!!drag?.dest);
  if(drag?.dest){
    screen.style.setProperty('--dx',drag.dest.col*100/reader.front.cols+'%');
    screen.style.setProperty('--dy',drag.dest.row*100/reader.front.rows+'%');
  }
  $('armClick').disabled=!available;
  $('armClick').setAttribute('aria-pressed',String(!!clickArm));
  put('armClick',clickArm?'Cancel click':'Arm one click');
  $('clickSet').hidden=!clickArm;
  for(const [id] of clickButtons)$(id).disabled=!clickArm;
  screen.classList.toggle('clickReady',!!clickArm);
  for(const id of ['spanX','spanY','defaultRange'])$(id).disabled=clickBusy();
  const blocked=!mouse?'Waiting for a DOS mouse report.':!driver?'Keyboard access remains available.':
    !span?'Use whole-number ranges that cover the grid.':!inside?'Position outside the selected range.':
    mouse.buttons?'A local mouse button is down.':'';
  const indication=waitingClick?'Checking the source position.':
    clickReceipt?clickReceipt.label+(clickReceipt.queuedAt===null?' sent. Waiting for DOS.':' queued for a DOS program.'):
    drag?.dest?'Left drag to column '+(drag.dest.col+1)+', row '+(drag.dest.row+1)+'?':
    drag?(mouseNotice||'From yellow, pick a destination cell.'): 
    clickArm?'Choose one button for the yellow cell.':'';
  const message=clickOutcome?[clickOutcome.text,blocked].filter(Boolean).join(' '):blocked||mouseNotice;
  $('moveNote').className=indication||(!blocked&&clickOutcome?.ok)?'ok':message?'amber':'';
  put('moveNote',indication||message||(aiming?'Pick one cell. No click is sent.':
    waitingMove||pending?.kind==='move'?'Waiting for the DOS pointer.':'The yellow outline marks the DOS pointer.'));
}
function resetRange(){
  if(!reader.front)return;
  $('spanX').min=String(reader.front.cols);$('spanY').min=String(reader.front.rows);
  $('spanX').value='640';$('spanY').value=String(reader.front.rows*8);
  rangeChanged();
}
function rangeChanged(){
  clearArm();clickOutcome=null;
  aiming=false;waitingMove=null;mouseNotice='';paintMouse();
}
function resetMouse(){
  clearArm();clickReceipt=null;clickOutcome=null;
  mouse=null;aiming=false;waitingMove=null;mouseNotice='';
  $('spanX').value=$('spanY').value='';$('range').open=false;
  screen.style.setProperty('--mx','');screen.style.setProperty('--my','');
}
function sendRequest(bytes,details){
  if(!live()||!socket||socket.readyState!==1||socket.bufferedAmount>0){
    closeSession('Transport unavailable','Input stopped. Request fresh access before continuing.','amber');return;
  }
  pending={...details,at:now(),discard:false};
  try{socket.send(bytes)}
  catch{closeSession('Send failed','No retry was attempted. Check the DOS PC.','amber');return}
  readyHint();
  paintMouse();
}
function pollMouse(){
  if(!live()||document.hidden||pending||queue.length||socket.bufferedAmount)return;
  if(clickReceipt&&(clickReceipt.queuedAt===null||now()-clickReceipt.queuedAt<500))return;
  sendRequest(new Uint8Array(8).fill(255),{kind:'poll'});
}
function movePointer(target){
  if(!pointerAllowed(range())||pending||mouse.type!==target.type||
     mouse.x!==target.prevX||mouse.y!==target.prevY||now()-target.at>350){
    mouseNotice='Move cancelled. Check the local pointer.';paintMouse();return;
  }
  if(phase==='demo'){
    mouse={...mouse,x:target.x,y:target.y};paintMouse();return;
  }
  const {prevX,prevY,x,y}=target;
  sendRequest(Uint8Array.of(prevX,prevX>>8,prevY,prevY>>8,x,x>>8,y,y>>8),{kind:'move'});
}
function selectCell(event){
  const span=range();
  if((!aiming&&!drag)||!pointerAllowed(span)||event.isTrusted===false||event.button!==0||
      event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  const rect=screen.getBoundingClientRect(),{cols,rows}=reader.front;
  const col=Math.floor((event.clientX-rect.left)*cols/rect.width);
  const row=Math.floor((event.clientY-rect.top)*rows/rect.height);
  if(!(col>=0&&col<cols&&row>=0&&row<rows))return;
  aiming=false;
  const target={type:mouse.type,prevX:mouse.x,prevY:mouse.y,at:now(),
    x:Math.ceil(col*span.width/cols),y:Math.ceil(row*span.height/rows)};
  if(drag){
    if(!sameTarget(drag)){clearArm();paintMouse();return}
    const hereX=Math.floor(mouse.x*cols/span.width),hereY=Math.floor(mouse.y*rows/span.height);
    drag.dest=hereX===col&&hereY===row?null:{col,row,x:target.x,y:target.y};
    mouseNotice=drag.dest?'':'Select a different destination cell.';
    paintMouse();return;
  }
  // If a status poll is already on the wire, compare its result against
  // the original observation before sending. Never queue a second move.
  if(pending){waitingMove=target;paintMouse()}
  else movePointer(target);
}
function mouseReply(data){
  if(!live()||!pending||!['poll','move','click'].includes(pending.kind))throw Error('Unexpected mouse report');
  const type=data[0]&15,code=data[0]&240,buttons=data[1];
  const x=data[2]|data[3]<<8,y=data[4]|data[5]<<8;
  const delayed=pending.expired;
  const kind=pending.kind,receipt=clickReceipt,submitted=waitingMove,chosen=waitingClick;
  if(type>5||buttons>7||(!type&&data.some(n=>n)))throw Error('Invalid mouse report');
  if(receipt){
    const first=receipt.queuedAt===null;
    if(first?kind!=='click':kind!=='poll')throw Error('Unexpected click status');
    if(!type&&first){
      clickResult(receipt.action+' unavailable. Check the driver.');
    }else if(first&&code===128){
      clickResult(receipt.label+' refused. Check the pointer.');
    }else if(code===64){
      receipt.queuedAt=now();
    }else if(!first&&(code===16||code===32)){
      if(code===32)clickResult('DOS read the '+receipt.label.toLowerCase()+'.',true);
      else clickResult(receipt.label+' dropped. Check the DOS app.');
    }else throw Error('Unconfirmed click');
  }else if(kind==='click'||(code!==0&&!(code===128&&kind==='move')))throw Error('Unexpected button status');
  pending=null;waitingMove=null;waitingClick=null;
  if((aiming||clickArm||drag)&&mouse&&(mouse.type!==type||mouse.x!==x||mouse.y!==y||buttons)){
    aiming=false;clickArm=null;drag=null;mouseNotice='The local pointer moved. Select again.';
  }
  mouse={type,buttons,x,y};
  if(kind==='move'&&code===128)mouseNotice='Move refused. Check the local pointer.';
  if(delayed||receipt||chosen){readyHint();paint()}else{readyHint();paintMouse()}
  if(receipt)return;
  if(queue.length)flushKey();
  else if(submitted)movePointer(submitted);
  else if(chosen)chooseClick(chosen);
}
$('move').addEventListener('click',e=>{
  if(e.isTrusted===false||!pointerAllowed(range()))return;
  const activate=!aiming;
  release();aiming=activate;mouseNotice='';clickOutcome=null;paintMouse();
});
screen.addEventListener('click',selectCell);
for(const axis of ['spanX','spanY'])$(axis).addEventListener('input',rangeChanged);
$('defaultRange').addEventListener('click',resetRange);
function resetKeys(){
  stopHold();held.clear();toggled.clear();events=0;
  if(vm)vm.step(5);
  if(flags!==null){
    if(!vm)vm=labEngine(CPU,layout,image);
    if(vm.step(4,flags).mode!==1){
      vm=labEngine(CPU,layout,image);vm.step(4,flags);
    }
  }else vm=null;
}
function waitingRequest(){
  if(pending?.kind==='poll')return clickReceipt?
    'automatic mouse status check for '+clickReceipt.label.toLowerCase():'automatic mouse status check';
  if(pending?.kind==='move')return 'mouse movement';
  if(pending?.kind==='click')return clickReceipt?.action==='Drag'?'mouse drag':'mouse click';
  if(pending?.kind==='key')return pending.isLock?'keyboard lock change':'keyboard key';
  if(clickReceipt)return clickReceipt.action==='Drag'?'mouse drag':'mouse click';
  return 'input request';
}
function readyHint(){
  if(!enabled())return hint('Keyboard disabled until the verified screen and DOS lock flags arrive.');
  const request=waitingRequest();
  if(pending?.expired||clickReceipt?.expired)return hint('DOS has not confirmed the '+request+'. Input is paused. Nothing will be replayed.',true);
  if(clickBusy())return hint('Waiting for DOS: '+request+'. Keyboard paused.');
  if(pending?.discard)return hint('Waiting for DOS: '+request+'. Unsent input was cleared.',true);
  if(pending)return hint('Waiting for DOS: '+request+'.');
  if(typing)return hint('Typing active. Press Esc to release your keyboard.');
  if(phase==='demo')return hint('Try the arrow keys to move the highlight. Lock changes stay in this local sample.');
  hint('Use the on-screen keyboard or choose “Use my keyboard” to type.');
}
function paint(){
  paintMouse();
  const on=interactive();
  type.disabled=$('release').disabled=!on;
  put('type',typing?'Exit typing · Esc':'Use my keyboard');
  type.setAttribute('aria-pressed',String(typing));
  for(const [scan,{b}] of keys){
    const modifier=mods.has(scan),lock=locks.get(scan),pressed=on&&vm.held(scan);
    b.classList.toggle('pressed',pressed);b.classList.toggle('lit',!!(flags&lock));
    b.disabled=!on||scan===183||scan===255;
    if(modifier||lock)b.setAttribute('aria-pressed',String(lock?!!(flags&lock):pressed));
  }
  for(const [id,mask] of [['num',32],['caps',64],['scroll',16]]){
    $(id).classList.toggle('lit',!!(flags&mask));
    $(id).setAttribute('aria-label',id+' lock '+(flags===null?'unknown':flags&mask?'on':'off'));
  }
}
function release(){
  clearArm();
  typing=false;queue.length=0;
  aiming=false;waitingMove=null;
  if(pending?.kind==='key')pending.discard=true;
  resetKeys();readyHint();paint();
}
// A partial RT cancellation and its PAUSE are ordered WebSocket messages.
// Drop all old selections and confirmations before a new page can appear.
function suspend(partial=false){
  phase=partial?'cancel':'paused';resuming=true;barrier=false;verified=false;
  pending=null;flags=null;
  reader.reset();resetMouse();release();
  screen.hidden=true;screen.replaceChildren();$('waiting').hidden=false;
  for(const id of ['size','page','rows'])put(id,'-');
  put('empty','Waiting for a text page');
  info('Paused','The DOS display changed. Input is off until a fresh text page and keyboard status arrive.','amber');
}
// Keep one unresolved request as a barrier. Its late reply cannot trigger
// queued input. A queued click permits read-only status polls, never a retry.
function expireInput(){
  if(pending&&!pending.expired&&now()-pending.at>=5000||
     clickReceipt&&!clickReceipt.expired&&now()-clickReceipt.at>=5000){
    if(pending)pending.expired=pending.discard=true;
    if(clickReceipt)clickReceipt.expired=true;
    release();
  }
}
function closeSession(label='Disconnected',note='Request access to the DOS display, keyboard and mouse, or try the offline sample.',style=''){
  const old=socket;
  socket=null;phase='idle';last=frames=0;verified=resuming=barrier=false;
  pending=null;flags=null;resetMouse();release();
  if(old)try{old.close(1000,'Console closed')}catch{}
  reader.reset();screen.hidden=true;screen.replaceChildren();$('waiting').hidden=false;
  $('host').disabled=$('secret').disabled=false;$('secret').value='';
  $('stop').hidden=true;$('sample').hidden=$('connect').hidden=false;
  put('empty','No screen shared');put('target','DOS display');
  for(const id of ['size','page','rows','last'])put(id,'—');
  put('frames',0);info(label,note,style);
}
function start(demo){
  $('host').disabled=$('secret').disabled=true;$('secret').value='';
  $('stop').hidden=false;$('sample').hidden=$('connect').hidden=true;
  put('stop',demo?'Exit sample':'Disconnect');
}
function active(){
  if(!live())return;
  info('Connected','Access approved on the DOS PC. Disconnect here or use Ctrl and both Shift keys on the DOS PC.','green');
  readyHint();paint();
}
function draw(bytes){
  const prior=reader.front,frame=reader.accept(bytes);
  if(!frame)return suspend(true);
  if(prior&&!frame.desc.every((n,i)=>n===prior.desc[i]))throw Error('Layout changed');
  screen.style.setProperty('--cols',String(frame.cols));screen.style.setProperty('--rows',String(frame.rows));
  if(frame.count&&(drag||waitingClick?.dest)){
    clearArm();mouseNotice='Screen changed. Select the drag again.';readyHint();paint();
  }
  renderDOS(screen,frame);
  $('waiting').hidden=true;screen.hidden=false;
  put('size',frame.cols+' × '+frame.rows);put('page',frame.page);put('rows',frame.count+' / '+frame.rows);
  put('frames',(++frames).toLocaleString('en-US'));
  if(!verified){verified=true;resetRange();active()}
}
function sampleWord(word){
  if(word>>8===255){flags^=word&112;resetKeys();readyHint();return}
  const move=({71:5,72:Math.max(5,selected-1),73:5,79:12,80:Math.min(12,selected+1),81:12})[word>>8];
  if(move===undefined){hint('Key processed locally. Try ↑, ↓, Home or End to move through the sample.');return}
  sampleSelect(move);
}
function sampleSelect(move,start=move){
  selected=move;
  const f=reader.front,bytes=f.bytes.slice();
  for(let y=5;y<=12;y++)for(let x=2;x<78;x++){
    const i=(y*f.cols+x)*2+1;
    if(y>=Math.min(start,move)&&y<=Math.max(start,move))bytes[i]=0x30;
    else if(bytes[i]===0x30)bytes[i]=0x1f;
  }
  renderDOS(screen,{...f,bytes});readyHint();
}
function sampleScreen(){
  if(phase!=='idle')return;
  start(true);phase='demo';flags=0;selected=9;resetKeys();
  draw(Uint8Array.from(atob(sample),x=>x.charCodeAt(0)));
  mouse={type:4,x:152,y:72,buttons:0};
  put('target','Sample · Arcade Manager');put('last','Offline');
  info('Offline sample','Drag the yellow pointer to another file and confirm to select a range. This sample stays offline.','green');
  readyHint();paint();
}
function reject(reason){
  release();hint(reason,true);
}
function dispatch(word,isLock){
  if(!interactive())return;
  if(phase==='demo'){sampleWord(word);return}
  sendRequest(Uint8Array.of(word&255,word>>>8),{kind:'key',isLock});
}
function enqueue(word,isLock=false){
  if(!Number.isInteger(word)||word<=0||word>65535||!interactive())return;
  if(!isLock&&(word>>>8)===255)return;
  if(pending){
    if(pending.isLock||queue[0]?.isLock||isLock&&(pending.kind==='key'||queue.length))return reject('Wait for DOS to confirm the previous action. Unsent keys were discarded.');
    if(queue.length>=4)return reject('DOS has not caught up. Unsent keys were discarded. Check the screen before continuing.');
    queue.push({word,isLock,at:now()});paintMouse();return;
  }
  dispatch(word,isLock);
}
function onFlags(text){
  const next=Number(text[1])<<4,kind=text[0],prior=flags;
  if(kind==='K'){
    if(resuming&&!verified)throw Error('Keyboard status before replacement page');
    if(resuming&&!barrier){
      // A reserved, ordered marker drains every old input request on
      // the driver before the replacement page can receive new input.
      barrier=true;socket.send(Uint8Array.of(255,255));return;
    }
    resuming=false;
    flags=next;
    if(prior===null){resetKeys();active()}
    else if(prior!==next)reject('Lock flags changed on the DOS PC. Check the lights before typing again.');
    return;
  }
  if(pending?.kind!=='key'||prior===null||!live())throw Error('Unexpected acknowledgement');
  const prev=pending;pending=null;flags=next;
  if(kind==='B')return reject('DOS was busy or rejected the key. The unsent queue was cleared. Check the screen before trying again.');
  if(prev.discard||next!==prior||prev.isLock){
    if(next!==prior&&!prev.isLock)return reject('The DOS lock flags changed. Unsent keys were discarded.');
    if(prev.isLock&&!prev.discard){resetKeys();readyHint();paint()}
    else release();
    return;
  }
  flushKey();
}
function flushKey(){
  if(queue.length){
    const key=queue.shift();
    if(now()-key.at>1000)return reject('Queued input expired. Check the screen and resume when ready.');
    dispatch(key.word,key.isLock);
  }else{readyHint();paintMouse()}
}
function step(action,scan){
  clearArm();
  aiming=false;waitingMove=null;
  if(!interactive())return;
  if(locks.has(scan)){
    if(action===1)enqueue(0xff00|locks.get(scan),true);
    return;
  }
  // Renew the local translator when idle, before its 16-bit event counter
  // wraps. This never affects the grant or replays queued input.
  if(action===1&&events>=60000&&held.size===0&&toggled.size===0)resetKeys();
  const event=vm.step(action,scan);events++;
  if(!event.mode)return reject('The local keyboard was reset. Release the keys and resume typing.');
  if(event.kind>=3)return reject('Reset, Break and Pause are blocked. All held modifiers were released.');
  // Repeats are opportunistic. A release must leave no stale repeat in
  // the transmission queue, even behind an unacknowledged status poll.
  if(event.kind===2&&(action!==3||(!pending&&!queue.length)))enqueue(event.word);
}
// A short press sends once on release. A hold starts with a make
// after 400 ms, followed by one repeat every 100 ms while captured.
// Latching modifiers stay independent so a single pointer can chord.
let virtual=null;
function stopHold(commit=false){
  const key=virtual;
  if(!key)return;
  virtual=null;clearTimeout(key.timer);
  if(key.started){
    if(vm&&vm.held(key.scan))step(2,key.scan);
    if(commit)paint();
  }else if(commit)tap(key.scan);
}
function wireKey(b,scan){
  const momentary=!mods.has(scan)&&!locks.has(scan)&&scan!==183&&scan!==255;
  const owns=e=>virtual&&virtual.pointer===e.pointerId&&virtual.scan===scan;
  const inside=e=>{
    const r=b.getBoundingClientRect();
    return e.clientX>=r.left&&e.clientX<r.left+r.width&&e.clientY>=r.top&&e.clientY<r.top+r.height;
  };
  b.addEventListener('click',e=>{
    if(e.isTrusted===false||momentary&&e.detail>0&&b.setPointerCapture)return;
    tap(scan);
  });
  if(!momentary||!b.setPointerCapture)return;
  b.addEventListener('pointerdown',e=>{
    if(e.isTrusted===false||!interactive()||e.button!==0||e.isPrimary===false||virtual)return;
    if(typing)release();
    if(!interactive())return;
    try{b.setPointerCapture(e.pointerId)}catch{return}
    clearArm();aiming=false;waitingMove=null;paintMouse();
    const key=virtual={pointer:e.pointerId,scan,started:false};
    const repeat=()=>{
      if(virtual!==key||!interactive())return;
      const edge=key.started?3:1;
      key.started=true;step(edge,scan);
      if(virtual!==key)return;
      paint();key.timer=setTimeout(repeat,100);
    };
    key.timer=setTimeout(repeat,400);
  });
  b.addEventListener('pointerup',e=>{
    if(!owns(e))return;
    stopHold(e.isTrusted!==false&&inside(e));paint();
  });
  b.addEventListener('pointermove',e=>{
    if(owns(e)&&(!inside(e)||!(e.buttons&1))){stopHold();paint()}
  });
  for(const name of ['lostpointercapture','pointercancel'])b.addEventListener(name,e=>{
    if(owns(e)){stopHold();paint()}
  });
  b.addEventListener('contextmenu',e=>{if(virtual?.scan===scan)e.preventDefault()});
}
function tap(scan){
  if(!interactive()||scan===183||scan===255)return;
  if(typing)release();
  if(!interactive())return;
  if(mods.has(scan)){
    if(toggled.delete(scan))step(2,scan);
    else{step(1,scan);if(interactive())toggled.add(scan)}
  }else{step(1,scan);step(2,scan)}
  paint();
}
function keyEvent(e){
  if(!typing||!interactive()||document.activeElement!==type||e.isTrusted===false)return;
  if(e.code==='Tab'){release();return}
  e.preventDefault();
  if(e.code==='Escape'||e.isComposing||e.metaKey){release();return}
  const scan=physical.get(e.code);
  if(!scan||scan===183||scan===255)return;
  if(e.type==='keydown'){
    if((scan===211||scan===83)&&e.ctrlKey&&e.altKey)return reject('Reset is blocked. All held modifiers were released.');
    if(e.repeat){if(held.has(scan))step(3,scan)}
    else if(!held.has(scan)){step(1,scan);if(typing)held.add(scan)}
  }else if(held.delete(scan))step(2,scan);
  paint();
}
function receive(data){
  if(phase==='live')expireInput();
  if(typeof data==='string'){
    if(data==='WAIT'&&phase==='request'){
      phase='waiting';put('empty','Waiting for F10 on the DOS PC');
      info('Local approval','Confirm LAN TEXT on the DOS PC. Wait for Allow once and press F10.','amber');
    }else if(data==='DENIED'&&phase==='waiting'){
      closeSession('Declined','The DOS PC declined this session.','amber');return;
    }else if(data==='READY'&&(phase==='waiting'||phase==='paused')){
      phase='live';put('empty',resuming?'Verifying the new screen':'Verifying the first screen');
      info('Verifying','Waiting for a valid text page and the DOS keyboard status.','amber');
    }else if((phase==='paused'||phase==='live'&&resuming)&&/^[AB][0-7]$/.test(data)){
      // A reply to an old page's already-sent command may cross the
      // pause boundary. It cannot authorize or replay that command.
    }else if(phase==='paused'&&/^K[0-7]$/.test(data)){
      // Old unsolicited lock status; wait for the fresh post-page K.
    }else if(phase==='live'&&/^[KAB][0-7]$/.test(data)&&data.length===2)onFlags(data);
    else if(data==='PAUSE'&&(phase==='live'||phase==='cancel'))suspend();
    else if(data!=='LIVE'||(phase!=='live'&&phase!=='paused'))throw Error('Unexpected status');
  }else{
    if(!(data instanceof ArrayBuffer))throw Error('Unexpected frame');
    if(data.byteLength===6&&(phase==='paused'||phase==='live'&&resuming)){
      // Discard an old pointer report, never a new input request.
    }else if(phase!=='live')throw Error('Unexpected frame');
    else if(data.byteLength===6)mouseReply(new Uint8Array(data));
    else draw(new Uint8Array(data));
  }
  last=now();put('last','Just now');
}
function connect(e){
  e.preventDefault();
  if(phase!=='idle')return;
  const ip=$('host').value.trim(),token=$('secret').value.toUpperCase();
  $('secret').value='';
  if(!localIP(ip)||!/^[A-F0-9]{32}$/.test(token)){
    info('Check details','Enter a private IPv4 address and the 32-digit hexadecimal driver key.','amber');return;
  }
  start(false);phase='request';last=now();
  info('Connecting','Requesting the screen, keyboard, pointer, clicks and drags. The DOS PC must approve.','amber');
  put('target',ip+' · TCP 8086');put('empty','Connecting to DOS');
  let peer,confirmed=false;
  try{peer=new WebSocket('ws://'+ip+':8086/text','k'+token);peer.binaryType='arraybuffer';socket=peer}
  catch{closeSession('Unavailable','This browser could not open a local network connection.','amber');return}
  peer.onopen=()=>{
    if(peer!==socket)return;
    if(peer.protocol!=='k'+token)closeSession('Rejected','The driver did not confirm the LAN key.','amber');
    else confirmed=true;
    peer.onopen=null;
  };
  peer.onmessage=e=>{
    if(peer!==socket)return;
    if(!confirmed){closeSession('Rejected','The driver did not confirm the LAN key.','amber');return}
    try{receive(e.data)}
    catch{closeSession('Session stopped','A message or screen could not be verified. Request fresh access.','amber')}
  };
  peer.onerror=()=>{if(peer===socket)closeSession('Connection lost','Check the LAN connection and the driver key.','amber')};
  peer.onclose=()=>{if(peer===socket)closeSession('Disconnected','The DOS PC ended the connection. A new request needs local approval.')};
}
$('form').addEventListener('submit',connect);
$('sample').addEventListener('click',sampleScreen);
$('stop').addEventListener('click',()=>closeSession());
$('release').addEventListener('click',release);
type.addEventListener('click',()=>{
  if(typing){release();return}
  if(!interactive())return;
  release();if(!interactive())return;
  type.focus();typing=true;readyHint();paint();
});
type.addEventListener('keydown',keyEvent);
type.addEventListener('keyup',keyEvent);
type.addEventListener('blur',()=>{if(typing)release()});
window.addEventListener('blur',release);
window.addEventListener('pagehide',()=>closeSession());
document.addEventListener('visibilitychange',()=>{if(document.hidden)release();else paint()});
setInterval(()=>{
  if(!socket)return;
  const age=now()-last;
  expireInput();
  if(age>=(phase==='request'?15000:phase==='waiting'?50000:60000)){
    closeSession('Connection timed out','No response from the DOS PC. Request a new session.','amber');return;
  }
  pollMouse();
  put('last',age<1000?'Just now':Math.floor(age/1000)+'s ago');
},500);
closeSession();
