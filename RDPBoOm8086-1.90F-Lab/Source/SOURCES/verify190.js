'use strict';
// Offline build checks and synthetic tests. No network, real UART, signing or installation.
const {spawn}=require('node:child_process'),path=require('node:path');
const all=["build-view181","build-rdpcon135","build-rdpcon136","build-rdpcon138","build-rdpcon139","build-rdpcon140","test-rdpcon139","test-rdpcon140","test-arena190e","test-stack190e","test-encoding190e","test-crc190e","test-display190f","test-pass190f","test-rdpcon138","test-quarantine190d","test-deferred190d","build-console190","test-profiles190b","test-switch190b","test-priority190b","test-lan-recovery190b","test-apply190b","test-console190b-transport","test-auto190","test-boot181","test-uart181","test-slink181","test-maintenance181","test-order190","test-skvm181","test-lan181","test-compact190","test-apply190","test-apply-exe190","test-apply-bridge190","test-rdpcon135","test-console181","test-console181-serial-ui","test-console181-slow-lab","test-console181-blocked-write-lab","test-console181-linked","test-console190","test-console190-kvm","test-console190-maintenance","test-console190-maintenance-close","test-console190-maintenance-ui","test-update190","test-fifo-irq190a","test-fifo-session190a","test-serial-local190a","test-recovery190a","test-console190a-recover","test-order-stress190","test-bridge190","test-console190-apply"];
const suites=all.map(name=>[name,...(name.startsWith('build-')?['--check']:[])]);
for(const name of ['test-order190','test-bridge190','test-skvm181','test-serial-local190a','test-fifo-session190a','test-arena190e'])suites.push([name,'--com-only']);

suites.push(['test-arena190e','--boot-stack']);
suites.push(['test-lan181','--boot-stack']);
let next=0,failures=0;
async function worker(){
 while(next<suites.length){
  const [name,...args]=suites[next++];
  const result=await new Promise(resolve=>{
    const proc=spawn(process.execPath,[path.resolve(__dirname,name+'.js'),...args],{cwd:path.join(__dirname,'..'),windowsHide:true});
    let out='';
    for(const stream of [proc.stdout,proc.stderr])stream.on('data',b=>{out=(out+b.toString()).slice(-4000)});
    proc.once('error',e=>resolve({status:1,out:String(e)}));
    proc.once('close',status=>resolve({status,out}));
  });
  console.log(result.status===0?'PASS':'FAIL',name,...args);
  if(result.status!==0){failures++;console.error(result.out)}
 }
}
Promise.all([worker(),worker(),worker()]).then(()=>{
 console.log((suites.length-failures)+'/'+suites.length+' offline checks passed.');
 if(failures)process.exitCode=1;
});
