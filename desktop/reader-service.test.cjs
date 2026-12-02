const {test}=require('node:test');const assert=require('node:assert/strict');
const {createReaderService,registerReaderIpc,RETRY_DELAYS}=require('./reader-service.cjs');
// A fake helper process and a hand-wound clock: each test decides when a start
// succeeds or fails and when the scheduled retries run.
function fixture({platform='win32',results=[]}={}){
 const calls={launch:0,stop:0};let onExit;const timers=[];let clock=0;const seen=[];
 const service=createReaderService({platform,now:()=>clock,
  schedule:(fn,ms)=>{const t={fn,ms};timers.push(t);return t;},cancel:t=>{const i=timers.indexOf(t);if(i>=0)timers.splice(i,1);},
  createProcess:opts=>{onExit=opts.onExit;return {launch:async()=>{calls.launch++;const r=results.shift();if(r instanceof Error)throw r;return r??{reader:'ACS ACR122 0'};},stop:()=>{calls.stop++;}};}});
 service.onChange(s=>seen.push(s.state));
 return {service,calls,timers,seen,exit:()=>onExit(0),tick:ms=>{clock+=ms;},run:async()=>{const t=timers.shift();t.fn();await new Promise(r=>setImmediate(r));return t.ms;}};
}
test('starts the helper once in the background, even when asked twice at the same time',async()=>{
 const f=fixture();
 const [a,b]=await Promise.all([f.service.ensure(),f.service.ensure()]);
 assert.equal(f.calls.launch,1);assert.deepEqual(a,{state:'running',error:null,reader:'ACS ACR122 0'});assert.deepEqual(b,a);
 assert.deepEqual(f.seen,['starting','running']);
 // Checking a running reader again doesn't flash "starting" on the page.
 await f.service.ensure();assert.deepEqual(f.seen,['starting','running']);
});
test("a start that fails says why in one line, tries 3 more times, then waits for Try again",async()=>{
 const err=Error('The reader helper exited before it was ready (code 1).\nReader startup details:\nCS1234');
 const f=fixture({results:[err,err,err,err]});
 const first=await f.service.ensure();
 assert.equal(first.state,'failed');assert.equal(first.error,'The reader helper exited before it was ready (code 1).');
 assert.deepEqual([await f.run(),await f.run(),await f.run()],RETRY_DELAYS);
 assert.equal(f.calls.launch,4);assert.equal(f.timers.length,0);
 // Try again starts over.
 const again=await f.service.restart();assert.equal(again.state,'running');assert.equal(f.calls.launch,5);
});
test('a helper that stops by itself is started again; one that keeps stopping gives up and says so',async()=>{
 const f=fixture();await f.service.ensure();
 f.tick(10*60000);f.exit();assert.equal(f.service.status().state,'stopped');
 assert.equal(await f.run(),5000);assert.equal(f.service.status().state,'running');
 // Stopping again within a minute of each start: 15 s, then 60 s, then give up.
 f.tick(1000);f.exit();assert.equal(await f.run(),15000);
 f.tick(1000);f.exit();assert.equal(await f.run(),60000);
 f.tick(1000);f.exit();
 assert.equal(f.timers.length,0);assert.equal(f.service.status().state,'failed');assert.match(f.service.status().error,/keeps stopping/);
 assert.equal(f.calls.launch,4);
});
test('quitting stops the helper and cancels any retry; an exit after that is ignored',async()=>{
 const f=fixture({results:[Error('busy')]});await f.service.ensure();assert.equal(f.timers.length,1);
 f.service.stop();assert.equal(f.timers.length,0);assert.equal(f.calls.stop,1);
 f.exit();assert.equal(f.timers.length,0);
});
test('the setup window sees the full start-up details',async()=>{
 const f=fixture({results:[Error('Windows could not launch the reader helper (EACCES).\nReader startup details:\nline 2')]});
 await assert.rejects(f.service.launchForSetup(),e=>e.message.includes('line 2'));
 assert.equal(f.service.status().error,'Windows could not launch the reader helper (EACCES).');
});
test('off Windows nothing is started',async()=>{
 const f=fixture({platform:'linux'});
 assert.deepEqual(await f.service.ensure(),{state:'unsupported',error:null,reader:null});assert.equal(f.calls.launch,0);
});
test('only the app window, on the TransitTrack site, can ask about the reader',async()=>{
 let handler;const frame={url:'https://app.mcsweenstransport.com/admin/passengers'};const window={webContents:{mainFrame:frame}};
 const f=fixture();registerReaderIpc({handle:(channel,fn)=>{assert.equal(channel,'nfc-reader');handler=fn;}},()=>window,f.service);
 const event={sender:window.webContents,senderFrame:frame};
 assert.equal(handler(event,'status').state,'stopped');
 assert.equal((await handler(event,'start')).state,'running');
 assert.throws(()=>handler(event,'stop'),/Unsupported/);
 assert.throws(()=>handler({...event,sender:{}},'start'),/denied/);
 assert.throws(()=>handler({...event,senderFrame:{url:frame.url}},'start'),/denied/);
 frame.url='https://evil.invalid/';assert.throws(()=>handler(event,'status'),/denied/);
 assert.equal(f.calls.launch,1);
});
