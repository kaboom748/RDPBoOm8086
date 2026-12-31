// Character and attribute pairs in *visible* row order. The only copy kept
// here lives in the browser. Neither the guest nor the sender needs it.
const renderDOS=(()=>{
  const pages=new WeakMap();
  // IBM display glyphs for the C0 and DEL positions, then the same high
  // half as project.js. A character byte is always one display cell.
  const glyphs=' ☺☻♥♦♣♠•◘○◙♂♀♪♫☼►◄↕‼¶§▬↨↑↓→←∟↔▲▼'+
    Array.from({length:95},(_,i)=>String.fromCharCode(32+i)).join('')+'⌂'+
    'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐'+
    '└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';
  const rgb=['#000000','#0000aa','#00aa00','#00aaaa','#aa0000','#aa00aa','#aa5500','#aaaaaa',
             '#555555','#5555ff','#55ff55','#55ffff','#ff5555','#ff55ff','#ffff55','#ffffff'];
  const phosphor=['#000000','#90d892','#cdffce'];
  function colors(a,mono,bright){
    if(!mono)return [rgb[a&15],rgb[(a>>4)&(bright?15:7)],false];
    // Conventional MDA styles. Intensity applies to the lit phosphor.
    const style=a&0x77,lit=phosphor[a&8?2:1],dark=phosphor[0];
    if(style===0x70)return [dark,lit,false];
    return [style?lit:dark,dark,style===1];
  }
  function run(doc,bytes,start,end,a,cursor,mono,bright,phase){
    const e=doc.createElement('span'),s=e.style;
    const [fg,bg,under]=colors(a,mono,bright);
    const blank=fg===bg||(!bright&&!phase&&(a&128));
    let text='';
    if(blank)text=' '.repeat((end-start)/2);
    else for(let i=start;i<end;i+=2)text+=glyphs[bytes[i]];
    e.className=cursor?'dos-run dos-cursor':'dos-run';
    // Avoid both interpreting input as markup and leaving hidden characters
    // selectable when their foreground matches the background.
    e.textContent=text;
    s.display='inline-block';s.width=((end-start)/2)+'ch';s.flex='none';
    s.color=fg;s.backgroundColor=bg;s.whiteSpace='pre';s.overflow='hidden';
    if(under&&!blank)s.textDecoration='underline';
    if(cursor){
      const ink=fg!==bg?fg:bg===rgb[0]?(mono?phosphor[2]:rgb[15]):rgb[0];
      s.boxShadow='inset 0 -0.13em '+ink;
    }
    return e;
  }
  function renderDOS(node,view){
    const {cols,rows,bytes,cursor}=view,mono=!!view.mono;
    const bright=!mono&&!!view.brightBackground,phase=view.blink!==false;
    if(!Number.isInteger(cols)||cols<1||cols>255||
       !Number.isInteger(rows)||rows<1||rows>255||
       !ArrayBuffer.isView(bytes)||Object.prototype.toString.call(bytes)!=='[object Uint8Array]'||
       bytes.length!==cols*rows*2)throw Error('Invalid text page');
    const visible=phase&&cursor&&!cursor.hidden&&Number.isInteger(cursor.x)&&Number.isInteger(cursor.y)&&
      cursor.x>=0&&cursor.x<cols&&cursor.y>=0&&cursor.y<rows;
    const doc=node.ownerDocument||document,stride=cols*2;
    let page=pages.get(node),changed=0;
    const fresh=!page||page.cols!==cols||page.rows!==rows||page.mono!==mono||page.bright!==bright||
      node.children.length!==rows||node.children[0]!==page.lines[0].el;
    if(fresh){
      const lines=Array.from({length:rows},()=>{
        const el=doc.createElement('div');
        el.className='dos-row';el.style.display='flex';el.style.direction='ltr';
        el.style.fontVariantLigatures='none';el.style.fontVariantEmoji='text';
        return {el,blinking:false,x:-1};
      });
      page={cols,rows,mono,bright,lines,old:new Uint8Array(bytes.length)};
    }
    for(let y=0;y<rows;y++){
      const line=page.lines[y],x=visible&&cursor.y===y?cursor.x:-1;
      const first=y*stride,last=first+stride,mark=x===-1?-1:first+2*x;
      if(!fresh&&line.x===x&&(!line.blinking||page.phase===phase)){
        let i=first;
        while(i<last&&bytes[i]===page.old[i])i++;
        if(i===last)continue;
      }
      line.blinking=false;line.x=x;
      const spans=[];
      for(let i=first;i<last;){
        const a=bytes[i+1];
        if(!bright&&(a&128))line.blinking=true;
        let end=i+2;
        if(i!==mark)while(end<last&&end!==mark&&bytes[end+1]===a)end+=2;
        spans.push(run(doc,bytes,i,end,a,i===mark,mono,bright,phase));
        i=end;
      }
      line.el.replaceChildren(...spans);
      page.old.set(bytes.subarray(first,last),first);
      changed++;
    }
    if(fresh){node.replaceChildren(...page.lines.map(l=>l.el));pages.set(node,page)}
    page.phase=phase;
    return changed;
  }
  // Drop the browser-only screen cache on pause or disconnect. Clear both
  // the copy used for delta comparisons and the text nodes before dropping
  // their references; the shared 1.70H renderer remains unchanged.
  renderDOS.clear=node=>{
    const page=pages.get(node);
    if(page){
      page.old.fill(0);
      for(const line of page.lines){
        for(const span of line.el.children)span.textContent='';
        line.el.replaceChildren();
      }
      pages.delete(node);
    }
    node.replaceChildren();
  };
  return renderDOS;
})();
