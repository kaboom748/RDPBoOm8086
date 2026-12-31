// One ordered text frame per transaction. The host keeps a single bounded
// staging area regardless of the chunk boundaries chosen by the simulator.
function streamReceiver(){
  const rx=textReceiver(),stage=new Uint8Array(20+255*2+32768+4);
  const word=i=>stage[i]|stage[i+1]<<8;
  let used=0,next=20,last=-1,count=0,end=0,crc=0xffff,needsFull=true;
  function clear(){
    stage.fill(0,0,used);
    used=end=count=0;next=20;last=-1;crc=0xffff;
  }
  function cancel(){clear();needsFull=true;return false}
  function reset(){cancel();rx.reset()}
  function push(chunk){
    if(!(chunk instanceof Uint8Array)||chunk.length>(end||stage.length)-used)return cancel();
    const start=used;
    stage.set(chunk,start);
    used+=chunk.length;
    if((used>0&&stage[0]!==0x52)||(used>1&&stage[1]!==0x54)||
       (used>2&&stage[2]!==1)||(used>3&&(stage[3]>1||(needsFull&&!stage[3]))))return cancel();
    const cols=stage[10],rows=stage[11];
    if(start<20&&used>=20){
      const id=word(4),prior=word(6),old=rx.front;
      if(!id||(old&&id<=old.id)||cols<20||rows<12||cols*rows*2>32768)return cancel();
      if(stage[3]?prior!==0:!old||prior!==old.id||id!==prior+1)return cancel();
    }
    // At most two bytes per row are interpreted here. A 0xff inside a
    // character/attribute pair or a 255-cell length is ordinary data.
    while(!end&&next<used){
      const row=stage[next];
      if(row===255){end=next+4;break}
      if(row<=last||row>=rows||(stage[3]&&row!==count))return cancel();
      if(next+1===used)break;
      const cells=stage[next+1];
      if(!cells||cells>cols)return cancel();
      last=row;count++;next+=2+2*cells;
    }
    if(end&&(used>end||(stage[3]&&count!==rows)||(used>=end-2&&stage[end-3]!==count)))return cancel();
    // CRC-16/MODBUS protects the header, records, sentinel and count.
    const limit=end?Math.min(used,end-2):used;
    for(let i=start;i<limit;i++){
      crc^=stage[i];
      for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xa001:0);
    }
    if(end&&used===end&&crc!==word(end-2))return cancel();
    return true;
  }
  function finish(){
    if(!end||used!==end)return cancel();
    // Convert the validated stream in place. The 1.40 receiver checks
    // mode, descriptor, cursor and complete row coverage before swapping.
    const full=stage[3],length=end-4;
    stage.copyWithin(0,4,20);
    stage[16]=length;stage[17]=length>>8;stage[18]=count;stage[19]=full;
    if(!rx.accept(stage.subarray(0,length)))return cancel();
    clear();needsFull=false;
    return true;
  }
  return {push,finish,cancel,reset,get front(){return rx.front},get pending(){return used}};
}
