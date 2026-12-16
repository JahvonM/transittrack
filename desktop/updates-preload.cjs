const {contextBridge,ipcRenderer}=require('electron');
const allowed=new Set(['state','check','download','install','reinstall','browser','showFile']);
contextBridge.exposeInMainWorld('desktopUpdates',{
 run:(action,version)=>allowed.has(action)?ipcRenderer.invoke('desktop-updates',action,version):Promise.reject(Error('Unsupported update action')),
 onState:callback=>{const listener=(_event,state)=>callback(state);ipcRenderer.on('updates-state',listener);return ()=>ipcRenderer.removeListener('updates-state',listener);},
});
