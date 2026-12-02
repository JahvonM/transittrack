const {test}=require('node:test');const assert=require('node:assert/strict');const {EventEmitter}=require('node:events');const {pathToFileURL}=require('node:url');const path=require('node:path');
const {createUpdatesWindow,registerUpdatesLauncher}=require('./updates-window.cjs');
function fakeManager(){const calls=[];const m={onChange:()=>()=>{},state:()=>({status:'idle'})};for(const a of ['check','download','install','reinstall','browser','showFile'])m[a]=async v=>{calls.push(v===undefined?a:a+' '+v);return {status:'idle'};};return {m,calls};}
test('only the Updates window itself can check, download or install, with a plain version number',async()=>{
 let handler,window;
 class Window extends EventEmitter{constructor(options){super();this.options=options;this.webContents=new EventEmitter();this.webContents.mainFrame={url:pathToFileURL(path.join(__dirname,'updates.html')).href};this.webContents.session={setPermissionCheckHandler:fn=>this.check=fn,setPermissionRequestHandler(){}};this.webContents.setWindowOpenHandler=fn=>this.popup=fn;window=this;}loadFile(file){this.file=file;}isDestroyed(){return false;}focus(){}}
 const {m,calls}=fakeManager();
 const updates=createUpdatesWindow({BrowserWindow:Window,ipcMain:{handle:(channel,fn)=>{assert.equal(channel,'desktop-updates');handler=fn;}}},{parent:()=>null,manager:m});
 await assert.rejects(async()=>handler({sender:{},senderFrame:{}},'check'),/denied/);// no window yet
 updates.open();
 assert.equal(window.options.webPreferences.sandbox,true);assert.equal(window.options.webPreferences.nodeIntegration,false);assert.equal(window.options.webPreferences.contextIsolation,true);
 assert.ok(window.file.endsWith('updates.html'));assert.equal(window.popup().action,'deny');assert.equal(window.check(),false);
 const event={sender:window.webContents,senderFrame:window.webContents.mainFrame};
 await handler(event,'check');await handler(event,'download');await handler(event,'reinstall','0.2.8');await handler(event,'showFile','0.2.9');
 assert.deepEqual(calls,['check','download','reinstall 0.2.8','showFile 0.2.9']);
 assert.throws(()=>handler(event,'exec'),/Unsupported/);
 assert.throws(()=>handler(event,'reinstall','..\\..\\evil'),/Unsupported version/);
 assert.throws(()=>handler(event,'reinstall'),/Choose/);
 assert.throws(()=>handler({...event,sender:{}},'install'),/denied/);
 assert.throws(()=>handler({...event,senderFrame:{url:event.senderFrame.url}},'install'),/denied/);
 event.senderFrame.url='https://app.mcsweenstransport.com/';assert.throws(()=>handler(event,'install'),/denied/);
 assert.equal(calls.length,4);
});
test('the website, in the app window only, can open Updates and read the installed version',()=>{
 let handler;const opened=[];const frame={url:'https://app.mcsweenstransport.com/admin/desktop-app'};const window={webContents:{mainFrame:frame}};
 registerUpdatesLauncher({handle:(_c,fn)=>handler=fn},()=>window,{open:()=>opened.push(1),info:()=>({current:'0.2.9',status:'idle',latest:null})});
 const event={sender:window.webContents,senderFrame:frame};
 assert.deepEqual(handler(event,'info'),{current:'0.2.9',status:'idle',latest:null});
 assert.deepEqual(handler(event,'open'),{ok:true});assert.equal(opened.length,1);
 assert.throws(()=>handler(event,'install'),/Unsupported/);
 assert.throws(()=>handler({...event,sender:{}},'open'),/denied/);
 frame.url='https://evil.invalid/';assert.throws(()=>handler(event,'open'),/denied/);
});
