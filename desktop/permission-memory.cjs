// What the desktop app has been told once and shouldn't ask again, kept in
// permissions.json in the app's data folder:
// - the answers to "Allow McSween Transport to use your location?" (and
//   notifications, and the NFC reader), so the question doesn't come back
//   every time a map opens;
// - the sites whose links may open in the browser without "Open in your
//   browser?" every time (company mail is trusted from the start).
// Help → Reset permissions forgets them all.
const KINDS=['notifications','geolocation','loopback-network'];
// Opened straight in the browser: the company's email (src/lib/companyMail.js).
const TRUSTED_SITES=['https://openinbox.modestejahvon.workers.dev'];

function createPermissionMemory({fs,file}){
 let saved=null;
 const read=()=>{
  if(saved)return saved;
  try{
   const data=JSON.parse(fs.readFileSync(file,'utf8'));
   saved=Object.fromEntries(KINDS.filter(k=>typeof data?.[k]==='boolean').map(k=>[k,data[k]]));
   saved.sites=Array.isArray(data?.sites)?data.sites.filter(s=>typeof s==='string'&&/^https:\/\/[^/\s]+$/.test(s)).slice(0,100):[];
  }catch{saved={sites:[]};}
  return saved;
 };
 const write=()=>{try{fs.writeFileSync(file,JSON.stringify(saved));}catch{/* not saved: asked again next time */}};
 return {
  // true / false when answered before, undefined when not.
  get:kind=>read()[kind],
  set(kind,allowed){
   if(!KINDS.includes(kind))return;
   saved={...read(),[kind]:!!allowed};
   write();
  },
  // A site (its origin, e.g. https://example.com) whose links open without asking.
  trustsSite:origin=>TRUSTED_SITES.includes(origin)||read().sites.includes(origin),
  trustSite(origin){
   if(typeof origin!=='string'||!/^https:\/\/[^/\s]+$/.test(origin))return;
   const current=read();
   if(current.sites.includes(origin))return;
   saved={...current,sites:[...current.sites,origin]};
   write();
  },
  reset(){saved={sites:[]};try{fs.rmSync(file,{force:true});}catch{/* nothing saved */}},
 };
}

module.exports={createPermissionMemory,PERMISSION_KINDS:KINDS,TRUSTED_SITES};
