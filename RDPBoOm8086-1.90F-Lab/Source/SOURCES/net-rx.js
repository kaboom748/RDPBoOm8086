// One synthetic server-to-browser binary message per text sweep. The
// caller supplies ordered, deduplicated TCP bytes. Pass each payload
// slice directly to the existing receiver, buffering only the WS header.
function netReceiver(){
  const stream=streamReceiver(),head=new Uint8Array(4);
  let header=0,length=0,offset=0,started=false,sealed=false,pending=0;
  function clear(){
    header=length=offset=pending=0;
    started=sealed=false;
    head.fill(0);
  }
  function cancel(){clear();return stream.cancel()}
  function reset(){clear();stream.reset()}
  function push(chunk){
    if(!(chunk instanceof Uint8Array))return cancel();
    for(let i=0;i<chunk.length;){
      if(sealed)return cancel();
      if(!length){
        head[header++]=chunk[i++];
        if(header===1){
          // FIN may vary. Require binary first, then continuations only.
          if((head[0]&0x7f)!==(started?0:2))return cancel();
          continue;
        }
        if(head[1]>126)return cancel(); // masked or 64-bit length
        if(head[1]===126){
          if(header<4)continue;
          length=(head[2]<<8)|head[3];
          if(length<126)return cancel();
        }else length=head[1];
        // Each continuation contains one row or the four-byte footer.
        // The first fragment also includes the 20-byte text header.
        const n=length-(started?0:20);
        if(head[0]&128){
          if(n!==4)return cancel();
        }else if((started||n!==0)&&(n<4||n>512||n%2))return cancel();
        continue;
      }
      const n=Math.min(chunk.length-i,length-offset);
      const data=chunk.subarray(i,i+n);
      // Even if TCP split the row index and length, enforce the exact
      // WS record boundary before the inner parser can use that record.
      const prefix=started?0:20,at=prefix-offset,final=!!(head[0]&128);
      if(at>=0&&at<n&&(data[at]===255)!==final)return cancel();
      if(!final&&at>=-1&&at+1<n&&prefix+2+2*data[at+1]!==length)return cancel();
      if(!stream.push(data))return cancel();
      i+=n;offset+=n;
      if(offset===length){
        started=true;sealed=final;header=length=offset=0;
      }
    }
    pending+=chunk.length;
    return true;
  }
  function finish(){
    if(!sealed||!stream.finish())return cancel();
    clear();return true;
  }
  return {push,finish,cancel,reset,get front(){return stream.front},get pending(){return pending}};
}
