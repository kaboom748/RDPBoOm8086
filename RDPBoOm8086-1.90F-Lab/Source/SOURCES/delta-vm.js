// In-memory loopback. Local test fixtures populate simulated VRAM only.
// The receiver sees numbered cell records and never reads guest memory.
function textReceiver(){
 let front=null;
 const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
 function accept(packet){
   if(!(packet instanceof Uint8Array)||packet.length<20)return false;
   const word=p=>packet[p]|packet[p+1]<<8;
   const id=word(0),prior=word(2),desc=Uint8Array.from(packet.subarray(4,14)),[mode,page,cols,rows]=desc;
   const full=packet[19]===1,count=packet[18],mx=packet[14],my=packet[15];
   const start=word(8),span=word(10),mono=mode===7||mode===255;
   if(!id||packet[19]>1||packet.length!==word(16)||page>7||cols<20||rows<12||
      span>32768||start&1||start+cols*rows*2>span||count>rows||
      ![0,1,2,3,7,254,255].includes(mode)||(mode<2&&cols!==40)||
      ([2,3,7].includes(mode)&&cols!==80)||
      !((mx===255&&my===255)||(mx<cols&&my<rows)))return false;
   if(front&&id<=front.id)return false;
   if(full){
     if(prior||count!==rows)return false;
   }else if(!front||prior!==front.id||id!==prior+1||!same(desc,front.desc))return false;
   const data=full?new Uint8Array(cols*rows*2):front.bytes.slice();
   let p=20,last=-1,payload=0;
   for(let n=0;n<count;n++){
     if(p+2>packet.length)return false;
     const row=packet[p++],cells=packet[p++];
     if(row<=last||row>=rows||!cells||cells>cols||p+2*cells>packet.length)return false;
     last=row;
     const at=row*cols*2;
     data.set(packet.subarray(p,p+cells*2),at);
     p+=cells*2;payload+=cells*2;
     // Omitted cells are copies of the last complete character/color pair.
     for(let i=cells*2;i<cols*2;i+=2){
       data[at+i]=packet[p-2];data[at+i+1]=packet[p-1];
     }
   }
   if(p!==packet.length)return false;
   front={id,desc,bytes:data,cols,rows,page,mono,full,count,payload,cursor:mx===255?null:{x:mx,y:my}};
   return true;
 }
 return {accept,get front(){return front},reset(){front=null}};
}
function textLab(CPU,l,image){
 const reject=()=>{throw Error('Invalid text guest access')};
 const streaming=!!l.txStart;
 const cpu=new CPU({input:reject,out:reject,interrupt:reject}),rx=streaming?streamReceiver():textReceiver();
 const seg=0x2600,base=seg*16,ss=0x7300,sp=0x500,top=ss*16+sp;
 const memory=cpu.mem.subarray(base,base+65536);
 memory.set(image.subarray(l.tdBegin-l.from),l.tdBegin);
 if(streaming)memory.set(l.crc,l.crcNext);
 cpu.ds=cpu.es=cpu.cs=seg;cpu.ss=ss;cpu.sp=sp;
 const wr=cpu.wr.bind(cpu),rd=cpu.rd.bind(cpu);
 const within=(a,w,p,q)=>a>=p&&a+w<=q;
 const stack=(a,w)=>within(a,w,top-20,top);
 let view=null,video=0,stamp=0,frame=0,origin=0;
 cpu.wr=(a,v,w=2)=>{
   if(!stack(a,w)&&!within(a,w,base+l.tdAccess,base+l.tdEnd)&&
      !within(a,w,base+(streaming?l.txState:l.tcpStore),base+l.tcpStore+1536))reject();
   wr(a,v,w);
 };
 cpu.rd=(a,w=2)=>{
   if(!stack(a,w)&&!within(a,w,base+l.tdBegin,base+l.tcpStore+1536)&&
      !(streaming&&within(a,w,base+l.crcNext,base+l.crcEnd))&&
      ![l.tcpState,l.umMode,l.idleLock].some(x=>w===1&&a===base+x)&&
      !(view&&within(a,w,video+origin,video+origin+2*view.cols*view.rows)))reject();
   return rd(a,w);
 };
 function call(entry){
   const before=cpu.steps;
   cpu.ip=entry;cpu.push(0xffff);
   while(cpu.ip!==65535){
     const exec=within(cpu.ip,1,l.tdBegin,l.tdSource)||streaming&&
       (within(cpu.ip,1,l.txStart,l.txState)||within(cpu.ip,1,l.crcNext,l.crcEnd));
     if(!exec||cpu.cs!==seg||cpu.steps-before>=(streaming?32768:4096))reject();
     cpu.step();
   }
   if(cpu.ss!==ss||cpu.sp!==sp||cpu.ds!==seg||cpu.es!==seg)reject();
   return cpu.al;
 }
 function close(){
   call(streaming?l.txClose:l.tdClose);rx.reset();view=null;frame=0;
   cpu.mem.fill(0,0xb0000,0xc0000);
 }
 function select(d){
   const {cols,rows,page,mode,offset,span}=d;
   if(![cols,rows,page,mode,offset,span].every(Number.isInteger)||cols<20||cols>255||
      rows<12||rows>255||page<0||page>7||offset<0||offset%2||span>32768||
      offset+cols*rows*2>span||![0,1,2,3,7,254,255].includes(mode)||
      (mode<2&&cols!==40)||([2,3,7].includes(mode)&&cols!==80))reject();
   view={...d};video=(mode===7||mode===255)?0xb0000:0xb8000;origin=offset;
   if(++stamp>65535){call(l.tdCancel);stamp=1}
   memory.set([mode,page,cols,rows,offset,offset>>8,span,span>>8,stamp,stamp>>8],l.tdSource);
   memory[l.tdAccess]=1;
 }
 // Only the local test fixture calls draw. Its pixels have no network source.
 function draw(cells,at=origin){
   if(!view||!(cells instanceof Uint8Array)||cells.length!==view.cols*view.rows*2||
      !Number.isInteger(at)||at<0||at%2||at+cells.length>view.span)reject();
   cpu.mem.set(cells,video+at);
 }
 function sweep(options={}){
   if(!view)reject();
   if(streaming){
     if(memory[l.txId]===255&&memory[l.txId+1]===255){
       call(l.txClose);rx.reset();select(view);
     }
     return sendTextStream({cpu,l,memory,call,rx,view},options);
   }
   const {cursor=null,loss=false,midpoint=null}=options;
   function fail(){
     call(l.tdCancel);
     return {lost:true,front:rx.front,rows:0,payload:0,wire:0};
   }
   if(frame===65535){call(l.tdCancel);rx.reset();frame=0}
   if(call(l.tdBegin)!==1)return fail();
   const full=!!memory[l.tdFull],records=[],desc=memory.slice(l.tdSaved,l.tdSaved+10);
   let count=0,payload=0;
   for(let row=0;row<=view.rows;row++){
     if(midpoint&&row===Math.floor(view.rows/2))midpoint();
     const stage=call(l.tdStep);
     if(row===view.rows){if(stage!==3)return fail();break}
     if(stage===1)continue;
     if(stage!==2||memory[l.tdRow]!==row)return fail();
     call(l.tdTrim);
     const bytes=cpu.cx;
     if(!bytes||bytes%2||bytes>view.cols*2)return fail();
     records.push(row,bytes/2,...memory.subarray(l.tcpStore,l.tcpStore+bytes));
     count++;payload+=bytes;
     // Ack here only means that the receiver's temporary list accepted
     // a row. Any subsequent failure cancels the complete baseline.
     if(call(l.tdAck)!==1)return fail();
   }
   const x=cursor?.x??255,y=cursor?.y??255;
   if(![x,y].every(n=>Number.isInteger(n)&&n>=0&&n<=255))return fail();
   if(!count&&!full&&rx.front&&x===(rx.front.cursor?.x??255)&&y===(rx.front.cursor?.y??255))
     return {lost:false,front:rx.front,full:false,rows:0,payload:0,wire:0,packet:null};
   const id=frame+1,prev=full?0:frame,length=20+records.length;
   const packet=Uint8Array.from([id,id>>8,prev,prev>>8,...desc,x,y,length,length>>8,count,+full,...records]);
   if(!rx.accept(loss?packet.subarray(0,packet.length-1):packet))return fail();
   frame=id;
   return {lost:false,front:rx.front,full,rows:count,payload,wire:length,packet};
 }
 return {select,draw,sweep,close,get front(){return rx.front}};
}
