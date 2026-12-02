const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const crypto=require('node:crypto');
const {downloadInstaller,removeOldDownloads,PREFIX}=require('./update-download.cjs');
const bytes=Buffer.from('MZ'+'x'.repeat(5000));
const sha256=crypto.createHash('sha256').update(bytes).digest('hex');
const release=(more={})=>({version:'0.2.9',url:'https://github.com/JahvonM/transittrack/releases/download/desktop-v0.2.9/TransitTrack-Desktop-Setup-0.2.9.exe',size:bytes.length,sha256,...more});
// A response that arrives in pieces, like a real download.
const served=(body=bytes,status=200)=>async()=>new Response(new ReadableStream({start(c){for(let i=0;i<body.length;i+=1000)c.enqueue(new Uint8Array(body.subarray(i,i+1000)));c.close();}}),{status});
const tempRoot=()=>fs.mkdtempSync(path.join(os.tmpdir(),'tt-test-'));
const ours=tmp=>fs.readdirSync(tmp).filter(n=>n.startsWith(PREFIX));
test('downloads inside the app into its own folder, shows progress, and checks size and fingerprint',async()=>{
 const tmp=tempRoot();const progress=[];let asked;
 const file=await downloadInstaller(release(),{tmp,onProgress:f=>progress.push(f),fetchImpl:async(url,opts)=>{asked={url,opts};return served()();}});
 assert.equal(asked.url,release().url);assert.equal(asked.opts.redirect,'follow');
 assert.equal(path.basename(file),'TransitTrack-Desktop-Setup-0.2.9.exe');assert.ok(path.basename(path.dirname(file)).startsWith(PREFIX));
 assert.deepEqual(fs.readFileSync(file),bytes);
 assert.ok(progress.length>2);assert.equal(progress.at(-1),1);
 fs.rmSync(tmp,{recursive:true,force:true});
});
test('a download that does not match the published update is deleted and refused',async()=>{
 const tmp=tempRoot();
 const changed=Buffer.from(bytes);changed[100]^=1;
 await assert.rejects(downloadInstaller(release(),{tmp,fetchImpl:served(changed)}),/doesn't match/);
 await assert.rejects(downloadInstaller(release(),{tmp,fetchImpl:served(Buffer.concat([bytes,Buffer.from('extra')]))}),/larger/);
 await assert.rejects(downloadInstaller(release(),{tmp,fetchImpl:served(bytes.subarray(0,3000))}),/stopped before/);
 await assert.rejects(downloadInstaller(release(),{tmp,fetchImpl:served(bytes,404)}),/Download failed/);
 assert.deepEqual(ours(tmp),[]);
 fs.rmSync(tmp,{recursive:true,force:true});
});
test('an update without a published fingerprint is never downloaded here',async()=>{
 let fetched=false;
 for(const more of [{sha256:null},{sha256:'abc'},{size:0}])await assert.rejects(downloadInstaller(release(more),{fetchImpl:async()=>{fetched=true;}}),/fingerprint/);
 assert.equal(fetched,false);
});
test('old update folders are removed at the next start, and nothing else',async()=>{
 const tmp=tempRoot();
 fs.mkdirSync(path.join(tmp,PREFIX+'abc'));fs.writeFileSync(path.join(tmp,PREFIX+'abc','x.exe'),'x');
 fs.mkdirSync(path.join(tmp,'someone-else'));fs.writeFileSync(path.join(tmp,'keep.txt'),'k');
 await removeOldDownloads({tmp});
 assert.deepEqual(fs.readdirSync(tmp).sort(),['keep.txt','someone-else']);
 fs.rmSync(tmp,{recursive:true,force:true});
});
