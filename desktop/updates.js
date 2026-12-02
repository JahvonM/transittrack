const $=id=>document.getElementById(id);
const mb=bytes=>Math.round((bytes||0)/1048576)+' MB';
const day=iso=>{const d=iso&&new Date(iso);return d&&!isNaN(d)?d.toLocaleDateString([],{day:'numeric',month:'short',year:'numeric'}):'';};
let current=null,busy=false;
function show(id,on){$(id).hidden=!on;}
function render(state){
 current=state;
 const latest=state.latest;
 $('current').textContent=state.current||'…';
 $('latest').textContent=latest?latest.version:state.status==='up-to-date'?state.current:'Not checked yet';
 const text={
  idle:'Checking for updates…',
  checking:'Checking for updates…',
  'up-to-date':'You have the newest version.',
  available:latest?'Version '+latest.version+' is available'+(latest.publishedAt?' (published '+day(latest.publishedAt)+')':'')+', '+mb(latest.size)+'.'+(latest.inApp?' It downloads here while you keep working.':' Download it in your web browser.'):'',
  downloading:latest?'Downloading version '+latest.version+'… '+mb(state.progress*latest.size)+' of '+mb(latest.size)+'. You can keep working.':'Downloading…',
  ready:latest?'Version '+latest.version+' is downloaded and checked. Install now closes McSween Transport and opens the installer.':'',
  error:'',
 }[state.status]??'';
 $('status').textContent=text;show('status',Boolean(text));
 const percent=Math.floor((state.progress||0)*100);
 show('progressRow',state.status==='downloading');$('progress').value=percent;$('percent').textContent=percent+'%';
 $('error').textContent=state.error||'';show('error',Boolean(state.error));
 show('download',state.status==='available'&&Boolean(latest));
 $('download').textContent=latest&&!latest.inApp?'Download in browser':'Download update';
 show('install',state.status==='ready');
 show('showFile',state.status==='ready');
 show('browser',Boolean(state.error&&latest&&state.status==='available'&&latest.inApp));
 show('check',!['checking','downloading'].includes(state.status));
 const list=$('kept');list.replaceChildren();
 if(!state.kept?.length){const li=document.createElement('li');li.className='empty';li.textContent='None yet.';list.appendChild(li);}
 for(const k of state.kept||[]){
  const li=document.createElement('li');
  const label=document.createElement('span');
  label.textContent='Version '+k.version+(k.version===state.current?' (installed)':'')+' · '+mb(k.size)+(k.downloadedAt?' · downloaded '+day(k.downloadedAt):'');
  const again=document.createElement('button');again.textContent=k.version===state.current?'Install again':'Install';again.setAttribute('aria-label',again.textContent+' version '+k.version);
  again.addEventListener('click',()=>act('reinstall',k.version));
  const folder=document.createElement('button');folder.className='secondary';folder.textContent='Show in folder';folder.setAttribute('aria-label','Show version '+k.version+' in its folder');
  folder.addEventListener('click',()=>act('showFile',k.version));
  li.append(label,again,folder);list.appendChild(li);
 }
 document.querySelectorAll('button').forEach(b=>{b.disabled=busy;});
}
async function act(action,version){
 if(busy)return;busy=true;if(current)render(current);
 try{const state=await window.desktopUpdates.run(action,version);if(state)render(state);}
 catch(error){$('error').textContent=String(error?.message||error).replace(/^Error invoking remote method '[^']*': (Error: )?/,'');show('error',true);}
 finally{busy=false;if(current)render(current);}
}
for(const [id,action] of [['check','check'],['download','download'],['install','install'],['browser','browser'],['showFile','showFile']])$(id).addEventListener('click',()=>act(action));
window.desktopUpdates.onState(render);
window.desktopUpdates.run('state').then(state=>{render(state);if(state.status==='idle')act('check');});
