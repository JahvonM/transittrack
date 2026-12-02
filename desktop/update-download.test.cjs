const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const crypto=require('node:crypto');
const {createInstallerStore,fileName}=require('./update-download.cjs');
const {newer}=require('./updates.cjs');
const bytes=Buffer.from('MZ'+'x'.repeat(5000));
const sha256=crypto.createHash('sha256').update(bytes).digest('hex');
const release=(more={})=>({version:'0.2.9',url:'https://github.com/JahvonM/transittrack/releases/download/desktop-v0.2.9/TransitTrack-Desktop-Setup-0.2.9.exe',size:bytes.length,sha256,...more});
// A response that arrives in pieces, like a real download.
const served=(body=bytes,status=200)=>async()=>new Response(new ReadableStream({start(c){for(let i=0;i<body.length;i+=1000)c.enqueue(new Uint8Array(body.subarray(i,i+1000)));c.close();}}),{status});
function store(fetchImpl=served()){const root=fs.mkdtempSync(path.join(os.tmpdir(),'tt-test-'));const dir=path.join(root,'TransitTrack Desktop','Updates');return {root,dir,s:createInstallerStore({dir,fetchImpl,now:()=>new Date('2026-12-03T12:00:00Z')})};}
test("downloads into the app's own Updates folder with progress, checked, and keeps it for later",async()=>{
 const {root,dir,s}=store();const progress=[];
 const file=await s.download(release(),{onProgress:f=>progress.push(f)});
 assert.equal(file,path.join(dir,fileName('0.2.9')));assert.deepEqual(fs.readFileSync(file),bytes);
 assert.ok(progress.length>2);assert.equal(progress.at(-1),1);
 assert.deepEqual(fs.readdirSync(dir).sort(),[fileName('0.2.9'),fileName('0.2.9')+'.json']);
 // Still there and still checked later (no download needed), with or without the release in hand.
 assert.equal(await s.verify('0.2.9',release()),file);assert.equal(await s.verify('0.2.9'),file);
 assert.deepEqual((await s.list()).map(k=>[k.version,k.size,k.downloadedAt]),[['0.2.9',bytes.length,'2026-12-03T12:00:00.000Z']]);
 fs.rmSync(root,{recursive:true,force:true});
});
test("a kept installer that changed, or that doesn't match the release, is not offered",async()=>{
 const {root,s}=store();const file=await s.download(release());
 assert.equal(await s.verify('0.2.9',release({sha256:'b'.repeat(64)})),null);
 fs.appendFileSync(file,'tampered');
 assert.equal(await s.verify('0.2.9'),null);assert.equal(await s.verify('0.2.9',release()),null);
 assert.equal(await s.verify('0.3.0'),null);
 fs.rmSync(root,{recursive:true,force:true});
});
test('a download that does not match the published update is refused and nothing is kept',async()=>{
 const changed=Buffer.from(bytes);changed[100]^=1;
 for(const [body,status,why] of [[changed,200,/doesn't match/],[Buffer.concat([bytes,Buffer.from('extra')]),200,/larger/],[bytes.subarray(0,3000),200,/stopped before/],[bytes,404,/Download failed/]]){
  const {root,dir,s}=store(served(body,status));
  await assert.rejects(s.download(release()),why);
  assert.deepEqual(fs.readdirSync(dir),[]);
  fs.rmSync(root,{recursive:true,force:true});
 }
});
test('an update without a published fingerprint is never downloaded here',async()=>{
 let fetched=false;const {root,s}=store(async()=>{fetched=true;});
 for(const more of [{sha256:null},{sha256:'abc'},{size:0}])await assert.rejects(s.download(release(more)),/fingerprint/);
 assert.equal(fetched,false);fs.rmSync(root,{recursive:true,force:true});
});
test('after an update, installers older than the installed version and unfinished downloads are removed',async()=>{
 const {root,dir,s}=store();fs.mkdirSync(dir,{recursive:true});
 for(const v of ['0.2.7','0.2.8','0.2.9'])fs.writeFileSync(path.join(dir,fileName(v)),'x'),fs.writeFileSync(path.join(dir,fileName(v)+'.json'),'{}');
 fs.writeFileSync(path.join(dir,fileName('0.3.0')+'.part'),'x');fs.writeFileSync(path.join(dir,'notes.txt'),'keep');
 await s.prune('0.2.8',newer);
 assert.deepEqual(fs.readdirSync(dir).sort(),[fileName('0.2.8'),fileName('0.2.8')+'.json',fileName('0.2.9'),fileName('0.2.9')+'.json','notes.txt']);
 assert.deepEqual((await s.list()).map(k=>k.version),['0.2.9','0.2.8']);
 fs.rmSync(root,{recursive:true,force:true});
});
