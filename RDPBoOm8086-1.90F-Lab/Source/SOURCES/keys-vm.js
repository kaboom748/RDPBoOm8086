// Local 8086 sandbox. No interrupt table dispatch, external memory or I/O.
// This adapter is compiled unchanged into both the web lab and the tests.
function labEngine(CPU,layout,image){
 const {from,limit,state,stop,epoch}=layout;
 const address=[from,layout.input,layout.input,layout.input,layout.first,layout.close,layout.pause,layout.resume];
 let serial=0,stamp=0;
 const reject=()=>{throw Error('Guest access denied')};
 const c=new CPU({interrupt:reject,input:reject,out:reject});
 const seg=0x2100,base=seg*16,top=0x51000+0xf000;
 c.mem.set(image,base+from);
 c.ds=c.cs=seg;c.ss=0x5100;c.sp=0xf000;c.es=0x4567;
 const wr=c.wr.bind(c),rd=c.rd.bind(c);
 c.wr=(a,v,w=2)=>{
   if(!(a>=base+state&&a+w<=base+stop || a>=base+epoch&&a+w<=base+limit || a>=top-32&&a+w<=top))reject();
   wr(a,v,w);
 };
 c.rd=(a,w=2)=>{
   if(!(a>=base+from&&a+w<=base+limit || a>=top-32&&a+w<=top))reject();
   return rd(a,w);
 };
 function step(action,code=0){
   if(!Number.isInteger(action)||!Number.isInteger(code)||action<0||action>7||code<0||code>255)reject();
   const mark=c.steps;
   c.ax=action*256+code;c.ip=address[action];c.push(0xffff);
   if(action>=1&&action<=3){c.bx=stamp;c.cx=serial++}
   while(c.ip!==0xffff){
     if(c.cs!==seg||c.ip<from||c.ip>=limit||c.steps-mark>=512)reject();
     c.step();
   }
   if(c.cs!==seg||c.ds!==seg||c.ss!==0x5100||c.sp!==0xf000||c.es!==0x4567||c.al>5)reject();
   if((action===4||action===7)&&c.al===1){stamp=c.rd(base+epoch);serial=0}
   return {kind:c.al,flags:c.ah,word:c.dx,mode:c.mem[base+state],cost:c.steps-mark};
 }
 function held(scan){return !!(c.mem[base+state+4+(scan>>3)]&(1<<(scan&7)))}
 return {step,held,loseOne(){serial++}};
}
