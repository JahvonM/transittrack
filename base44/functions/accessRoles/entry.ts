import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { ROLE_SECTIONS, roleSections, assignedAccessRole, safeRoleRecord } from '../../shared/accessRoles.ts';
import { ACCESS_ROLES, accessGivenEmail, sendAccountEmail } from '../../shared/accountEmails.ts';
import { hasMainAdminSwitch, isMainAdmin, mainAdminsOnly, otherMainAdmins } from '../../shared/mainAdmin.ts';
import { forOperator, forOperatorId } from '../../shared/operators.ts';

// The standard roles an admin can give in Users & roles.
const STANDARD_ROLES=['admin','company','driver','staff','mechanic'];

export default async function(req) {
 try {
  const base44=createClientFromRequest(req), all=base44.asServiceRole.entities;
  const session=await base44.auth.me();
  if(!session)return Response.json({error:'Sign in required'},{status:401});
  const user=await all.User.get(session.id);
  if(!user || user.id!==session.id)return Response.json({error:'Sign in required'},{status:401});
  const body=await req.json().catch(()=>({})), action=body.action;
  // An admin works inside their operator (shared/operators.ts); so does office
  // staff with a custom role, inside their account's operator.
  const db=forOperator(all,user);
  if(action==='workspace') {
   const staff=forOperatorId(all,typeof user.operator_id==='string'?user.operator_id:'');
   const role=await assignedAccessRole(staff,user);
   if(!role || !role.sections.includes(body.section))return Response.json({error:'This screen is not included in your role'},{status:403});
   const spec=ROLE_SECTIONS[body.section];
   if(!spec)return Response.json({error:'Screen unavailable'},{status:403});
   const skip=Number(body.skip || 0);
   if(!Number.isInteger(skip) || skip<0 || skip>100000)return Response.json({error:'Invalid page'},{status:400});
   const rows=await staff[spec.entity].filter({},'-created_date',100,skip);
   return Response.json({role,section:body.section,fields:spec.fields,rows:rows.map(row=>safeRoleRecord(row,spec)),more:rows.length===100});
  }
  if(user.role!=='admin')return Response.json({error:'Administrators only'},{status:403});
  if(action==='list') {
   const roles=await db.AccessRole.list('-created_date',1000);
   const assignments=await db.RoleAssignment.list('-updated_date',5000);
   return Response.json({roles,assignments,catalog:ROLE_SECTIONS});
  }
  if(action==='save') {
   const name=typeof body.name==='string'?body.name.trim().slice(0,80):'';
   if(!name)return Response.json({error:'Role name is required'},{status:400});
   const sections=roleSections(body.sections);
   const data={name,sections,active:body.active!==false};
   if(body.role_id) {
    const existing=await db.AccessRole.get(body.role_id);
    if(!existing)return Response.json({error:'Role not found'},{status:404});
   }
   const role=body.role_id?await db.AccessRole.update(body.role_id,data):await db.AccessRole.create(data);
   return Response.json({role});
  }
  // Users & roles: change someone's standard role (and, for a company
  // manager, their company). The person is told by email when this gives
  // them office access (Admin → Notifications → Office access given).
  if(action==='set_user_role') {
   if(typeof body.user_id!=='string' || !body.user_id)return Response.json({error:'Select a user'},{status:400});
   if(!STANDARD_ROLES.includes(body.role))return Response.json({error:'Choose a role'},{status:400});
   const target=await db.User.get(body.user_id);
   if(!target)return Response.json({error:'User not found'},{status:404});
   // A main admin's account is changed only by a main admin, and stays an
   // admin while the switch is on (switch it off first).
   if(hasMainAdminSwitch(target)) {
    if(!isMainAdmin(user))return Response.json({error:'Only a main admin can change a main admin'},{status:403});
    if(body.role!=='admin')return Response.json({error:'Switch off main admin first, then change the role'},{status:409});
   }
   const patch={role:body.role};
   let company=null;
   if(body.role==='company' && typeof body.company_id==='string' && body.company_id) {
    company=await db.Company.get(body.company_id).catch(()=>null);
    if(!company)return Response.json({error:'Company not found'},{status:404});
    patch.company_id=company.id;
   }
   await db.User.update(target.id,patch);
   let emailed=false;
   if(target.role!==body.role && ACCESS_ROLES.includes(body.role)) {
    if(!company && body.role==='company' && target.company_id)company=await db.Company.get(target.company_id).catch(()=>null);
    const sent=await sendAccountEmail(base44,'access_given',target.email,accessGivenEmail({name:target.display_name||target.full_name,role:body.role,company:company?.name||''}));
    emailed=sent.sent>0;
   }
   return Response.json({ok:true,emailed});
  }
  // Main admin switch: only a main admin can give it or take it away, only
  // to an admin, and never from the last main admin.
  if(action==='set_main_admin') {
   const denied=mainAdminsOnly(user);
   if(denied)return denied;
   if(typeof body.user_id!=='string' || !body.user_id)return Response.json({error:'Select a user'},{status:400});
   if(typeof body.on!=='boolean')return Response.json({error:'Choose on or off'},{status:400});
   const target=await db.User.get(body.user_id);
   if(!target)return Response.json({error:'User not found'},{status:404});
   if(body.on && (target.role!=='admin' || target.disabled===true))return Response.json({error:'Make them an admin first'},{status:409});
   if(!body.on && isMainAdmin(target) && !(await otherMainAdmins(all,target.id)).length)return Response.json({error:'Keep at least one main admin'},{status:409});
   if((target.platform_owner===true)!==body.on) {
    await db.User.update(target.id,{platform_owner:body.on});
    await db.AuditLog.create({actor_email:user.email||'',actor_name:user.display_name||user.full_name||'',actor_role:'admin',action:'update',entity:'User',record_id:target.id,page:'/admin/users',summary:`${body.on?'Made':'Removed'} main admin: ${target.display_name||target.full_name||'an admin'}`}).catch(()=>{});
   }
   return Response.json({ok:true,platform_owner:body.on});
  }
  if(action==='assign') {
   if(typeof body.user_id!=='string')return Response.json({error:'Select a user'},{status:400});
   const target=await db.User.get(body.user_id);
   if(!target)return Response.json({error:'User not found'},{status:404});
   if(target.role==='admin')return Response.json({error:'Full administrators keep full access. Choose a non-admin account.'},{status:403});
   if(hasMainAdminSwitch(target))return Response.json({error:'Switch off main admin first, then change the role'},{status:409});
   const roleId=typeof body.role_id==='string'?body.role_id:'';
   let role=null;
   if(roleId) {
    role=await db.AccessRole.get(roleId);
    if(!role || role.active===false)return Response.json({error:'Choose an active role'},{status:400});
   }
   const [old]=await db.RoleAssignment.filter({user_id:target.id},'-updated_date',1);
   const data={user_id:target.id,role_id:roleId,assigned_by:user.id};
   if(old)await db.RoleAssignment.update(old.id,data);else await db.RoleAssignment.create(data);
   // A custom view role replaces elevated company/mechanic/driver access.
   // Clearing it leaves a regular staff account; admin can set a standard role.
   await db.User.update(target.id,{access_role_id:roleId,...(roleId?{role:'staff'}:{})});
   // A new custom role is office access too: tell them.
   if(role && target.access_role_id!==roleId)await sendAccountEmail(base44,'access_given',target.email,accessGivenEmail({name:target.display_name||target.full_name,customRole:role.name}));
   return Response.json({ok:true});
  }
  return Response.json({error:'Unknown action'},{status:400});
 } catch(error) {
  const status=Number(error?.status ?? error?.response?.status)||500;
  return Response.json({error:status<500?error.message:'Role request failed'},{status:status>=400&&status<=599?status:500});
 }
}
