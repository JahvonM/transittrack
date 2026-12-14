import { createClientFromRequest } from '../_shared/base44-compat.ts';
import { forOperator } from '../_shared/operators.ts';
import { isMainAdmin, MAIN_ADMINS_ONLY } from '../_shared/mainAdmin.ts';
const PAIR_TTL_MS=15*60_000;
// A driver's own phone: the driver installs the store app first, so its code lasts longer.
const OWN_PHONE_TTL_MS=7*86400_000;
// A tablet pass (DeviceCredential) lasts 90 days from pairing. An administrator
// may renew it in its last 30 days, for a tablet still on the bus and company
// it was paired for and online this week. Anything else needs a new pairing code.
const PASS_MS=90*86400_000,RENEW_WINDOW_MS=30*86400_000,SEEN_WITHIN_MS=7*86400_000;
async function digest(value) {
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
function fail(status,message){throw Object.assign(new Error(message),{status});}
function randomAccessCode() {
 const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let code='';
 while(code.length<12){const byte=crypto.getRandomValues(new Uint8Array(1))[0];if(byte<Math.floor(256/alphabet.length)*alphabet.length)code+=alphabet[byte%alphabet.length];}
 return code;
}
async function uniqueAccessCode(db,entity,field) {
 // Sequential collision detection only. Concurrent uniqueness needs atomic storage.
 for(let i=0;i<50;i++) {const code=randomAccessCode();if(!(await db[entity].filter({[field]:code},'-created_date',1)).length)return code;}
 fail(503,'Could not allocate a unique code');
}
async function liveMembership(db, row, companyReads = new Map()) {
 if(!row.expires_at&&!row.code_hash)return true;
 if(!row.code_hash||(row.scope!=='passenger'&&!(Date.parse(row.expires_at)>Date.now())))return false;
 if (!companyReads.has(row.company_id)) companyReads.set(row.company_id, db.Company.get(row.company_id).catch(()=>null));
 const company=await companyReads.get(row.company_id);if(!company)return false;
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(company.access_code||''));
 return row.code_hash===Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
async function getRecord(db,entity,id) {
 try { return await db[entity].get(id); } catch(error) {
  if(error.status===404||error.response?.status===404)return null;
  throw error;
 }
}
async function authorizeCompany(db,user,id) {
 const company=await getRecord(db,"Company",id);if(!company)fail(404,'Company not found');
 if(user.role!=='admin') {
  const memberships=await db.CompanyMembership.filter({user_id:user.id,company_id:id,scope:'manager',active:true},'-updated_date',100);
  const companyReads=new Map();let allowed=false;for(const row of memberships)if(await liveMembership(db,row,companyReads)){allowed=true;break;}
  if(!allowed)fail(403,'Approved manager membership required');
 }
 return company;
}
export default async function(req) {
 try {
  const base44=createClientFromRequest(req),all=base44.asServiceRole.entities;
  const session=await base44.auth.me().catch(()=>null);if(!session)fail(401,'Sign in required');
  const user=await getRecord(all,"User",session.id);if(!user||user.id!==session.id||!['admin','company'].includes(user.role))fail(403,'Administrators or approved company managers only');
  // An admin works inside their own operator (shared/operators.ts). Join and
  // pairing codes stay unique across every operator, so those checks read all.
  const db=forOperator(all,user);
  const body=await req.json();
  if(body.action==='issue_company') {
   if(typeof body.company_id!=='string'||!body.company_id)fail(400,'Company required');
   const company=await authorizeCompany(db,user,body.company_id);
   if(body.rotate===true&&user.role!=='admin')fail(403,'Only admins can replace a company code');
   if(body.rotate!==true&&/^[A-Z0-9]{12}$/.test(company.access_code||''))return Response.json({code:company.access_code,permanent:true});
   const code=await uniqueAccessCode(all,'Company','access_code');
   await db.Company.update(company.id,{access_code:code});
   return Response.json({code,permanent:true});
  }
  // Tablets and driver phones are set up only by a main admin (shared/mainAdmin.ts).
  if(['renew_pass','issue_pairing','revoke_device','reactivate_device'].includes(body.action)&&!isMainAdmin(user))fail(403,MAIN_ADMINS_ONLY);
  if(body.action==='renew_pass') {
   if(typeof body.device_id!=='string'||!body.device_id)fail(400,'Device required');
   const device=await getRecord(db,"KioskDevice",body.device_id);if(!device)fail(404,'Device not found');
   if(device.status!=='active'||device.paired!==true)fail(409,'Pair this tablet first');
   const pass=(await db.DeviceCredential.filter({device_id:device.id},'-issued_at',1))[0];
   if(!pass)fail(409,'This tablet was paired before passes existed. Give it a new pairing code.');
   if(pass.company_id!==device.company_id||(pass.vehicle_id||'')!==(device.vehicle_id||'')||pass.kiosk_type!==device.kiosk_type||
      pass.pairing_code_hash!==await digest(device.pairing_code||''))fail(409,'This tablet changed after it was paired. Give it a new pairing code.');
   const now=Date.now(),ends=Date.parse(pass.expires_at);
   if(!(ends>now))fail(409,'This pass has already ended. Give the tablet a new pairing code.');
   if(ends-now>RENEW_WINDOW_MS)fail(409,'A pass can be renewed in its last 30 days.');
   if(!(now-Date.parse(device.last_seen)<SEEN_WITHIN_MS))fail(409,"This tablet hasn't been online this week. Check it, then give it a new pairing code.");
   const expires_at=new Date(now+PASS_MS).toISOString();
   await db.DeviceCredential.update(pass.id,{expires_at});
   // Who renewed it and until when; never the pass itself.
   await db.AuditLog.create({actor_email:user.email||'',actor_role:'admin',action:'update',entity:'KioskDevice',record_id:device.id,
    page:'/admin/kiosks',summary:'Renewed tablet pass until '+expires_at.slice(0,10)}).catch(()=>{});
   return Response.json({ok:true,expires_at});
  }
  if(!['issue_pairing','revoke_device','reactivate_device'].includes(body.action))fail(400,'Unsupported action');
  if(typeof body.device_id!=='string'||!body.device_id)fail(400,'Device required');
  const device=await getRecord(db,"KioskDevice",body.device_id);if(!device)fail(404,'Device not found');
  await authorizeCompany(db,user,device.company_id);
  if(body.action==='revoke_device') {
   await db.KioskDevice.update(device.id,{status:'revoked',paired:false,pairing_code:'',pairing_expires_at:null});
   return Response.json({ok:true});
  }
  if(body.action==='issue_pairing'&&device.status!=='active')fail(409,'Reactivate this device first');
  if(device.paired&&body.replace_existing!==true)fail(409,'Explicit confirmation is required to replace a paired device');
  // A driver's own phone picks its bus in the app, so it may have none yet.
  if(device.personal!==true&&['driver','bus_boarding','job_signing'].includes(device.kiosk_type)&&!device.vehicle_id)fail(400,'Vehicle assignment required');
  if(device.vehicle_id) {
   const vehicle=await getRecord(db,"Vehicle",device.vehicle_id);if(!vehicle||vehicle.company_id!==device.company_id)fail(403,'Vehicle assignment mismatch');
  }
  const code=await uniqueAccessCode(all,'KioskDevice','pairing_code'),expires_at=new Date(Date.now()+(device.personal===true?OWN_PHONE_TTL_MS:PAIR_TTL_MS)).toISOString();
  await db.KioskDevice.update(device.id,{status:'active',paired:false,pairing_code:code,pairing_expires_at:expires_at});
  return Response.json({code,expires_at});
 }catch(error){return Response.json({error:error.status?error.message:'Could not manage access code'},{status:error.status||500});}
}
