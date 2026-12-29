import {createRequire} from 'node:module';
import fs from 'node:fs';
import ts from 'typescript';
import {webcrypto,createHash} from 'node:crypto';
export const digest=value=>createHash('sha256').update(value).digest('hex');
// Functions import helpers from base44/shared/ (the platform bundles them).
// Inline those here, once each, before the remaining import lines are dropped.
export function inlineShared(source,seen=new Set()) {
 return source.replace(/^import\s*\{[^}]*\}\s*from\s*'(?:\.\.\/\.\.\/shared\/|\.\/)([\w.-]+\.ts)';\s*$/gm,(_,file)=>{
  if(seen.has(file))return '';
  seen.add(file);
  const shared=fs.readFileSync(new URL('../base44/shared/'+file,import.meta.url),'utf8').replace(/^export\s+(?=(?:async\s+)?function|const|let|class)/gm,'');
  return inlineShared(shared,seen);
 });
}
// Synthetic settings for the fixture below; never real credentials.
export const TEST_ATOMIC_SECRETS={get:name=>({TT_ATOMIC_STORE_URL:'https://example.supabase.co',TT_ATOMIC_SERVICE_ROLE_KEY:'sb_secret_synthetic-test-key-never-real'})[name]??null};
// HTTP fixture models the database boundary for handler tests only.
// Real database atomicity is checked separately by postgres-budget-check.mjs
// and the hosted checkAtomicStore diagnostic.
export function budgetFetchFixture(client) {
 client.atomicRows ||= new Map();
 return async (url,init) => {
  if (url === 'https://example.supabase.co/rest/v1/rpc/tt_operation_claim' ||
      url === 'https://example.supabase.co/rest/v1/rpc/tt_operation_complete') {
   client.operationRows ||= new Map(); client.operationCalls ||= [];
   const b=JSON.parse(init.body); client.operationCalls.push({url,body:b});
   const row=client.operationRows.get(b.p_scope_hash);
   if(url.endsWith('tt_operation_complete')) {
    if(!row || row.hash!==b.p_payload_hash || row.owner!==b.p_owner_id) return Response.json(false);
    if(row.record) return Response.json(row.record===b.p_record_id);
    row.record=b.p_record_id; return Response.json(true);
   }
   if(!row) { client.operationRows.set(b.p_scope_hash,{hash:b.p_payload_hash,owner:b.p_owner_id}); return Response.json({state:'acquired'}); }
   if(row.hash!==b.p_payload_hash) return Response.json({state:'conflict'});
   return Response.json(row.record ? {state:'done',record_id:row.record} : {state:'pending'});
  }
  if (url !== 'https://example.supabase.co/rest/v1/rpc/tt_reserve_attempt') throw Error('Unexpected test network destination');
  const body=JSON.parse(init.body),now=Date.now();
  const {p_scope_hash:scope,p_request_id:id,p_limit:limit,p_window_ms:windowMs}=body;
  client.atomicCalls ||= [];client.atomicCalls.push(body);
  if(!client.atomicRows.has(scope))client.atomicRows.set(scope,{limit,windowMs,rows:new Map()});
  const policy=client.atomicRows.get(scope);
  if(policy.limit!==limit||policy.windowMs!==windowMs)return Response.json({code:'22023'},{status:400});
  if(policy.rows.has(id))return Response.json(policy.rows.get(id).allowed);
  const count=[...policy.rows.values()].filter(r=>r.allowed&&r.at>now-windowMs).length;
  const allowed=count<limit;policy.rows.set(id,{allowed,at:now});return Response.json(allowed);
 };
}
export function load(name,client,exportsList=[],cryptoApi=webcrypto) {
 const file=new URL('../base44/functions/'+name+'/entry.ts',import.meta.url);
 const source=inlineShared(fs.readFileSync(file,'utf8'))
 .replace(/npm:@noble\/hashes@1\.8\.0\//g, '@noble/hashes/').replace(/^import .*;\s*$/gm,'')+(exportsList.length?'\nexport { '+exportsList.join(',')+' };':'');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};
 // Exercise the staged rollout explicitly; this is not evidence of hosted activation.
 const testSecrets=client.testSecrets??{TT_DURABLE_WRITES_ENABLED:'true',TT_ATOMIC_STORE_URL:'https://example.supabase.co',TT_ATOMIC_SERVICE_ROLE_KEY:'sb_secret_synthetic-test-key-never-real'};
 const cryptoWithUUID=cryptoApi.randomUUID?cryptoApi:{...cryptoApi,randomUUID:()=>webcrypto.randomUUID()};
 new Function('exports','createClientFromRequest','crypto','secrets','require','fetch',js)(exports,()=>client,cryptoWithUUID,{get:name=>testSecrets[name]??null},createRequire(import.meta.url),client.atomicFetch??budgetFetchFixture(client));
 return exports;
}
export const request=body=>new Request('https://isolated.test',{method:'POST',body:JSON.stringify(body)});
export const tablet={id:'tablet',created_date:'2026-10-02T00:00:00Z',status:'active',paired:true,kiosk_type:'bus_boarding',company_id:'a',company_name:'A',vehicle_id:'bus-a',pairing_code:'PAIR12345678'};
function matches(row,query) {
 return Object.entries(query).every(([key,value])=>{
  if(key==='$or')return value.some(q=>matches(row,q));
  if(key==='$and')return value.every(q=>matches(row,q));
  if(value && typeof value==='object' && value.$regex!==undefined)return new RegExp(value.$regex,String(value.$options||'').includes('i')?'i':'').test(String(row[key]??''));
  if(value && typeof value==='object') {
   if(value.$in)return value.$in.includes(row[key]);
   if(value.$ne!==undefined)return row[key]!==value.$ne;
   const cmp=[['$gte',(a,b)=>a>=b],['$gt',(a,b)=>a>b],['$lte',(a,b)=>a<=b],['$lt',(a,b)=>a<b]].filter(([op])=>op in value);
   return cmp.length>0 && cmp.every(([op,f])=>row[key]!=null && f(row[key],value[op]));
  }
  return row[key]===value;
 });
}
// mock('main-admin') is an admin with the main admin switch on (shared/mainAdmin.ts).
export function mock(role='staff') {
 const mainAdmin=role==='main-admin';
 if(mainAdmin) role='admin';
 const tables={
  User:[{id:'caller',role:role||'staff',email:'caller@test.invalid',auth_user_id:'mock-auth-caller',full_name:'Caller',company_id:'b',...(mainAdmin?{platform_owner:true}:{})}],
  CompanyMembership:[{id:'membership',user_id:'caller',company_id:'a',scope:role==='company'?'manager':'passenger',active:true}],
  Company:[{id:'a',name:'A',access_code:'JOIN12345678'},{id:'b',name:'B',access_code:'JOIN87654321'}],
  Vehicle:[{id:'bus-a',company_id:'a',name:'Bus A',driver_pin:'1234'},{id:'bus-b',company_id:'b',name:'Bus B'}],
  KioskDevice:[structuredClone(tablet)],
  Contact:[{id:'rider',type:'staff',company_id:'a',name:'Caller',email:'caller@test.invalid',vehicle_id:'bus-a',nfc_card_tag:'CARD',access_code:'12345'}],
  Advertisement:[{id:'ad',title:'Public',active:true}],
 };
 const reads=[],writes=[],emails=[];
 let sequence=0;
 const entities=new Proxy({}, {get:(_,name)=>({
  filter:async(query={},sort,limit=1000,offset=0)=>{
   reads.push({name,method:'filter',query});
   let rows=(tables[name]||[]).filter(r=>matches(r,query));
   if(sort) { const desc=sort.startsWith('-'),field=sort.replace(/^-/, '');rows=[...rows].sort((a,b)=>String(a[field]||'').localeCompare(String(b[field]||''))*(desc?-1:1)); }
   return structuredClone(rows.slice(offset,offset+limit));
  },
  list:async()=>{reads.push({name,method:'list'});return structuredClone(tables[name]||[]);},
  get:async id=>{reads.push({name,method:'get'});return structuredClone((tables[name]||[]).find(r=>r.id===id));},
  create:async data=>{const row={id:'new-'+(++sequence),created_date:new Date().toISOString(),...structuredClone(data)};(tables[name]||=[]).push(row);writes.push({name,method:'create'});return structuredClone(row);},
  update:async(id,data)=>{const row=(tables[name]||[]).find(r=>r.id===id);if(!row)throw new Error('missing');Object.assign(row,structuredClone(data));writes.push({name,method:'update'});return structuredClone(row);},
  delete:async id=>{tables[name]=(tables[name]||[]).filter(r=>r.id!==id);writes.push({name,method:'delete'});},
  bulkCreate:async data=>{const rows=data.map(d=>({id:'new-'+(++sequence),created_date:new Date().toISOString(),...structuredClone(d)}));(tables[name]||=[]).push(...rows);writes.push({name,method:'bulkCreate'});return structuredClone(rows);},
 })});
 // deleteSignIn stands in for removing the Supabase sign-in (deleteAccount).
 const signInsDeleted=[];
 // operatorLifecycle stands in for tt_close_operator, tt_reopen_operator and
 // tt_delete_operator (the operators function), with the same refusals.
 const refuse=(status,message)=>{throw Object.assign(new Error(message),{status});};
 const operatorLifecycle=async(operatorId,action,by='')=>{
  const op=(tables.TransportOperator||[]).find(o=>o.id===operatorId);
  if(!op)refuse(404,'Operator not found');
  if(op.is_default===true)refuse(409,action==='delete'?"McSween Transport can't be deleted":"McSween Transport can't be closed");
  const devices=[['KioskDevice','kiosk_device'],['OfficeDisplay','office_display']];
  if(action==='close'){
   if(op.status==='closed')refuse(409,'That operator is already closed');
   const accounts=(tables.User||[]).filter(u=>u.operator_id===operatorId&&u.disabled!==true&&u.platform_owner!==true);
   accounts.forEach(u=>{u.disabled=true;});
   (tables.User||[]).forEach(u=>{if(u.viewing_operator_id===operatorId)u.viewing_operator_id=null;});
   const off=[];
   for(const [name,key] of devices)for(const d of tables[name]||[])if(d.operator_id===operatorId&&d.status==='active'){d.status='revoked';off.push(key+':'+d.id);}
   Object.assign(op,{status:'closed',closed_at:new Date().toISOString(),closed_by_name:by,closed_account_ids:accounts.map(u=>u.id),closed_device_ids:off});
   writes.push({name:'TransportOperator',method:'close'});
   return {operator:op.name,accounts:accounts.length,devices:off.length};
  }
  if(action==='reopen'){
   if(op.status!=='closed')refuse(409,"That operator isn't closed");
   const ids=new Set(op.closed_account_ids||[]),dev=new Set(op.closed_device_ids||[]);
   let accounts=0,back=0;
   for(const u of tables.User||[])if(u.operator_id===operatorId&&ids.has(u.id)){u.disabled=false;accounts++;}
   for(const [name,key] of devices)for(const d of tables[name]||[])if(d.operator_id===operatorId&&d.status==='revoked'&&dev.has(key+':'+d.id)){d.status='active';back++;}
   Object.assign(op,{status:'active',closed_at:null,closed_by_name:null,closed_account_ids:null,closed_device_ids:null});
   writes.push({name:'TransportOperator',method:'reopen'});
   return {operator:op.name,accounts,devices:back};
  }
  if(action==='delete'){
   if(op.status!=='closed')refuse(409,'Close the operator first');
   if((tables.User||[]).some(u=>u.operator_id===operatorId&&u.platform_owner===true))refuse(409,'A main admin belongs to this operator');
   const sign_ins=[...new Set([...(tables.User||[]),...(tables.Driver||[])].filter(r=>r.operator_id===operatorId&&r.auth_user_id).map(r=>String(r.auth_user_id)))];
   (tables.User||[]).forEach(u=>{if(u.viewing_operator_id===operatorId)u.viewing_operator_id=null;});
   const deleted={};let total=0;
   for(const name of Object.keys(tables)){if(name==='TransportOperator')continue;const before=tables[name].length;tables[name]=tables[name].filter(r=>r?.operator_id!==operatorId);const n=before-tables[name].length;if(n){deleted[name]=n;total+=n;}}
   tables.TransportOperator=tables.TransportOperator.filter(o=>o.id!==operatorId);
   writes.push({name:'TransportOperator',method:'deleteOperator'});
   return {operator:op.name,deleted,total,sign_ins};
  }
  refuse(400,'Unknown operator change');
 };
 // countAd and adCounts stand in for tt_ad_count and tt_ad_counts (docs/ads.md).
 const adCountRows=[];
 const countAd=async(adId,place,views,taps)=>{
  if(!['passenger','tablet','office_tv'].includes(place)||!(views>=0&&views<=1000)||!(taps>=0&&taps<=1000)||views+taps===0)refuse(400,'Invalid ad count');
  if(!(tables.Advertisement||[]).some(a=>a.id===adId))return false;
  const row=adCountRows.find(r=>r.ad_id===adId&&r.place===place);
  if(row){row.views+=views;row.taps+=taps;}else adCountRows.push({ad_id:adId,place,views,taps});
  return true;
 };
 const adCounts=async ids=>adCountRows.filter(r=>ids.includes(r.ad_id)).map(r=>({...r,views_7d:r.views,taps_7d:r.taps}));
 return {tables,reads,writes,emails,signInsDeleted,auth:{me:async()=>role?structuredClone(tables.User[0]):null},asServiceRole:{entities,integrations:{Core:{SendEmail:async data=>{emails.push(data);return {};}}},deleteSignIn:async id=>{signInsDeleted.push(id);return true;},operatorLifecycle,countAd,adCounts},adCountRows};
}

export function interleaveReads(client,entity,participants) {
 const original=client.asServiceRole.entities;
 let pending=[];
 client.asServiceRole.entities=new Proxy(original,{get:(target,name)=>{
  const table=target[name];
  if(name!==entity)return table;
  return {...table,filter:async(...args)=>{
   const snapshot=await table.filter(...args);
   return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Interleaving fixture did not receive all participants')),1500);
    pending.push({resolve,snapshot,timer});
    if(pending.length===participants) {
     const group=pending;pending=[];
     for(const item of group){clearTimeout(item.timer);item.resolve(item.snapshot);}
    }
   });
  }};
 }});
}
