const {app,BrowserWindow,Menu,dialog,shell,ipcMain,screen}=require('electron');
const path=require('node:path');
const {APP_ORIGIN,isAppUrl,externalUrl}=require('./policy.cjs');
const {startBrowserSignIn,providerFromLoginUrl,providerFromRedirect,returnPathFromLoginUrl,signedInUrl,PROVIDER_NAMES}=require('./browser-signin.cjs');
const {createUpdateChecker,startUpdateChecks}=require('./updates.cjs');
const DESKTOP_VERSION=require('./package.json').version;
let mainWindow,deviceSetup,browserSignIn=null,updateChecker,stopUpdateChecks,displays;
app.enableSandbox();
// Keep saved sign-ins and settings where the app kept them before it was
// renamed from TransitTrack Desktop (Windows derives this folder from the name).
app.setPath('userData',path.join(app.getPath('appData'),'TransitTrack Desktop'));
app.setAppUserModelId('com.transittrack.desktop');
if(!app.requestSingleInstanceLock()) app.quit();
else {
 app.on('second-instance',()=>{if(mainWindow){if(mainWindow.isMinimized())mainWindow.restore();mainWindow.focus();}});
 app.whenReady().then(createWindow);
}
function openRoute(route='/') {
 if(mainWindow)mainWindow.loadURL(APP_ORIGIN+route).catch(showOffline);
}
function showOffline() {
 if(mainWindow&&!mainWindow.isDestroyed())mainWindow.loadFile(path.join(__dirname,'offline.html')).catch(()=>{});
}
// Google/Apple block sign-in inside app windows, so finish it in the person's
// own browser and receive the session back on a one-time loopback listener.
async function signInWithBrowser(provider,returnPath='/') {
 browserSignIn?.cancel();
 const flow=startBrowserSignIn({openExternal:url=>shell.openExternal(url),provider,returnPath});
 browserSignIn=flow;
 const closeDialog=new AbortController();
 flow.result.then(token=>{
  closeDialog.abort();
  if(!mainWindow||mainWindow.isDestroyed())return;
  if(mainWindow.isMinimized())mainWindow.restore();
  mainWindow.show();mainWindow.focus();
  if(!mainWindow.isFocused?.()){mainWindow.flashFrame?.(true);mainWindow.once('focus',()=>mainWindow?.flashFrame?.(false));}
  mainWindow.loadURL(signedInUrl(token,flow.returnPath)).catch(showOffline);
 },()=>closeDialog.abort()).finally(()=>{if(browserSignIn===flow)browserSignIn=null;});
 try{await flow.opened;}
 catch{
  flow.cancel();
  await dialog.showMessageBox(mainWindow,{type:'error',title:'Sign in',message:'Your web browser could not be opened.',detail:'Set a default web browser in Windows Settings and try again, or sign in with email and password.'});
  return;
 }
 const name=PROVIDER_NAMES[flow.provider]||'your account';
 while(!flow.finished){
  const {response}=await dialog.showMessageBox(mainWindow,{type:'info',title:'Finish signing in',message:'Finish signing in with '+name+' in your web browser',detail:'McSween Transport opened in your web browser. Sign in there, then choose "Open TransitTrack Desktop". This window signs in by itself when you finish.\n\nIf your browser asks to let the site connect to apps on this device, choose Allow.',buttons:['Cancel sign-in','Open browser again'],defaultId:1,cancelId:0,noLink:true,signal:closeDialog.signal});
  if(closeDialog.signal.aborted||flow.finished)break;
  if(response===1){await flow.reopen().catch(()=>{});continue;}
  flow.cancel();
 }
}
async function openExternal(value) {
 const url=externalUrl(value);if(!url)return;
 const {response}=await dialog.showMessageBox(mainWindow,{type:'question',title:'Open in your browser?',message:'This link opens outside McSween Transport Desktop.',detail:new URL(url).origin,buttons:['Cancel','Open browser'],defaultId:0,cancelId:0});
 if(response===1)await shell.openExternal(url);
}
// The NFC card reader runs hidden in the background while the app is open
// (reader-service.cjs), so card pages connect by themselves. The setup window
// shares the same reader.
const readerService=require('./reader-service.cjs').createDesktopReader(app);
require('./reader-service.cjs').registerReaderIpc(ipcMain,()=>mainWindow,readerService);
readerService.onChange(status=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('nfc-reader-changed',status);});
// Updates download inside the app, with progress on the taskbar button and in
// the title, and are checked before they can be installed (update-download.cjs).
const TITLE='McSween Transport Desktop';
let windowTitle=TITLE;
async function downloadUpdate(release) {
 const show=fraction=>{windowTitle=fraction<0?TITLE:TITLE+' · Downloading update '+Math.floor(fraction*100)+'%';if(!mainWindow||mainWindow.isDestroyed())return;mainWindow.setProgressBar(fraction);mainWindow.setTitle(windowTitle);};
 show(0);
 try{return await require('./update-download.cjs').downloadInstaller(release,{onProgress:show});}
 finally{show(-1);}
}
// Opens the checked installer on its own and closes the app so it can update.
async function installUpdate(file) {
 const child=require('node:child_process').spawn(file,[],{detached:true,stdio:'ignore',shell:false,windowsHide:false});
 await new Promise((resolve,reject)=>{child.once('error',reject);child.once('spawn',resolve);});
 child.unref();
 app.quit();
}
function openDeviceSetup(target='tablet') {
 deviceSetup ||= require('./setup-main.cjs').createDeviceSetup(require('electron'),mainWindow,readerService);
 deviceSetup.open(target);
}
require('./setup-launch.cjs').registerSetupLauncher(ipcMain,()=>mainWindow,openDeviceSetup);
// Office displays: windows on monitors connected to this computer (displays.cjs).
const DISPLAY_ACTIONS=['screens','list','open','close','closeAll','fullscreen','refresh','show'];
ipcMain.handle('office-displays',(event,action,...args)=>{
 if(!displays||!mainWindow||event.sender!==mainWindow.webContents||!isAppUrl(event.senderFrame?.url||event.sender.getURL()))throw new Error('Not allowed');
 if(!DISPLAY_ACTIONS.includes(action))throw new Error('Unknown action');
 return displays[action](...args);
});
ipcMain.handle('office-display-credential',event=>displays?.credentialFor(event.sender)||null);
function createWindow() {
 mainWindow=new BrowserWindow({width:1440,height:960,minWidth:1000,minHeight:700,title:'McSween Transport Desktop',backgroundColor:'#0d1520',icon:path.join(__dirname,'assets','icon.ico'),show:false,webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,nodeIntegrationInWorker:false,contextIsolation:true,sandbox:true,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false,partition:'persist:transittrack-desktop'}});
 mainWindow.once('ready-to-show',()=>mainWindow.show());
 mainWindow.webContents.on('page-title-updated',event=>{event.preventDefault();mainWindow.setTitle(windowTitle);});
 const ses=mainWindow.webContents.session;
 ses.setPermissionCheckHandler((contents,permission,origin)=>isAppUrl(origin)&&['notifications','geolocation','loopback-network'].includes(permission));
 ses.setPermissionRequestHandler(async(contents,permission,callback)=>{
  if(!isAppUrl(contents.getURL())||!['notifications','geolocation','loopback-network'].includes(permission)){callback(false);return;}
  const {response}=await dialog.showMessageBox(mainWindow,{type:'question',title:'McSween Transport permission',message:permission==='loopback-network'?'Allow McSween Transport to connect to the local NFC reader?':permission==='geolocation'?'Allow TransitTrack to use your location?':'Allow TransitTrack desktop notifications?',buttons:['Deny','Allow'],defaultId:0,cancelId:0});
  callback(response===1);
 });
 mainWindow.webContents.on('will-navigate',(event,url)=>{
  const provider=providerFromLoginUrl(url);
  if(provider){event.preventDefault();signInWithBrowser(provider,returnPathFromLoginUrl(url)).catch(()=>{});return;}
  if(!isAppUrl(url)){event.preventDefault();openExternal(url).catch(()=>{});}
 });
 mainWindow.webContents.on('will-redirect',(event,url)=>{
  if(isAppUrl(url)&&!providerFromLoginUrl(url))return;
  event.preventDefault();
  const provider=providerFromLoginUrl(url)||providerFromRedirect(url);
  if(provider){signInWithBrowser(provider,returnPathFromLoginUrl(url)).catch(()=>{});return;}
  dialog.showMessageBox(mainWindow,{type:'info',message:'That page opens outside McSween Transport Desktop.',detail:'To sign in, use Workspace → Sign in / switch account.'});
 });
 mainWindow.webContents.setWindowOpenHandler(({url})=>{
  if(isAppUrl(url)){openRoute(new URL(url).pathname+new URL(url).search+new URL(url).hash);}
  else openExternal(url).catch(()=>{});
  return {action:'deny'};
 });
 mainWindow.webContents.on('did-fail-load',(_event,code,_description,url,isMainFrame)=>{
  if(isMainFrame&&code!==-3&&isAppUrl(url))showOffline();
 });
 mainWindow.webContents.on('will-attach-webview',event=>event.preventDefault());
 displays=require('./displays.cjs').createDisplayManager({BrowserWindow,screen,fs:require('node:fs'),path,userData:app.getPath('userData'),appOrigin:APP_ORIGIN,preload:path.join(__dirname,'display-preload.cjs'),
  onChange:list=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('office-displays-changed',list);}});
 // Display windows depend on the main window's sign-in: they close with it.
 mainWindow.on('close',()=>displays?.closeAll());
 mainWindow.on('closed',()=>{mainWindow=null;});
 updateChecker=createUpdateChecker({currentVersion:DESKTOP_VERSION,showMessage:options=>dialog.showMessageBox(mainWindow,options),openDownload:url=>shell.openExternal(url),
  download:downloadUpdate,install:installUpdate,showFile:file=>shell.showItemInFolder(file)});
 if(app.isPackaged){stopUpdateChecks=startUpdateChecks(updateChecker);require('./update-download.cjs').removeOldDownloads().catch(()=>{});}
 Menu.setApplicationMenu(Menu.buildFromTemplate([
  {label:'Workspace',submenu:[
   {label:'My workspace',accelerator:'Ctrl+Home',click:()=>openRoute('/')},
   {label:'Admin',click:()=>openRoute('/admin')},
   {label:'Mechanic',click:()=>openRoute('/mechanic')},
   {type:'separator'},
   {label:'Sign in / switch account',click:()=>openRoute('/login')},
   {type:'separator'},{role:'quit'}
  ]},
  {label:'Devices',submenu:[{label:'Tablet & NFC setup',click:()=>{openDeviceSetup();}},{label:'Office displays',click:()=>openRoute('/admin/office-displays')}]},
  {label:'Edit',submenu:[{role:'undo'},{role:'redo'},{type:'separator'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}]},
  {label:'View',submenu:[{label:'Reconnect / reload',accelerator:'Ctrl+R',click:()=>isAppUrl(mainWindow?.webContents.getURL())?mainWindow.reload():openRoute('/')},{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{role:'togglefullscreen'}]},
  {label:'Help',submenu:[{label:'Check for updates',click:()=>updateChecker.check(true)},{label:'About McSween Transport Desktop',click:()=>dialog.showMessageBox(mainWindow,{type:'info',message:'McSween Transport Desktop '+DESKTOP_VERSION,detail:'Admin and Mechanic workspaces. Uses your existing account permissions. Internet is needed for live data. Sign in with email and password, or with Google or Apple through your web browser. The NFC card reader starts by itself in the background. USB tablet setup, NFC reader tests and Office displays are available under Devices. New Windows versions are checked at startup and every six hours, download inside the app and install when you choose. Use Help → Check for updates at any time.'})}]}
 ]));
 // Let the website validate the saved session and reopen the correct workspace.
 openRoute('/');
 // Start the card reader in the background; nothing opens on screen.
 readerService.ensure().catch(()=>{});
}
app.on('window-all-closed',()=>app.quit());

// Quitting with display windows open: close them first (each ends its camera
// views), then quit; otherwise their close step would cancel the quit.
let displaysClosedForQuit=false;
app.on('before-quit',event=>{
 if(displays&&displays.count()>0&&!displaysClosedForQuit){event.preventDefault();displaysClosedForQuit=true;displays.closeAll().finally(()=>app.quit());return;}
 stopUpdateChecks?.();updateChecker?.stop();deviceSetup?.stop();readerService.stop();browserSignIn?.cancel();
});
