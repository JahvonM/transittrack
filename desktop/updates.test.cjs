const {test}=require('node:test');
const assert=require('node:assert/strict');
const {newer,selectRelease,createUpdateManager,startUpdateChecks,API}=require('./updates.cjs');
function release(v='0.2.4') {return {tag_name:'desktop-v'+v,draft:false,prerelease:false,assets:[{name:'TransitTrack-Desktop-Setup-'+v+'.exe',state:'uploaded',size:100,browser_download_url:'https://app.mcsweenstransport.com/native-releases/desktop-v'+v+'/TransitTrack-Desktop-Setup-'+v+'.exe'}]};}
test('numeric versions do not downgrade or select malformed versions',()=>{
 assert.equal(newer('0.10.0','0.9.0'),true);
 for(const v of ['0.2.3','0.2.2','0.2.4-beta','garbage','00.2.4'])assert.equal(newer(v,'0.2.3'),false);
});
test('selects the newest complete stable Windows release only',()=>{
 assert.equal(selectRelease([release('0.2.4'),release('0.3.0')],'0.2.3').version,'0.3.0');
 for(const change of [{draft:true},{prerelease:true},{tag_name:'helper-v0.2.4'},{assets:[]}])assert.equal(selectRelease([{...release(),...change}],'0.2.3'),null);
});
test('rejects foreign URLs, wrong installer names and unpublished assets',()=>{
 for(const field of [{browser_download_url:'https://evil.invalid/a.exe'},{browser_download_url:'https://github.com/JahvonM/transittrack/releases/download/desktop-v0.2.4/TransitTrack-Desktop-Setup-0.2.4.exe'},{name:'other.exe'},{state:'pending'},{size:0}]){const r=release();Object.assign(r.assets[0],field);assert.equal(selectRelease([r],'0.2.3'),null);}
});
test('checks at startup and six-hour intervals and clears both timers on exit',()=>{
 const pending=[],cleared=[];let checks=0,stopped=0;
 const stop=startUpdateChecks({check:()=>checks++,stop:()=>stopped++},{setTimer:(fn,ms)=>(pending.push({fn,ms}),1),setRepeat:(fn,ms)=>(pending.push({fn,ms}),2),clearTimer:id=>cleared.push(id),clearRepeat:id=>cleared.push(id)});
 assert.deepEqual(pending.map(p=>p.ms),[15000,21600000]);pending.forEach(p=>p.fn());assert.equal(checks,2);
 stop();assert.deepEqual(cleared,[1,2]);assert.equal(stopped,1);
});
// The Updates window's manager: check, download inside the app (into the
// kept-installers store), install when chosen; the browser when it can't.
const FP='a'.repeat(64);
function checked(v='0.2.9'){const r=release(v);r.assets[0].digest='sha256:'+FP;r.published_at='2026-12-03T10:00:00Z';return r;}
function manager({releases=[checked()],fetchImpl,kept={},download,install=async()=>{},current='0.2.8'}={}){
 const calls={download:[],install:[],browser:[],show:[],notify:[],fetch:0};const views=[];
 const store={
  verify:async(version,expected)=>{const k=kept[version];return k&&(!expected||expected.sha256===k.sha256)?k.file:null;},
  download:download||(async(r,{onProgress})=>{calls.download.push(r);onProgress(0.5);onProgress(1);kept[r.version]={file:'C:\\Updates\\setup-'+r.version+'.exe',sha256:r.sha256,size:r.size};return kept[r.version].file;}),
  list:async()=>Object.entries(kept).map(([version,k])=>({version,file:k.file,size:k.size||100,downloadedAt:null})),
 };
 const m=createUpdateManager({currentVersion:current,store,fetchImpl:fetchImpl||(async(url,opts)=>{calls.fetch++;assert.equal(url,API);assert.equal(opts.redirect,'error');return Response.json(releases);}),
  openInBrowser:async u=>calls.browser.push(u),install:async f=>{calls.install.push(f);return install(f);},showFile:async f=>calls.show.push(f),notify:v=>calls.notify.push(v.latest.version)});
 m.onChange(v=>views.push(v));
 return {m,calls,views,kept};
}
test('Check, Download update, Install now: downloads inside the app with progress, then installs the checked file',async()=>{
 const f=manager();
 const found=await f.m.check();
 assert.equal(found.status,'available');assert.deepEqual(found.latest,{version:'0.2.9',size:100,publishedAt:'2026-12-03T10:00:00Z',inApp:true});
 const done=await f.m.download();
 assert.equal(done.status,'ready');assert.equal(f.calls.download[0].sha256,FP);
 assert.deepEqual(f.views.filter(v=>v.status==='downloading').map(v=>v.progress),[0,0.5,1]);
 assert.deepEqual(done.kept.map(k=>k.version),['0.2.9']);
 await f.m.install();assert.deepEqual(f.calls.install,['C:\\Updates\\setup-0.2.9.exe']);assert.deepEqual(f.calls.browser,[]);
 // The window never sees file paths.
 assert.doesNotMatch(JSON.stringify(f.views),/Updates\\\\setup/);
});
test('an installer kept from before is ready straight away, and kept ones can be installed again or shown',async()=>{
 const f=manager({kept:{'0.2.9':{file:'C:\\Updates\\new.exe',sha256:FP},'0.2.8':{file:'C:\\Updates\\old.exe',sha256:'b'.repeat(64)}}});
 const view=await f.m.check();
 assert.equal(view.status,'ready');assert.equal(f.calls.download.length,0);
 await f.m.reinstall('0.2.8');assert.deepEqual(f.calls.install,['C:\\Updates\\old.exe']);
 await f.m.showFile('0.2.8');assert.deepEqual(f.calls.show,['C:\\Updates\\old.exe']);
});
test("an installer that changed on the PC isn't installed; it has to be downloaded again",async()=>{
 const f=manager();await f.m.check();await f.m.download();
 delete f.kept['0.2.9'];
 const view=await f.m.install();
 assert.equal(view.status,'available');assert.match(view.error,/changed on this PC/);assert.deepEqual(f.calls.install,[]);
});
test('a failed download offers the web browser; a release without a fingerprint goes to the browser',async()=>{
 const failed=manager({download:async()=>{throw Error('offline');}});
 await failed.m.check();const view=await failed.m.download();
 assert.equal(view.status,'available');assert.match(view.error,/couldn't be downloaded/);
 await failed.m.browser();assert.deepEqual(failed.calls.browser,[checked().assets[0].browser_download_url]);
 const plain=manager({releases:[release('0.2.9')]});
 const found=await plain.m.check();assert.equal(found.latest.inApp,false);
 await plain.m.download();assert.deepEqual(plain.calls.browser,[release('0.2.9').assets[0].browser_download_url]);
});
test('automatic checks tell the person once per version; offline and up-to-date are reported in the window',async()=>{
 const f=manager();
 await f.m.check({automatic:true});await f.m.check({automatic:true});await f.m.check();
 assert.deepEqual(f.calls.notify,['0.2.9']);
 const offline=manager({fetchImpl:async()=>{throw Error('private details');}});
 const view=await offline.m.check({automatic:true});
 assert.equal(view.status,'error');assert.match(view.error,/Could not check/);assert.doesNotMatch(JSON.stringify(view),/private details/);
 assert.equal((await manager({releases:[]}).m.check()).status,'up-to-date');
});
test('checks and downloads that overlap share one request; nothing happens after stop',async()=>{
 let finish;const f=manager({fetchImpl:()=>new Promise(r=>{finish=r;})});
 const a=f.m.check(),b=f.m.check();
 f.m.stop();finish(Response.json([checked()]));await Promise.all([a,b]);
 assert.deepEqual(f.calls.notify,[]);assert.notEqual(f.m.state().status,'available');
 const g=manager();await g.m.check();
 const [x,y]=await Promise.all([g.m.download(),g.m.download()]);
 assert.equal(g.calls.download.length,1);assert.equal(x.status,'ready');assert.equal(y.status,'ready');
});
test('asks the website, not GitHub, so updates keep working with the repository private',()=>{
 assert.equal(API,'https://app.mcsweenstransport.com/native-releases/desktop-releases.json');
});
