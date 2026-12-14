import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { strictControlDevice } from '../../shared/tabletControl.ts';
import { isMainAdmin } from '../../shared/mainAdmin.ts';
import { usageTotals, billingPeriodStart, DEFAULT_POLICY } from '../../shared/dataPolicy.ts';
import { vehicleDataState, plansFor, recordTabletReport, cleanPlanInput, dayOf } from '../../shared/vehicleData.ts';
// Mobile data tracking for camera streaming. Tablets report what they sent; administrators see the
// totals and set allowances. The two tables behind it are server-only: nothing here is reachable from
// a record query. Administrators only see their own operator's buses, plans and usage.
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
export default async function(req) {
 try {
  if(req.method!=='POST')return reply({error:'POST required'},405);
  const raw=await req.text();if(raw.length>20000)return reply({error:'Request too large'},413);
  let b;try{b=JSON.parse(raw)}catch{return reply({error:'Invalid request'},400)}
  if(!b || !['report','summary','set_plan','clear_plan','set_carrier'].includes(b.operation))return reply({error:'Invalid operation'},400);
  const client=createClientFromRequest(req),db=client.asServiceRole.entities;
  if(b.operation==='report') {
   // From a driver tablet, proven by its device token, never by anything in the body about who it is.
   const d=typeof b.device_id==='string'?await db.KioskDevice.get(b.device_id).catch(()=>null):null;
   if(!d || !d.vehicle_id || !await strictControlDevice(db,d,b.device_token))return reply({error:'Device authentication required'},401);
   await recordTabletReport(db,d,b);
   const vehicle=await db.Vehicle.get(d.vehicle_id).catch(()=>null);
   const s=await vehicleDataState(db,vehicle||{id:d.vehicle_id},await plansFor(db,vehicle?.operator_id));
   return reply({ok:true,restriction:s.restriction,message:s.text,used_pct:Math.round(s.pct*10)/10});
  }
  const admin=await client.auth.me().catch(()=>null);
  if(!admin?.id)return reply({error:'Sign in required'},401);
  if(admin.role!=='admin')return reply({error:'Administrators only'},403);
  const op=typeof admin.operator_id==='string'&&admin.operator_id?admin.operator_id:'';
  const scoped=rows=>op?rows.filter(r=>!r.operator_id||r.operator_id===op):rows;
  const audit=summary=>db.AuditLog.create({actor_role:'admin',actor_email:admin.email||'',action:'update',entity:'VehicleDataPlan',record_id:'',page:'/admin/data',summary}).catch(()=>{});
  const now=Date.now();
  if(b.operation==='summary') {
   const vehicles=scoped(await db.Vehicle.list('name',2000)),plans=await plansFor(db,op);
   const earliest=new Date(now-62*86_400_000).toISOString().slice(0,10);
   const usage=scoped(await db.VehicleDataUsage.filter(op?{day:{$gte:earliest},operator_id:op}:{day:{$gte:earliest}},'day',20000).catch(()=>[]));
   const byVehicle=new Map();for(const r of usage){(byVehicle.get(r.vehicle_id)||byVehicle.set(r.vehicle_id,[]).get(r.vehicle_id)).push(r);}
   const out=[];
   for(const v of vehicles) {
    // Same calculation tabletSupport and the tablet's report use, from the rows already loaded.
    const s=await vehicleDataState(db,v,plans,now,byVehicle.get(v.id)||[]);
    const mine=(byVehicle.get(v.id)||[]).filter(r=>r.day>=s.start);
    const t=usageTotals(mine);
    const today=mine.find(r=>r.day===dayOf(now));
    out.push({vehicle_id:v.id,name:v.name,plate_number:v.plate_number||'',company_id:v.company_id||'',company_name:v.company_name||'',
     plan_scope:s.plan.scope,allowance_gb:s.plan.policy.allowanceGb,policy:s.plan.policy,billing_day:s.plan.billingDay,period_start:s.start,
     used:t,today:today?usageTotals([today]):null,used_pct:Math.round((t.total/(s.plan.policy.allowanceGb*1e9))*1000)/10,
     restriction:s.restriction,message:s.text,projected:s.projected});
   }
   return reply({vehicles:out,plans:plans.map(p=>({id:p.id,scope:p.scope,company_id:p.company_id||'',vehicle_id:p.vehicle_id||'',allowance_gb:p.allowance_gb,reduce_pct:p.reduce_pct,restrict_pct:p.restrict_pct,suspend_pct:p.suspend_pct,block_pct:p.block_pct,billing_day:p.billing_day,camera_profile:p.camera_profile||''})),
    defaults:DEFAULT_POLICY,note:'Used = counted by the app on the tablet, or estimated by the server from how long cameras ran. It is not the carrier’s figure, which is shown separately when entered.'});
  }
  if(b.operation==='set_plan') {
   const row=cleanPlanInput(b);
   if(row.scope==='fleet' && !isMainAdmin(admin))return reply({error:'Only a main administrator can change the fleet-wide plan'},403);
   if(row.scope==='vehicle'){const v=await db.Vehicle.get(row.vehicle_id).catch(()=>null);if(!v||(op&&v.operator_id&&v.operator_id!==op))return reply({error:'Bus not found'},404);}
   if(row.scope==='company'){const c=await db.Company.get(row.company_id).catch(()=>null);if(!c||(op&&c.operator_id&&c.operator_id!==op))return reply({error:'Company not found'},404);}
   const existing=(await plansFor(db,op)).find(p=>p.scope===row.scope&&(p.company_id||'')===row.company_id&&(p.vehicle_id||'')===row.vehicle_id);
   const saved=existing?await db.VehicleDataPlan.update(existing.id,{...row,updated_by:admin.email||''}):await db.VehicleDataPlan.create({...row,updated_by:admin.email||'',...(op?{operator_id:op}:{})});
   await audit('Data plan '+(existing?'changed':'set')+' · '+row.scope+' · '+row.allowance_gb+' GB');
   return reply({ok:true,id:saved?.id||existing?.id});
  }
  if(b.operation==='clear_plan') {
   const p=typeof b.id==='string'?await db.VehicleDataPlan.get(b.id).catch(()=>null):null;
   if(!p||(op&&p.operator_id&&p.operator_id!==op))return reply({error:'Plan not found'},404);
   if(p.scope==='fleet'&&!isMainAdmin(admin))return reply({error:'Only a main administrator can change the fleet-wide plan'},403);
   await db.VehicleDataPlan.delete(p.id);await audit('Data plan removed · '+p.scope);
   return reply({ok:true});
  }
  if(b.operation==='set_carrier') {
   // The carrier's own figure for a bus's current cycle, typed in from their bill or portal. Kept apart from measured use.
   const v=typeof b.vehicle_id==='string'?await db.Vehicle.get(b.vehicle_id).catch(()=>null):null;
   if(!v||(op&&v.operator_id&&v.operator_id!==op))return reply({error:'Bus not found'},404);
   const bytes=typeof b.bytes==='number'&&Number.isFinite(b.bytes)&&b.bytes>=0&&b.bytes<=1e13?Math.round(b.bytes):null;
   if(bytes===null)return reply({error:'Enter the carrier’s figure in GB'},400);
   const plan=(await plansFor(db,op)),start=billingPeriodStart(now,(plan.find(p=>p.scope==='vehicle'&&p.vehicle_id===v.id)||plan.find(p=>p.scope==='company'&&p.company_id===v.company_id)||plan.find(p=>p.scope==='fleet'))?.billing_day||1);
   const row=(await db.VehicleDataUsage.filter({vehicle_id:v.id,day:start},'-created_date',1))[0];
   if(row)await db.VehicleDataUsage.update(row.id,{carrier_reported_bytes:bytes});else await db.VehicleDataUsage.create({vehicle_id:v.id,company_id:v.company_id||'',day:start,carrier_reported_bytes:bytes});
   await audit('Carrier data figure entered · '+(v.name||v.id));
   return reply({ok:true});
  }
 } catch(e) {return reply({error:e.status&&e.status<500?e.message:'Data tracking unavailable'},e.status||503);}
}
