'use strict';
// Serial transport for the text console. No automatic reconnect or replay.
function serial181Codec(sid=0){
  const max=540;
  function crc(bytes){let x=0xffff;for(const v of bytes){x^=v;for(let i=0;i<8;i++)x=(x>>>1)^((x&1)?0xa001:0)}return x}
  function pack(kind,seq,payload=new Uint8Array()){
    if(!(payload instanceof Uint8Array)||payload.length>max)throw Error('Invalid serial payload');
    const a=new Uint8Array(15+payload.length);
    a.set([0xa5,0x5a,kind,seq,seq>>>8,payload.length,payload.length>>>8,sid,sid>>>8,sid>>>16,sid>>>24,seq>>>16,seq>>>24]);
    a.set(payload,13);
    const c=crc(a.subarray(2,13+payload.length));a[a.length-2]=c&255;a[a.length-1]=c>>>8;return a;
  }
  let pending=new Uint8Array(0);
  function push(data){
    if(!(data instanceof Uint8Array)||pending.length+data.length>16384)throw Error('Serial input overflow');
    const b=new Uint8Array(pending.length+data.length);b.set(pending);b.set(data,pending.length);const out=[];let n=0;
    while(b.length-n>=13){
      if(b[n]!==0xa5||b[n+1]!==0x5a)throw Error('Serial framing error');
      const len=b[n+5]|b[n+6]<<8;if(len>max)throw Error('Serial length error');
      if(b.length-n<15+len)break;
      const end=n+15+len,got=b[end-2]|b[end-1]<<8;
      if(crc(b.subarray(n+2,end-2))!==got)throw Error('Serial checksum error');
      const session=(b[n+7]|b[n+8]<<8|b[n+9]<<16|b[n+10]<<24)>>>0;
      const seq=(b[n+3]|b[n+4]<<8|b[n+11]<<16|b[n+12]<<24)>>>0;
      out.push({kind:b[n+2],seq,session,payload:b.slice(n+13,end-2)});n=end;
    }
    pending=b.slice(n);return out;
  }
  return {pack,push,crc};
}
// A USB bridge can retain boot reports written before HELLO. Ignore only
// a bounded prefix. Commit to the first sync pair, even across reads.
// After that pair the strict parser owns all bytes, including bad frames.
function serial190ReplyStart(){
  let synced=false,skipped=0,lead=false;
  return data=>{
    if(!(data instanceof Uint8Array)||data.length>16384)throw Error('Invalid serial read');
    if(synced)return data;
    for(let i=0;i<data.length;i++){
      if(lead&&data[i]===0x5a){
        synced=true;
        if(i)return data.subarray(i-1);
        const joined=new Uint8Array(1+data.length);joined[0]=0xa5;joined.set(data,1);return joined;
      }
      if(lead)skipped++;
      lead=data[i]===0xa5;
      if(!lead)skipped++;
      if(skipped>512)throw Error('Serial startup overflow');
    }
    return data.subarray(data.length);
  };
}
// This small window belongs to the modern computer. The DOS sender
// keeps only the current immutable fragment until a matching ACK arrives.
function serial190Order(first,session){
  let next=first>>>0;
  const waiting=new Map(),recent=new Map();
  function same(a,b){return a.kind===b.kind&&a.payload.length===b.payload.length&&a.payload.every((x,i)=>x===b.payload[i])}
  function accept(env){
    if(env.session!==session)return [];
    if(![0x81,0x82,0x83].includes(env.kind))throw Error('Unknown serial record');
    const n=env.seq,d=(n-next)>>>0,prior=recent.get(n)||waiting.get(n);
    if(prior&&!same(prior,env))throw Error('Conflicting serial record');
    if(recent.has(n))return [{env,duplicate:true}];
    if(d>=0x80000000)return [];
    if(d>3)throw Error('Serial receive window exceeded');
    waiting.set(n,env);
    const batch=[];
    while(waiting.has(next)){
      const ready=waiting.get(next);waiting.delete(next);
      recent.set(next,ready);if(recent.size>4)recent.delete(recent.keys().next().value);
      next=(next+1)>>>0;batch.push({env:ready,duplicate:false});
    }
    return batch;
  }
  return {accept};
}
// Each token describes 1..128 pairs with a shared second byte.
// High bit set means a single repeated pair. Output is strictly bounded.
function serial190Expand(data){
  const bytes=new Uint8Array(352);let n=0;
  if(!data.length||data.length>=352)throw Error('Invalid compressed length');
  for(let at=0;at<data.length;){
    const h=data[at++],count=1+(h&127),attr=data[at++],same=h&128;
    if(at+(same?1:count)>data.length||n+count*2>bytes.length)throw Error('Invalid compressed record');
    for(let i=0;i<count;i++){bytes[n++]=data[at+(same?0:i)];bytes[n++]=attr}
    at+=same?1:count;
  }
  if(n<=data.length)throw Error('Noncanonical compressed record');
  return bytes.slice(0,n);
}
function serial181Frames(){
  let pending=new Uint8Array(0),fragment=null,opcode=0;
  function push(data,kind=0x81){
    if(!(data instanceof Uint8Array)||pending.length+data.length>16384)throw Error('Frame overflow');
    if(kind===0x83){data=serial190Expand(data);kind=0x81}
    if(kind===0x82){
      if(!fragment||opcode!==2||pending.length)throw Error('Unexpected serial receipt');
      if(data.length===4&&data[0]===0x81&&data[1]===2&&[65,66,75].includes(data[2])&&data[3]>=48&&data[3]<=55)
        return [{data:String.fromCharCode(data[2],data[3])}];
      if(data.length===8&&data[0]===0x82&&data[1]===6)return [{data:Uint8Array.from(data.subarray(2)).buffer}];
      throw Error('Invalid serial receipt');
    }
    if(kind!==0x81)throw Error('Unexpected frame kind');
    const b=new Uint8Array(pending.length+data.length);b.set(pending);b.set(data,pending.length);let at=0;const out=[];
    while(b.length-at>=2){
      const h=b[at],t=b[at+1],fin=!!(h&128),op=h&15;if(h&112||t&128)throw Error('Invalid server frame');
      let len=t&127,head=2;if(len===126){if(b.length-at<4)break;len=b[at+2]*256+b[at+3];head=4;if(len<126)throw Error('Noncanonical length')}
      else if(len===127)throw Error('Frame too large');
      if(len>9744)throw Error('Frame too large');if(b.length-at<head+len)break;
      const payload=b.slice(at+head,at+head+len);at+=head+len;
      if(op>=8){if(!fin||len>125||![8,9,10].includes(op))throw Error('Invalid control frame');if(op===8)out.push({close:true});continue}
      if(op===0){if(!fragment)throw Error('Unexpected continuation');const joined=new Uint8Array(fragment.length+len);if(joined.length>9744)throw Error('Message too large');joined.set(fragment);joined.set(payload,fragment.length);fragment=joined}
      else {if(![1,2].includes(op)||fragment)throw Error('Unexpected data frame');opcode=op;fragment=payload}
      if(fin){if(opcode===1){if(fragment.some(v=>v<32||v>126))throw Error('Invalid status');out.push({data:String.fromCharCode(...fragment)})}else out.push({data:fragment.slice().buffer});fragment=null;opcode=0}
    }
    pending=b.slice(at);return out;
  }
  return {push};
}
function serial181Socket(token,baud){
  if(!/^[A-F0-9]{32}$/.test(token)||![9600,19200,38400,57600,115200].includes(baud))throw Error('Invalid serial settings');
  if(!globalThis.isSecureContext||!navigator.serial||!globalThis.crypto?.getRandomValues)throw Error('Web Serial unavailable');
  const seed=new Uint16Array(3);crypto.getRandomValues(seed);
  const initial=seed[0],sid=(seed[1]|seed[2]<<16)>>>0;
  const codec=serial181Codec(sid),frames=serial181Frames(),order=serial190Order(initial,sid);
  const replyStart=serial190ReplyStart();
  let tx=initial+1,port=null,reader=null,writer=null,closed=false,chain=Promise.resolve(),stopping=false;
  let selecting=false,opened=false,settlePort,closingPort=null;
  const released=new Promise(resolve=>{settlePort=resolve});
  function releasePort(){
    if(selecting||!closed)return Promise.resolve(false);
    if(closingPort)return closingPort;
    if(!opened){settlePort(true);return Promise.resolve(true)}
    // A rejected close may be retried by the operator. Never overlap
    // pending close calls and never use this path to open or write.
    closingPort=Promise.resolve().then(()=>port.close()).then(()=>{
      opened=false;return true;
    },()=>false).then(ok=>{closingPort=null;settlePort(ok);return ok});
    return closingPort;
  }
  const peer={readyState:0,bufferedAmount:0,onopen:null,onmessage:null,onactivity:null,onerror:null,onclose:null};
  peer.whenReleased=()=>released;
  peer.retryRelease=releasePort;
  function write(data,closing=false){
    if(!writer||closed||(stopping&&!closing))return Promise.reject(Error('Serial port closed'));
    peer.bufferedAmount+=data.length;
    const job=chain.then(()=>{if(closed||(stopping&&!closing))throw Error('Serial port closed');return writer.write(data)});chain=job.catch(()=>{});
    return job.finally(()=>{peer.bufferedAmount-=data.length});
  }
  async function finish(notify=true,sendClose=false){
    if(stopping)return;stopping=true;peer.readyState=2;
    // A disconnected adapter may leave write() or cancel() pending forever.
    // Never queue CLOSE behind input; try it briefly only on an idle writer.
    const quiet=p=>Promise.resolve(p).catch(()=>{});
    const bounded=async p=>{let timer;await Promise.race([quiet(p),new Promise(r=>{timer=setTimeout(r,250)})]);clearTimeout(timer)};
    if(sendClose&&writer&&!closed&&!peer.bufferedAmount)await bounded(write(codec.pack(4,initial),true));
    closed=true;peer.readyState=3;
    let cancel;try{cancel=reader?.cancel()}catch{};
    try{if(writer?.abort)void quiet(writer.abort())}catch{}
    if(cancel)await bounded(cancel);
    try{reader?.releaseLock()}catch{};try{writer?.releaseLock()}catch{};
    // close() itself is allowed to fail or hang; do not retain the UI waiting.
    void releasePort();
    if(notify)peer.onclose?.();
  }
  peer.close=()=>{void finish(false,true)};
  peer.send=data=>{
    if(stopping||peer.readyState!==1||!(data instanceof Uint8Array)||![2,8].includes(data.length))throw Error('Invalid input');
    const seq=tx;tx=(tx+1)>>>0;void write(codec.pack(3,seq,data)).catch(()=>{if(!stopping){peer.onerror?.();void finish()}});
  };
  // requestPort is invoked synchronously from the user's submit gesture.
  peer.begin=()=>{
    if(stopping||selecting||opened)return;
    let chosen;selecting=true;
    try{chosen=navigator.serial.requestPort()}catch(err){selecting=false;settlePort(true);throw err}
    void (async()=>{
      try{
        port=await chosen;if(stopping){selecting=false;settlePort(true);return}
        await port.open({baudRate:baud,dataBits:8,stopBits:1,parity:'none',flowControl:'none',bufferSize:4096});
        opened=true;selecting=false;if(stopping){void releasePort();return}writer=port.writable.getWriter();reader=port.readable.getReader();peer.readyState=1;
        await write(codec.pack(1,initial,Uint8Array.from(token,c=>c.charCodeAt(0))));token='';peer.onopen?.();
        while(!closed){const part=await reader.read();if(part.done)throw Error('Serial port ended');
          for(const raw of codec.push(replyStart(part.value))){
            if(stopping)return;
            if(raw.session!==sid)continue;
            if(raw.kind===4&&raw.seq===initial&&raw.payload.length===0){await finish();return}
            for(const {env,duplicate} of order.accept(raw)){
              if(stopping)return;
              const messages=duplicate?[]:frames.push(env.payload,env.kind);
              await write(codec.pack(2,env.seq));
              if(stopping)return;
              if(!duplicate)peer.onactivity?.();
              for(const msg of messages){if(msg.close){await finish();return}peer.onmessage?.({data:msg.data});if(stopping)return}
            }
          }
        }
      }catch(error){
        token='';selecting=false;if(!opened)settlePort(true);
        if(!stopping){
          // Cancelling the browser picker or denying permission is deliberate.
          // Do not propose a different transport in response to such a choice.
          if(!port&&peer.oncancel&&['NotFoundError','AbortError','SecurityError','NotAllowedError'].includes(error?.name))peer.oncancel();
          else peer.onerror?.();
          await finish();
        }
      }
    })();
  };
  return peer;
}
if(typeof module!=='undefined')module.exports={serial181Codec,serial181Frames,serial181Socket,serial190Order,serial190Expand,serial190ReplyStart};
