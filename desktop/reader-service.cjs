const http=require('node:http');
const path=require('node:path');
const {APP_ORIGIN,isAppUrl}=require('./policy.cjs');
const {createReaderProcess}=require('./reader-process.cjs');
// The NFC card reader helper, kept running in the background while the
// desktop app is open, so card pages connect by themselves instead of sending
// people to the setup window. One helper on port 8765, shared by the app
// window and the setup window's Start reader button.
//
// It starts when the app opens. If it can't start, it tries again after 5 s,
// 15 s and 60 s, then waits for someone to press Try again, so a missing
// reader or a broken install never becomes an endless hidden loop. A running
// helper that stops by itself is started again the same way; one that keeps
// stopping within a minute of starting gets the same three tries.
const RETRY_DELAYS=[5000,15000,60000];
const STABLE_MS=60000;
const firstLine=text=>String(text).split('\n')[0].slice(0,300);
function createReaderService({createProcess,platform=process.platform,schedule=(fn,ms)=>setTimeout(fn,ms),cancel=id=>clearTimeout(id),now=Date.now,retryDelays=RETRY_DELAYS}){
 const supported=platform==='win32';
 let state=supported?'stopped':'unsupported',error=null,detail=null,reader=null,pending=null,timer=null,stopped=false;
 let failures=0;// start attempts in a row that failed
 let crashes=0,readyAt=0;// running helpers that stopped soon after starting
 const listeners=new Set();
 const status=()=>({state,error,reader});
 let told='';
 function set(next,message=null,full=message){
  state=next;error=message;detail=full;
  // Tell the page only about a change: it reconnects when the reader comes up.
  const snapshot=status(),key=JSON.stringify(snapshot);
  if(key===told)return;
  told=key;
  for(const listener of listeners){try{listener(snapshot);}catch{}}
 }
 function later(ms){
  if(stopped||timer)return;
  timer=schedule(()=>{timer=null;ensure().catch(()=>{});},ms);
 }
 const helper=createProcess({onExit:()=>{
  if(stopped)return;
  reader=null;
  crashes=now()-readyAt>=STABLE_MS?1:crashes+1;
  if(crashes>retryDelays.length){set('failed','The card reader keeps stopping. Check its USB cable, then press Try again.');return;}
  set('stopped');
  later(retryDelays[crashes-1]);
 }});
 // Start the helper if it isn't running. Resolves with the status either way.
 function ensure(){
  if(!supported)return Promise.resolve(status());
  if(pending)return pending;
  stopped=false;
  if(timer){cancel(timer);timer=null;}
  if(state!=='running')set('starting');
  pending=helper.launch().then(result=>{
   failures=0;readyAt=now();
   reader=typeof result?.reader==='string'?result.reader.slice(0,120):null;
   set('running');
   return status();
  },err=>{
   failures++;reader=null;
   const full=String(err?.message||err||'The card reader could not start.');
   set('failed',firstLine(full),full);
   if(failures<=retryDelays.length)later(retryDelays[failures-1]);
   return status();
  }).finally(()=>{pending=null;});
  return pending;
 }
 // Try again, from a person: start over with a fresh set of tries.
 function restart(){failures=0;crashes=0;return ensure();}
 // The setup window's Start reader button shows the full start-up details.
 async function launchForSetup(){
  const result=await restart();
  if(result.state==='failed')throw Error(detail||result.error);
  return result;
 }
 function stop(){stopped=true;if(timer){cancel(timer);timer=null;}helper.stop();}
 function onChange(listener){listeners.add(listener);return ()=>listeners.delete(listener);}
 return {ensure,restart,launchForSetup,stop,status,onChange};
}
// The app window (only the app window, on the TransitTrack site) can ask how
// the reader is and ask for it to be started again. Card taps still come from
// the helper itself, which only answers the TransitTrack site.
function registerReaderIpc(ipcMain,getWindow,service){
 ipcMain.handle('nfc-reader',(event,action)=>{
  const window=getWindow();
  if(!window||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame||!isAppUrl(event.senderFrame.url))throw Error('Reader access denied.');
  if(action==='status')return service.status();
  if(action==='start')return service.restart();
  throw Error('Unsupported reader request');
 });
}
// A request to the helper on this computer, as the TransitTrack site.
function readerRequest(route){return new Promise((resolve,reject)=>{
 const req=http.get({hostname:'127.0.0.1',port:8765,path:route,headers:{Origin:APP_ORIGIN},timeout:5000},res=>{let text='';res.on('data',b=>{text+=b;if(text.length>65536)req.destroy(Error('Reader response too large'));});res.on('end',()=>{try{if(res.statusCode!==200)throw Error('Reader unavailable');resolve(JSON.parse(text));}catch(e){reject(e);}});});req.on('timeout',()=>req.destroy(Error('Reader timed out')));req.on('error',()=>reject(Error('Reader is not running. Click Start reader and check the USB connection.')));
});}
// The desktop app's one reader: the compiled helper when installed, the
// PowerShell script when run from the source folder.
function createDesktopReader(app){
 const native=app.isPackaged?path.join(process.resourcesPath,'native'):path.join(__dirname,'native');
 return createReaderService({createProcess:({onExit})=>createReaderProcess({native,script:path.join(__dirname,'reader.ps1'),isPackaged:app.isPackaged,request:readerRequest,onExit})});
}
module.exports={createReaderService,createDesktopReader,registerReaderIpc,readerRequest,RETRY_DELAYS,STABLE_MS};
