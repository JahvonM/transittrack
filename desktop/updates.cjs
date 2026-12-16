// The website's copy of the desktop releases (cloudflare/worker.js), so updates
// keep working with the GitHub repository private. Each installer is still
// checked against the size and SHA-256 GitHub published for it.
const API='https://app.mcsweenstransport.com/native-releases/desktop-releases.json';
const ROOT='https://app.mcsweenstransport.com/native-releases/';
function version(value) {
 const m=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value);
 return m?m.slice(1).map(Number):null;
}
function newer(candidate,current) {
 const a=version(candidate),b=version(current);
 if(!a||!b)return false;
 for(let i=0;i<3;i++){if(a[i]!==b[i])return a[i]>b[i];}
 return false;
}
function selectRelease(releases,current) {
 if(!Array.isArray(releases))throw Error('Invalid release response');
 let selected=null;
 for(const r of releases) {
  if(r.draft||r.prerelease||typeof r.tag_name!=='string')continue;
  const v=r.tag_name.replace(/^desktop-v/,'');
  if(r.tag_name!=='desktop-v'+v||!newer(v,current))continue;
  const name='TransitTrack-Desktop-Setup-'+v+'.exe';
  const expected=ROOT+encodeURIComponent(r.tag_name)+'/'+name;
  const asset=Array.isArray(r.assets)&&r.assets.find(a=>a.name===name&&a.state==='uploaded'&&a.size>0&&a.browser_download_url===expected);
  // GitHub publishes each asset's SHA-256 ("sha256:<hex>"); the in-app
  // download is checked against it and its size.
  const sha256=asset&&/^sha256:([0-9a-f]{64})$/.exec(asset.digest||'')?.[1]||null;
  if(asset&&(!selected||newer(v,selected.version)))selected={version:v,url:expected,size:asset.size,sha256,publishedAt:typeof r.published_at==='string'?r.published_at:null};
 }
 return selected;
}
// What the Updates window shows and does. status is one of:
//   idle · checking · up-to-date · available · downloading · ready · error
// The newest release is offered as a download inside the app when GitHub
// publishes its fingerprint; it is kept in the app's folder (store), checked,
// and installed only when the person chooses Install now. Without a
// fingerprint, or after a failed download, the web browser link is offered.
const MESSAGES={
 check:'Could not check for updates. Check your internet connection and try again later.',
 download:"The update couldn't be downloaded. Check your internet connection and try again, or download it in your web browser.",
 install:"The installer didn't open. Open it from its folder to install the update.",
 changed:"The downloaded installer changed on this PC, so it won't be installed. Download it again.",
};
function createUpdateManager({currentVersion,fetchImpl=fetch,store,openInBrowser,install,showFile,notify=()=>{},now=()=>new Date()}) {
 let state={current:currentVersion,status:'idle',latest:null,progress:0,error:null,file:null,checkedAt:null,kept:[]};
 let checking=null,downloading=null,notified=null,stopped=false;
 const listeners=new Set();
 // What the window sees: no file paths, only versions, sizes and dates.
 const snapshot=()=>({current:state.current,status:state.status,progress:state.progress,error:state.error,checkedAt:state.checkedAt,
  latest:state.latest&&{version:state.latest.version,size:state.latest.size,publishedAt:state.latest.publishedAt||null,inApp:Boolean(state.latest.sha256)},
  kept:state.kept.map(k=>({version:k.version,size:k.size,downloadedAt:k.downloadedAt}))});
 function set(change){state={...state,...change};const view=snapshot();for(const listener of listeners){try{listener(view);}catch{}}}
 const refreshKept=async()=>set({kept:await store.list().catch(()=>[])});
 async function run(automatic) {
  set({status:'checking',error:null});
  let release;
  try {
   const response=await fetchImpl(API,{headers:{Accept:'application/json','User-Agent':'TransitTrack-Desktop'},redirect:'error',signal:AbortSignal.timeout(15000)});
   if(!response.ok)throw Error('Update service unavailable');
   const raw=await response.text();
   if(raw.length>1024*1024)throw Error('Release response too large');
   release=selectRelease(JSON.parse(raw),currentVersion);
  } catch {
   if(!stopped)set({status:'error',error:MESSAGES.check});
   return;
  }
  if(stopped)return;
  await refreshKept();
  if(!release){set({status:'up-to-date',latest:null,file:null,checkedAt:now().toISOString()});return;}
  // Downloaded before and still exactly as checked: ready to install.
  const file=release.sha256?await store.verify(release.version,release).catch(()=>null):null;
  set({status:file?'ready':'available',latest:release,file,progress:file?1:0,checkedAt:now().toISOString()});
  if(automatic&&notified!==release.version){notified=release.version;notify(snapshot());}
 }
 function check({automatic=false}={}) {
  if(stopped)return Promise.resolve(snapshot());
  if(downloading)return downloading.then(snapshot);
  if(!checking)checking=run(automatic).finally(()=>{checking=null;});
  return checking.then(snapshot);
 }
 function download() {
  if(stopped||downloading)return (downloading||Promise.resolve()).then(snapshot);
  const release=state.latest;
  if(!release||state.status==='ready')return Promise.resolve(snapshot());
  if(!release.sha256)return Promise.resolve(openInBrowser(release.url)).then(snapshot);
  set({status:'downloading',progress:0,error:null});
  downloading=store.download(release,{onProgress:progress=>set({progress})})
   .then(file=>{set({status:'ready',file,progress:1});return refreshKept();},
    ()=>{if(!stopped)set({status:'available',progress:0,error:MESSAGES.download});})
   .finally(()=>{downloading=null;});
  return downloading.then(snapshot);
 }
 // Installs the newest download, or with a version a kept installer (to
 // reinstall). Each is checked again just before it opens.
 async function installVersion(version) {
  const target=version||state.latest?.version;
  if(!target)return snapshot();
  const file=await store.verify(target,version?null:state.latest).catch(()=>null);
  if(!file){if(!version)set({status:'available',file:null,progress:0});set({error:MESSAGES.changed});await refreshKept();return snapshot();}
  try{await install(file);}catch{set({error:MESSAGES.install});}
  return snapshot();
 }
 return {
  state:snapshot,check,download,
  install:()=>installVersion(null),
  reinstall:version=>installVersion(version),
  browser:()=>Promise.resolve(state.latest&&openInBrowser(state.latest.url)).then(snapshot),
  showFile:async version=>{const kept=state.kept.find(k=>k.version===(version||state.latest?.version));if(kept)await showFile(kept.file);return snapshot();},
  refreshKept,
  onChange:listener=>{listeners.add(listener);return ()=>listeners.delete(listener);},
  stop(){stopped=true;},
 };
}
function startUpdateChecks(checker,{setTimer=setTimeout,setRepeat=setInterval,clearTimer=clearTimeout,clearRepeat=clearInterval}={}) {
 const startup=setTimer(()=>checker.check({automatic:true}),15000),periodic=setRepeat(()=>checker.check({automatic:true}),6*60*60*1000);
 startup.unref?.();periodic.unref?.();
 return ()=>{clearTimer(startup);clearRepeat(periodic);checker.stop();};
}
module.exports={API,newer,selectRelease,createUpdateManager,startUpdateChecks};
