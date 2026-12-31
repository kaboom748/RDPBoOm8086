// Automatic mode proposes a different transport. This panel cannot open a
// device or a socket. Only a fresh form submission can start a handshake.
const routes={active:null,failed:null,offer:null,automatic:false};
function chosenLink(){
  const mode=$('linkMode').value;
  return (mode==='auto'?$('linkFirst').value:mode)==='serial'?'serial':'lan';
}
// Use a snapshot throughout a session, including timers and port cleanup.
function serialLink(){return (routes.active||chosenLink())==='serial'}
function hasWebSerial(){
  try{return !!(globalThis.isSecureContext&&globalThis.navigator?.serial?.requestPort&&globalThis.crypto?.getRandomValues)}
  catch{return false}
}
function paintDestinations(){
  const ip=$('host').value.trim();
  put('lanDestination',localIP(ip)?ip:'Set address');
  put('serialDestination',$('baud').value+' baud');
}
function linkState(name,value,color=''){
  const id=name+'State';put(id,value);$(id).className=color;
}
function paintLinks(){
  paintDestinations();
  const automatic=$('linkMode').value==='auto';
  for(const kind of ['lan','serial']){
    if(kind===routes.active)continue;
    if(kind==='serial'&&!kvmReady)linkState(kind,retryKVMPort?'Close failed':'Closing','amber');
    else if(kind==='serial'&&!hasWebSerial())linkState(kind,'No Web Serial');
    else if(kind===routes.failed)linkState(kind,'Failed','amber');
    else linkState(kind,automatic||chosenLink()===kind?'Idle':'Not in use');
  }
  const next=routes.offer;
  $('switchPanel').hidden=!next;
  $('switchLink').disabled=!next||!kvmReady||workspaceBusy;
  if(next){
    put('switchLink',next==='serial'?'Use serial instead':'Use network instead');
    put('switchHint',!kvmReady?'Release the serial port before switching.':
       'Switch links with a new key entry and F10 approval. Check the screen before typing. No input is replayed.');
  }
}
function updateLinkMode(){
  if(phase!=='idle')return;
  routes.active=routes.failed=routes.offer=null;
  const automatic=$('linkMode').value==='auto',serial=serialLink();
  $('linkFirst').disabled=!automatic;
  $('firstLabel').hidden=$('autoHelp').hidden=!automatic;
  $('host').required=!serial;
  $('hostLabel').hidden=serial;$('baudLabel').hidden=!serial;
  $('serialHelp').hidden=!serial;$('lanHelp').hidden=serial;
  put('connect',automatic?(serial?'Request serial access':'Request network access'):'Request access');
  paintLinks();
}
function startLink(demo){
  routes.automatic=$('linkMode').value==='auto';
  routes.active=demo?null:chosenLink();
  routes.failed=routes.offer=null;
  $('linkFirst').disabled=true;
  if(routes.active)linkState(routes.active,'Connecting','amber');
  paintLinks();
}
function lostLink(label,note,style='amber'){
  const failed=routes.active||chosenLink();
  const automatic=routes.active?routes.automatic:$('linkMode').value==='auto';
  const suggest=automatic&&phase!=='waiting'&&!workspaceBusy;
  // This also clears the screen, pointer, lock flags, keys, secret and pending
  // commands. Neither a pending approval nor its timeout prompts a switch.
  closeSession(label,note,style);
  routes.failed=failed;
  if(suggest){
    if(failed==='serial')routes.offer='lan';
    else if(hasWebSerial())routes.offer='serial';
    else put('note',note+' Web Serial is unavailable in this browser context.');
  }
  paintLinks();
}
$('switchLink').addEventListener('click',e=>{
  if(!intentional(e)||!routes.offer||!kvmReady||workspaceBusy||phase!=='idle'||
     maintenanceFrame.hidden===false||$('linkMode').value!=='auto')return;
  const next=routes.offer;
  $('linkFirst').value=next;
  updateLinkMode();
  info(next==='serial'?'Serial selected':'Network selected',
       'Check the connection settings. Enter your key and request access. Wait for Allow once and press F10 on the DOS PC.');
  $('secret').focus();
});
$('linkFirst').addEventListener('change',updateLinkMode);
$('host').addEventListener('input',paintDestinations);
$('baud').addEventListener('change',paintDestinations);

