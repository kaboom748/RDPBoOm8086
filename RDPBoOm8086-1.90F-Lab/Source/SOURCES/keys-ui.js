const $=id=>document.getElementById(id),vm=labEngine(CPU,layout,image);
const hex=(n,w=2)=>n.toString(16).toUpperCase().padStart(w,'0')+'h';
const keys=new Map(),physical=new Map(),mods=new Set([0x1d,0x9d,0x38,0xb8,42,54]);
const locks=new Map([[69,32],[58,64],[70,16]]);
const key=(scan,name,code,width=1,style='')=>({scan,name,code,width,style});
const gap=n=>key(0,'','',n,'spacer');
const gray=(s,n,c,w)=>key(s,n,c,w,'gray');
const letters=(s,t)=>[...t].map((l,i)=>key(s+i,l,'Key'+l));
const fn=n=>Array.from({length:4},(_,i)=>gray(n+i>10?76+n+i:58+n+i,'F'+(n+i),'F'+(n+i)));
const pad=(s,n,w)=>key(s,String(n),'Numpad'+n,w);
const arrow=(s,n,c)=>key(s,n,'Arrow'+c,1,'gray arrow');
function bank(rows){
 const box=document.createElement('div');box.className='bank';$('board').append(box);
 for(const parts of rows){
   const line=document.createElement('div');line.className='line';box.append(line);
   for(const {scan,name,code,width,style} of parts){
     const b=document.createElement(scan?'button':'div');
     b.className='key '+style+(mods.has(scan)?' modifier':'')+(width>1?' wide':'');
     b.style.flexGrow=String(width);b.textContent=name;line.append(b);
     if(!scan)continue;
     if(keys.has(scan)||physical.has(code))throw Error('Duplicate key '+code);
     physical.set(code,scan);keys.set(scan,{name,b,code});
     b.id='k'+scan;b.title=code;b.setAttribute('aria-label',code);
     b.addEventListener('click',()=>tap(scan));
   }
 }
}
bank([
 [key(1,'Esc','Escape',1,'orange'),gap(1),...fn(1),gap(.4),...fn(5),gap(.4),...fn(9)],
 [key(41,'`','Backquote'),...[...'1234567890'].map((n,i)=>key(2+i,n,'Digit'+n)),key(12,'-','Minus'),key(13,'=','Equal'),gray(14,'Backspace','Backspace',2)],
 [gray(15,'Tab','Tab',1.5),...letters(16,'QWERTYUIOP'),key(26,'[','BracketLeft'),key(27,']','BracketRight'),key(43,'\\','Backslash',1.5)],
 [gray(58,'Caps','CapsLock',1.8),...letters(30,'ASDFGHJKL'),key(39,';','Semicolon'),key(40,"'","Quote"),gray(28,'Enter','Enter',2.2)],
 [gray(42,'Shift','ShiftLeft',2.4),...letters(44,'ZXCVBNM'),key(51,',','Comma'),key(52,'.','Period'),key(53,'/','Slash'),gray(54,'Shift','ShiftRight',2.6)],
 [gray(29,'Ctrl','ControlLeft',1.7),gap(.8),gray(56,'Alt','AltLeft',1.4),key(57,'Space','Space',7.2),gray(184,'Alt','AltRight',1.4),gap(.8),gray(157,'Ctrl','ControlRight',1.7)]
]);
bank([
 [gray(183,'PrtSc','PrintScreen'),gray(70,'ScrLk','ScrollLock'),gray(255,'Pause','Pause')],
 [gray(210,'Ins','Insert'),gray(199,'Home','Home'),gray(201,'PgUp','PageUp')],
 [gray(211,'Del','Delete'),gray(207,'End','End'),gray(209,'PgDn','PageDown')],
 [],[gap(1),arrow(200,'↑','Up'),gap(1)],
 [arrow(203,'←','Left'),arrow(208,'↓','Down'),arrow(205,'→','Right')]
]);
bank([
 [],[gray(69,'Num','NumLock'),gray(181,'/','NumpadDivide'),gray(55,'*','NumpadMultiply'),gray(74,'−','NumpadSubtract')],
 [pad(71,7),pad(72,8),pad(73,9),gray(78,'+','NumpadAdd')],
 [pad(75,4),pad(76,5),pad(77,6),gap(1)],
 [pad(79,1),pad(80,2),pad(81,3),gray(156,'Enter','NumpadEnter')],
 [pad(82,0,2),key(83,'.','NumpadDecimal'),gap(1)]
]);
for(const k of [78,156])keys.get(k).b.style.height='calc(200% + 7px)';
let result=vm.step(4),focus=false;
const screen=$('screen'),owned=new Set(),latched=new Set();
function show(a,b,w='----'){
 $('chord').textContent=a;$('message').textContent=b;$('word').textContent=w;
}
function paint(){
 const {flags,mode}=result,on=mode===1;
 $('flags').textContent=hex(flags);screen.dataset.mode=mode;
 $('power').textContent=mode?'Disconnect':'Reconnect';
 $('status').textContent=!mode?'Disconnected':!on?'Graphics / input paused':focus?'Typing / Esc to exit':'Virtual DOS';
 $('text').setAttribute('aria-pressed',String(on));$('graph').setAttribute('aria-pressed',String(mode===2));
 $('text').disabled=$('graph').disabled=!mode;
 for(const b of document.querySelectorAll('[data-p],#release,#type'))b.disabled=!on;
 $('loss').disabled=!on;
 let n=0;
 for(const [s,{b}] of keys){
   const down=vm.held(s),lit=!!(flags&locks.get(s));n+=Number(down);
   b.disabled=!on;b.classList.toggle('pressed',down);b.classList.toggle('lit',lit);
   if(mods.has(s)||locks.has(s))b.setAttribute('aria-pressed',String(locks.has(s)?lit:down));
 }
 $('held').textContent=String(n);
 for(const [id,v] of [['num',32],['caps',64],['scroll',16]])$(id).classList.toggle('lit',!!(flags&v));
}
function send(action,k){
 const prev=result.flags;
 result=vm.step(action,k);
 const {kind,flags,word}=result;
 if(!result.mode){
   owned.clear();latched.clear();focus=false;
   show('Disconnected','Input sequence interrupted. All guest keys cleared.');return;
 }
 if(kind===0)return;
 const name=keys.get(k)?.name||'Break';
 const chord=[flags&4?'Ctrl':'',flags&8?'Alt':'',flags&3?'Shift':'',mods.has(k)?'':name].filter(Boolean).join(' + ');
 if(kind===3)show('Ctrl + Alt + Del','Reset request intercepted. The guest stays running.');
 else if(kind===4)show('Ctrl + Break','Break request intercepted in the guest.');
 else if(kind===5)show('Pause','Pause request intercepted in the guest.');
 else if(kind===2){
   const lo=word&255,scan=word>>8;
   const note=lo>=32&&lo<127?'Character  “'+String.fromCharCode(lo)+'”':lo===0?'Extended function':lo===224&&scan?'Enhanced key':'Character code '+lo;
   show(action===2?'Alt + keypad':chord,note+'  ·  Scan '+hex(scan),hex(word,4));
 }else if(action===1){
   if(locks.has(k))show(name,flags&locks.get(k)?'Lock enabled':'Lock disabled');
   else if(mods.has(k))show(chord,'Modifier held. Choose another key.');
   else if((prev&12)===8&&k>=71&&k<=82&&k!==74&&k!==78)show(chord,'Release Alt to finish the character.');
   else show(chord,'No BIOS word for this key.');
 }else if(action===2&&mods.has(k)&&$('message').textContent.startsWith('Modifier held')){
   show(chord||'Ready_',chord?'Modifier held. Choose another key.':'All modifiers released.');
 }
}
function clear(action=0){
 owned.clear();latched.clear();result=vm.step(action);
}
function tap(k){
 if(result.mode!==1)return;
 if(mods.has(k)){
   if(latched.delete(k))send(2,k);
   else{latched.add(k);send(1,k)}
 }else{send(1,k);send(2,k)}
 paint();
}
const presets={copy:[29,46],exit:[56,45],reset:[29,56,211],break:[29,255]};
function preset(name){
 if(result.mode!==1)return;
 clear();
 if(name==='alt'){
   send(1,56);
   for(const k of [77,76]){send(1,k);send(2,k)}
   send(2,56);
 }else{
   const list=presets[name];
   for(const k of list)send(1,k);
   for(let i=list.length-1;i>=0;i--)send(2,list[i]);
 }
 paint();
}
for(const b of document.querySelectorAll('[data-p]'))b.addEventListener('click',()=>preset(b.dataset.p));
$('release').onclick=()=>{clear();show('Ready_','All keys released.');paint()};
$('loss').onclick=()=>{
 clear();send(1,29);
 vm.loseOne(); // Deliberately omit Ctrl up, then deliver a later event.
 send(1,46);paint();
};
$('power').onclick=()=>{
 if(result.mode){clear(5);show('Disconnected','All guest keys cleared. Reconnect to start over.')}
 else{clear(4);show('Ready_','New guest session.')}
 paint();
};
$('graph').onclick=()=>{
 if(result.mode!==1)return;
 clear(6);show('Graphics mode','Keyboard paused. Return to Text to try more keys.');paint();
};
$('text').onclick=()=>{
 if(result.mode!==2)return;
 clear(7);show('Ready_','Back in text mode. No queued keys.');paint();
};
$('type').onclick=()=>screen.focus();
screen.addEventListener('focus',()=>{
 if(result.mode!==1)return;
 clear();focus=true;show('Listening_','Type here. Esc returns to the virtual keyboard.');paint();
});
screen.addEventListener('blur',()=>{
 if(focus){focus=false;clear();show('Ready_','Physical keyboard released.');paint()}
});
function drop(){
 if(focus)screen.blur();
 if(result.mode===1){clear();show('Ready_','Focus changed. All keys released.');paint()}
}
window.addEventListener('blur',drop);
window.addEventListener('pagehide',()=>{focus=false;clear(5);show('Disconnected','Guest closed.');paint()});
document.addEventListener('visibilitychange',()=>{if(document.hidden)drop()});
function keyevent(e){
 if(!focus||result.mode!==1||e.isComposing)return;
 if(e.code==='Escape'||e.code==='Tab'){
   if(e.code==='Escape'){e.preventDefault();screen.blur()}
   return;
 }
 const k=physical.get(e.code);
 if(!k)return;
 e.preventDefault();
 if(e.type==='keydown'){
   if(e.repeat){if(owned.has(k))send(3,k)}
   else if(!owned.has(k)){owned.add(k);send(1,k)}
 }else if(owned.delete(k))send(2,k);
 paint();
}
screen.addEventListener('keydown',keyevent);
screen.addEventListener('keyup',keyevent);
$('size').textContent=layout.size+' B keyboard  /  '+layout.guard+' B sequence guard';
paint();
