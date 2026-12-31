'use strict';
// Input to this parser is an entire WebSocket message. TCP, control
// frames, and WS continuations have already been handled by the browser.
function viewReader(){
  let parser=streamReceiver(),aborted=false;
  function reset(){parser.reset();aborted=false}
  function accept(bytes){
    if(aborted||!(bytes instanceof Uint8Array)||bytes.length<23||bytes.length>9744||
       bytes[0]!==82||bytes[1]!==84||bytes[2]!==1)throw Error('Invalid message');
    // An interrupted binary sweep is terminated by one zero byte,
    // immediately followed by a PAUSE text message. Publish nothing.
    if(bytes.length&1){
      if(bytes.at(-1)!==0)throw Error('Invalid cancellation');
      aborted=true;return null;
    }
    const old=parser.front,id=bytes[4]+256*bytes[5];
    const wrap=old&&old.id===65535;
    if(!id||(!old||wrap?(!bytes[3]||id!==1||bytes[6]||bytes[7]):id!==old.id+1))
      throw Error('Frame out of order');
    if(![0,1,2,3,7].includes(bytes[8])||bytes[11]<25||bytes[11]>60)throw Error('Text layout');
    const candidate=wrap?streamReceiver():parser;
    if(!candidate.push(bytes)||!candidate.finish())throw Error('Frame rejected');
    parser=candidate;return parser.front;
  }
  return {accept,reset,get front(){return parser.front},get aborted(){return aborted}};
}
function localIP(s){
  if(!/^(0|[1-9]\d{0,2})(\.(0|[1-9]\d{0,2})){3}$/.test(s))return false;
  const a=s.split('.').map(Number);
  return a.every(n=>n<=255)&&(a[0]===10||a[0]===192&&a[1]===168||a[0]===172&&a[1]>=16&&a[1]<=31);
}
function viewer(samples){
  const el=k=>document.getElementById(k),put=(k,t)=>el(k).textContent=String(t);
  const board=el('screen'),host=el('host'),password=el('secret'),reader=viewReader();
  let socket=null,phase='idle',last=0,count=0,total=0,sample=-1,front=null;
  function message(label,note,state){
    put('state',label);put('note',note);el('state').className=state||'';
  }
  function clear(){
    reader.reset();board.replaceChildren();front=null;board.hidden=true;
    el('waiting').hidden=false;put('size','—');put('page','—');put('rows','—');
    put('empty','Waiting for a screen');
  }
  function form(busy){
    host.disabled=password.disabled=busy;
    el('connect').hidden=busy;el('stop').hidden=!busy;
    el('sample').hidden=busy&&sample<0;
    put('sample',sample<0?'Try offline sample':'Next sample');
    put('stop',sample<0?'Disconnect':'Exit sample');
  }
  function finish(label,info,kind){
    const old=socket;socket=null;phase='idle';sample=-1;
    if(old)try{old.close(1000,'Viewer closed')}catch{}
    password.value='';clear();form(false);message(label,info,kind);
    put('empty','No screen shared');put('target','DOS text display');
    put('frames','0');put('bytes','0 B');put('last','—');
    count=total=last=0;
  }
  function draw(bytes){
    const data=reader.accept(bytes);
    if(!data){message('Paused','Display changed. Waiting for a complete text page.','warn');return}
    front=data;total+=bytes.length;count++;
    el('waiting').hidden=true;board.hidden=false;
    board.style.setProperty('--cols',String(data.cols));
    board.style.setProperty('--rows',String(data.rows));
    renderDOS(board,data);
    put('size',data.cols+' × '+data.rows);put('page',data.page);
    put('rows',data.count+' / '+data.rows);
    put('frames',count.toLocaleString('en-US'));put('bytes',total.toLocaleString('en-US')+' B');
    if(sample<0)message('Viewing','Read-only session. Disconnect here, or hold Ctrl and both Shift keys on the DOS PC.','ok');
  }
  function receive(data){
    if(typeof data==='string'){
      if(data==='DENIED'&&phase==='waiting'){
        finish('Declined','No screen was shared. Check for a supported text mode and wait for local approval.','warn');return;
      }
      if(data==='WAIT'&&phase==='request'){
        phase='waiting';message('Local approval','On the DOS PC, wait for Allow once and press F10. Esc declines.','warn');
        put('empty','Waiting for F10 on the DOS PC');
      }else if(data==='READY'&&(phase==='waiting'||phase==='paused')){
        phase='active';clear();put('empty','Receiving the first page');
        message('Receiving','The first screen will appear after the checksum passes.','ok');
      }else if(data==='PAUSE'&&phase==='active'){
        phase='paused';clear();put('empty','Text display paused');
        message('Paused','The connection is open. Sharing resumes when the active text page can be verified.','warn');
      }else if(data!=='LIVE'||!['active','paused'].includes(phase)||reader.aborted)throw Error('Unexpected status');
    }else{
      if(phase!=='active'||!(data instanceof ArrayBuffer))throw Error('Unexpected screen');
      draw(new Uint8Array(data));
    }
    last=Date.now();put('last','Just now');
  }
  function connect(){
    if(phase!=='idle')return;
    const ip=host.value.trim(),key=password.value.trim().toUpperCase();
    password.value='';
    if(!localIP(ip)||!/^[A-F0-9]{32}$/.test(key)){
      message('Check details','Enter a private IPv4 address and the DOS driver’s 32-digit hexadecimal key.','warn');return;
    }
    clear();phase='request';form(true);last=Date.now();
    message('Connecting','Requesting a read-only session.','warn');put('target',ip+'  /  TCP 8086');
    let peer;
    try{
      peer=new WebSocket('ws://'+ip+':8086/view','k'+key);
      socket=peer;peer.binaryType='arraybuffer';
    }catch{finish('Unavailable','This browser blocked the connection. Check local network permissions.','warn');return}
    peer.onopen=()=>{
      if(peer!==socket)return;
      if(peer.protocol!=='k'+key)finish('Rejected','The DOS driver did not confirm the requested protocol.','warn');
      peer.onopen=null;
    };
    peer.onmessage=e=>{
      if(peer!==socket)return;
      try{receive(e.data)}
      catch{finish('Invalid frame','The display could not be verified. Request a new session.','warn')}
    };
    peer.onerror=()=>{if(peer===socket)finish('Unavailable','Check the address, driver, key and browser access to your local network.','warn')};
    peer.onclose=()=>{if(peer===socket)finish('Disconnected','The DOS PC closed the connection. A new request needs local approval.')};
  }
  function demo(){
    if(socket)return;
    if(sample<0||sample+1===samples.length){
      finish('Offline sample','');sample=0;phase='sample';form(true);
    }else sample++;
    put('target','Sample  /  Synthetic video');put('last','Offline');
    draw(Uint8Array.from(atob(samples[sample]),ch=>ch.charCodeAt(0)));
    message('Offline sample','No connection. Follow the highlighted file as its revision changes.','warn');
  }
  function stop(){finish('Disconnected','No screen is being shared.')}
  el('form').addEventListener('submit',e=>{e.preventDefault();connect()});
  el('sample').addEventListener('click',demo);
  el('stop').addEventListener('click',stop);
  window.addEventListener('pagehide',stop);
  setInterval(()=>{
    if(!socket)return;
    const age=Math.max(0,Date.now()-last);
    if(age>=(phase==='request'?15000:phase==='waiting'?50000:60000)){
      finish('Connection timed out','No response from the DOS PC. Request a new session to reconnect.','warn');return;
    }
    if(phase==='active'||phase==='paused')put('last',age<1000?'Just now':Math.floor(age/1000)+' s ago');
  },1000);
  finish('Disconnected','Open this viewer on a trusted LAN. A person at the DOS PC must approve every connection.');
}
