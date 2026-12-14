const {app,BrowserWindow,Menu,dialog,shell,ipcMain,screen}=require('electron');
const path=require('node:path');
const {APP_ORIGIN,isAppUrl,externalUrl}=require('./policy.cjs');
const {startBrowserSignIn,providerFromLoginUrl,providerFromRedirect,returnPathFromLoginUrl,signedInUrl,PROVIDER_NAMES}=require('./browser-signin.cjs');
const {createUpdateManager,startUpdateChecks,newer}=require('./updates.cjs');
const DESKTOP_VERSION=require('./package.json').version;
let mainWindow,deviceSetup,browserSignIn=null,updateManager,updatesWindow,stopUpdateChecks,displays;
app.enableSandbox();
// Keep saved sign-ins and settings where the app kept them before it was
// renamed from TransitTrack Desktop (Windows derives this folder from the name).
app.setPath('userData',path.join(app.getPath('appData'),'TransitTrack Desktop'));
// Answers the app shouldn't ask for again (permission-memory.cjs).
const permissionMemory=require('./permission-memory.cjs').createPermissionMemory({fs:require('node:fs'),file:path.join(app.getPath('userData'),'permissions.json')});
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
 const origin=new URL(url).origin;
 // Company mail, and sites the person said to always open, go straight to the browser.
 if(permissionMemory.trustsSite(origin)){await shell.openExternal(url);return;}
 const {response,checkboxChecked}=await dialog.showMessageBox(mainWindow,{type:'question',title:'Open in your browser?',message:'This link opens outside McSween Transport Desktop.',detail:origin,buttons:['Cancel','Open browser'],defaultId:0,cancelId:0,checkboxLabel:'Always open links to this site in my browser',checkboxChecked:false});
 if(response!==1)return;
 if(checkboxChecked)permissionMemory.trustSite(origin);
 await shell.openExternal(url);
}
// The NFC card reader runs hidden in the background while the app is open
// (reader-service.cjs), so card pages connect by themselves. The setup window
// shares the same reader.
const readerService=require('./reader-service.cjs').createDesktopReader(app);
require('./reader-service.cjs').registerReaderIpc(ipcMain,()=>mainWindow,readerService);
readerService.onChange(status=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('nfc-reader-changed',status);});
// Updates: Help → Check for updates opens the Updates window (updates-window.cjs).
// New versions download inside the app into its own folder, are checked, and
// install when the person chooses. While one downloads, the taskbar button
// and the title show how far it has got.
const TITLE='McSween Transport Desktop';
let windowTitle=TITLE;
function showDownload(view) {
 const downloading=view.status==='downloading';
 windowTitle=downloading?TITLE+' · Downloading update '+Math.floor(view.progress*100)+'%':TITLE;
 if(!mainWindow||mainWindow.isDestroyed())return;
 mainWindow.setProgressBar?.(downloading?view.progress:-1);
 mainWindow.setTitle(windowTitle);
}
function openUpdates() {updatesWindow?.open();}
// A new version found by the automatic check: say so once, and open the
// Updates window if the person wants it now.
async function offerUpdate(view) {
 const ready=view.status==='ready';
 const {response}=await dialog.showMessageBox(mainWindow,{type:'info',title:'McSween Transport update available',message:'McSween Transport Desktop '+view.latest.version+' is available.',
  detail:'Installed version: '+view.current+'. '+(ready?'It is downloaded and checked.':view.latest.inApp?'It downloads inside the app while you keep working.':'It downloads in your web browser.')+' You choose when to install. Your account and saved app settings are kept.',
  buttons:['Later',ready?'Install now':'Download update'],defaultId:0,cancelId:0,noLink:true});
 if(response!==1)return;
 openUpdates();
 if(ready)await updateManager.install();else await updateManager.download();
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
require('./updates-window.cjs').registerUpdatesLauncher(ipcMain,()=>mainWindow,{open:openUpdates,info:()=>{const view=updateManager?.state();return {current:DESKTOP_VERSION,status:view?.status||'idle',latest:view?.latest?.version||null};}});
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
  // Asked once, then remembered (permission-memory.cjs; Help → Reset permissions).
  const known=permissionMemory.get(permission);
  if(typeof known==='boolean'){callback(known);return;}
  const {response,checkboxChecked}=await dialog.showMessageBox(mainWindow,{type:'question',title:'McSween Transport permission',message:permission==='loopback-network'?'Allow McSween Transport to connect to the local NFC reader?':permission==='geolocation'?'Allow McSween Transport to use your location?':'Allow McSween Transport desktop notifications?',buttons:['Deny','Allow'],defaultId:0,cancelId:0,checkboxLabel:'Remember my choice',checkboxChecked:true});
  if(checkboxChecked)permissionMemory.set(permission,response===1);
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
 const installers=require('./update-download.cjs').createInstallerStore({dir:path.join(app.getPath('userData'),'Updates')});
 updateManager=createUpdateManager({currentVersion:DESKTOP_VERSION,store:installers,openInBrowser:url=>shell.openExternal(url),install:installUpdate,showFile:file=>shell.showItemInFolder(file),notify:view=>{offerUpdate(view).catch(()=>{});}});
 updateManager.onChange(showDownload);
 updatesWindow=require('./updates-window.cjs').createUpdatesWindow({BrowserWindow,ipcMain},{parent:()=>mainWindow,manager:updateManager});
 if(app.isPackaged){
  // Keep installers for this version and newer; remove older ones.
  installers.prune(DESKTOP_VERSION,newer).catch(()=>{});
  stopUpdateChecks=startUpdateChecks(updateManager);
 }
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
  {label:'Help',submenu:[{label:'Reset permissions (location, notifications, card reader, links)',click:()=>{permissionMemory.reset();dialog.showMessageBox(mainWindow,{type:'info',message:'Permissions reset',detail:'McSween Transport will ask again the next time it needs your location, notifications or the card reader, or opens a link in your browser. Company mail still opens straight away.'}).catch(()=>{});}},{type:'separator'},{label:'Check for updates',click:()=>{openUpdates();updateManager.check().catch(()=>{});}},{label:'About McSween Transport Desktop',click:()=>dialog.showMessageBox(mainWindow,{type:'info',message:'McSween Transport Desktop '+DESKTOP_VERSION,detail:'Admin and Mechanic workspaces. Uses your existing account permissions. Internet is needed for live data. Sign in with email and password, or with Google or Apple through your web browser. The NFC card reader starts by itself in the background. USB tablet setup, NFC reader tests and Office displays are available under Devices. New Windows versions are checked at startup and every six hours. Help → Check for updates shows this version, downloads new ones inside the app, keeps the installers on this PC and installs when you choose.'})}]}
 ]));
 // Let the website validate the saved session and reopen the correct workspace.
 openRoute('/');
 // Start the card reader in the background; nothing opens on screen. Only
 // in the installed app: run from the source folder (and in its tests) the
 // setup window's Start reader starts it.
 if(app.isPackaged)readerService.ensure().catch(()=>{});
}
app.on('window-all-closed',()=>app.quit());

// Quitting with display windows open: close them first (each ends its camera
// views), then quit; otherwise their close step would cancel the quit.
let displaysClosedForQuit=false;
app.on('before-quit',event=>{
 if(displays&&displays.count()>0&&!displaysClosedForQuit){event.preventDefault();displaysClosedForQuit=true;displays.closeAll().finally(()=>app.quit());return;}
 stopUpdateChecks?.();updateManager?.stop();updatesWindow?.stop();deviceSetup?.stop();readerService.stop();browserSignIn?.cancel();
});
