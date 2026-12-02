const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {once}=require('node:events');
// Downloads a desktop update inside the app (no web browser), into its own
// new folder under the system temp folder. The file is checked against the
// size and SHA-256 fingerprint GitHub publishes for the release asset before
// it can be installed; anything else is deleted and refused.
const PREFIX='tt-desktop-update-';
const name=version=>'TransitTrack-Desktop-Setup-'+version+'.exe';
async function downloadInstaller(release,{fetchImpl=fetch,tmp=os.tmpdir(),onProgress=()=>{},timeoutMs=20*60*1000}={}){
 if(!/^[0-9a-f]{64}$/.test(release?.sha256||'')||!Number.isSafeInteger(release.size)||release.size<=0)throw Error('This update has no published fingerprint.');
 const dir=await fsp.mkdtemp(path.join(tmp,PREFIX));
 const file=path.join(dir,name(release.version));
 let out=null;
 try{
  const response=await fetchImpl(release.url,{headers:{Accept:'application/octet-stream','User-Agent':'TransitTrack-Desktop'},redirect:'follow',signal:AbortSignal.timeout(timeoutMs)});
  if(!response.ok||!response.body)throw Error('Download failed ('+response.status+').');
  out=fs.createWriteStream(file,{flags:'wx'});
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
  return file;
 }catch(error){
  out?.destroy();
  await fsp.rm(dir,{recursive:true,force:true}).catch(()=>{});
  throw error;
 }
}
// Installers from earlier updates have finished by the next start: remove
// their folders (only ours, by name).
async function removeOldDownloads({tmp=os.tmpdir()}={}){
 const entries=await fsp.readdir(tmp,{withFileTypes:true}).catch(()=>[]);
 await Promise.all(entries.filter(e=>e.isDirectory()&&e.name.startsWith(PREFIX)).map(e=>fsp.rm(path.join(tmp,e.name),{recursive:true,force:true}).catch(()=>{})));
}
module.exports={downloadInstaller,removeOldDownloads,PREFIX};
