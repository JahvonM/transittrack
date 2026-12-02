const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {once}=require('node:events');
// Desktop installers, downloaded inside the app and kept in the app's own
// folder (…\TransitTrack Desktop\Updates), so they're there to install or
// reinstall later. Each one is checked against the size and SHA-256
// fingerprint GitHub publishes for the release before it is kept, and again
// before it is installed. A note beside it (.json) records what it was
// checked against.
const fileName=version=>'TransitTrack-Desktop-Setup-'+version+'.exe';
const VERSION=/^TransitTrack-Desktop-Setup-((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))\.exe$/;
const FINGERPRINT=/^[0-9a-f]{64}$/;
async function hashFile(file){
 const hash=crypto.createHash('sha256');let size=0;
 for await(const chunk of fs.createReadStream(file)){hash.update(chunk);size+=chunk.length;}
 return {sha256:hash.digest('hex'),size};
}
function createInstallerStore({dir,fetchImpl=fetch,timeoutMs=20*60*1000,now=()=>new Date()}){
 const where=version=>path.join(dir,fileName(version));
 async function note(version){try{return JSON.parse(await fsp.readFile(where(version)+'.json','utf8'));}catch{return null;}}
 // The kept installer for this version, if it is still exactly what was
 // checked; otherwise null.
 async function verify(version,expected){
  const file=where(version),saved=await note(version);
  const want=expected||saved;
  if(!want||!FINGERPRINT.test(want.sha256||'')||(saved&&saved.sha256!==want.sha256))return null;
  try{const got=await hashFile(file);return got.sha256===want.sha256&&got.size===want.size?file:null;}catch{return null;}
 }
 async function download(release,{onProgress=()=>{}}={}){
  if(!FINGERPRINT.test(release?.sha256||'')||!Number.isSafeInteger(release.size)||release.size<=0)throw Error('This update has no published fingerprint.');
  await fsp.mkdir(dir,{recursive:true});
  const file=where(release.version),part=file+'.part';
  let out=null;
  try{
   const response=await fetchImpl(release.url,{headers:{Accept:'application/octet-stream','User-Agent':'TransitTrack-Desktop'},redirect:'follow',signal:AbortSignal.timeout(timeoutMs)});
   if(!response.ok||!response.body)throw Error('Download failed ('+response.status+').');
   out=fs.createWriteStream(part,{flags:'w'});
   let failed=null;out.on('error',e=>{failed=e;});
   const hash=crypto.createHash('sha256');
   let received=0,shown=-1;
   for await(const chunk of response.body){
    if(failed)throw failed;
    received+=chunk.length;
    if(received>release.size)throw Error('The download is larger than the published update.');
    hash.update(chunk);
    if(!out.write(chunk))await once(out,'drain');
    const percent=Math.floor(received*100/release.size);
    if(percent!==shown){shown=percent;onProgress(received/release.size);}
   }
   await new Promise((resolve,reject)=>out.end(e=>(e||failed?reject(e||failed):resolve())));
   out=null;
   if(received!==release.size)throw Error('The download stopped before it finished.');
   if(hash.digest('hex')!==release.sha256)throw Error("The download doesn't match the published update.");
   await fsp.writeFile(file+'.json',JSON.stringify({version:release.version,size:release.size,sha256:release.sha256,downloadedAt:now().toISOString()}));
   await fsp.rename(part,file);
   return file;
  }catch(error){
   out?.destroy();
   await fsp.rm(part,{force:true}).catch(()=>{});
   throw error;
  }
 }
 // Installers kept on this PC, newest first.
 async function list(){
  const names=await fsp.readdir(dir).catch(()=>[]);
  const kept=[];
  for(const name of names){
   const version=VERSION.exec(name)?.[1];if(!version)continue;
   const saved=await note(version);
   const stat=await fsp.stat(path.join(dir,name)).catch(()=>null);
   if(stat?.isFile())kept.push({version,file:path.join(dir,name),size:stat.size,downloadedAt:saved?.downloadedAt||null});
  }
  const parts=v=>v.split('.').map(Number);
  return kept.sort((a,b)=>{const x=parts(a.version),y=parts(b.version);for(let i=0;i<3;i++)if(x[i]!==y[i])return y[i]-x[i];return 0;});
 }
 // Keep the installer for this version and newer ones; remove older ones and
 // unfinished downloads.
 async function prune(currentVersion,newer){
  const names=await fsp.readdir(dir).catch(()=>[]);
  await Promise.all(names.map(name=>{
   const version=VERSION.exec(name.replace(/\.(json|part)$/,''))?.[1];
   if(!version)return null;
   const unfinished=name.endsWith('.part');
   if(!unfinished&&(version===currentVersion||newer(version,currentVersion)))return null;
   return fsp.rm(path.join(dir,name),{force:true}).catch(()=>{});
  }));
 }
 return {download,verify,list,prune,dir};
}
module.exports={createInstallerStore,fileName,hashFile};
