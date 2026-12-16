const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {isAppUrl}=require('./policy.cjs');
// Help → Check for updates: a window inside the app showing this version,
// the newest one, the download's progress, Install now, and the installers
// kept on this PC. It is a local page shipped with the app; only it can ask
// to download or install, and only through these actions.
const ACTIONS=['state','check','download','install','reinstall','browser','showFile'];
const VERSION=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
function createUpdatesWindow({BrowserWindow,ipcMain},{parent,manager}){
 let window=null;
 const page=path.join(__dirname,'updates.html');
 const trusted=pathToFileURL(page).href;
 ipcMain.handle('desktop-updates',(event,action,version)=>{
  if(!window||window.isDestroyed()||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame||String(event.senderFrame.url).split('#')[0]!==trusted)throw Error('Updates access denied.');
  if(!ACTIONS.includes(action))throw Error('Unsupported update request.');
  if(version!=null&&!VERSION.test(String(version)))throw Error('Unsupported version.');
  if(action==='check')return manager.check();
  if(action==='reinstall'&&version==null)throw Error('Choose an installer.');
  return manager[action](version??undefined);
 });
 const stopListening=manager.onChange(view=>{if(window&&!window.isDestroyed())window.webContents.send('updates-state',view);});
 function open(){
  if(window&&!window.isDestroyed()){if(window.isMinimized?.())window.restore();window.focus();return window;}
  const owner=parent();
  window=new BrowserWindow({...(owner?{parent:owner}:{}),width:780,height:720,minWidth:560,minHeight:520,title:'McSween Transport • Updates',backgroundColor:'#0d1520',
   webPreferences:{preload:path.join(__dirname,'updates-preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,partition:'updates-ui'}});
  window.webContents.session.setPermissionCheckHandler(()=>false);
  window.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  window.webContents.on('will-navigate',event=>event.preventDefault());
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.setMenuBarVisibility?.(false);
  window.on('closed',()=>{window=null;});
  window.loadFile(page);
  return window;
 }
 return {open,stop:()=>{stopListening();window?.close();},get window(){return window;}};
}
// The website, in the app window only, can open this window and ask which
// version is installed (Admin → Desktop app).
function registerUpdatesLauncher(ipcMain,getWindow,{open,info}){
 ipcMain.handle('open-updates',(event,action)=>{
  const window=getWindow();
  if(!window||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame||!isAppUrl(event.senderFrame.url))throw Error('Updates access denied.');
  if(action==='info')return info();
  if(action==='open'){open();return {ok:true};}
  throw Error('Unsupported update request.');
 });
}
module.exports={createUpdatesWindow,registerUpdatesLauncher,ACTIONS};
