// This is a browser-only interpretation of attribute bit 7. The SYS and
// adapter are not queried or changed. The existing blink preview remains
// steady until the display protocol can report the adapter's actual mode.
let renderedColorFrame=null;
function renderColorFrame(frame){
  renderedColorFrame=frame;
  return renderDOS(screen,{...frame,brightBackground:$('backgroundMode').value==='bright'});
}
function clearColorFrame(){
  const rendered=renderedColorFrame?.bytes,front=reader.front?.bytes;
  if(rendered)rendered.fill(0);
  if(front&&front!==rendered)front.fill(0);
  renderedColorFrame=null;
  renderDOS.clear(screen);
}
$('backgroundMode').value='bright';
$('backgroundMode').addEventListener('change',()=>{
  if(renderedColorFrame&&!screen.hidden)renderColorFrame(renderedColorFrame);
});
