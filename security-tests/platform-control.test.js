import {describe,it,expect} from "vitest";
import {mock,load} from "./helpers.js";
const TOKEN="c".repeat(48);
function fixture(secret=TOKEN) {
 const c=mock("main-admin");
 c.testSecrets={TT_DURABLE_WRITES_ENABLED:"true",TT_ATOMIC_STORE_URL:"https://example.supabase.co",TT_ATOMIC_SERVICE_ROLE_KEY:"sb_secret_synthetic-test-key-never-real",...(secret?{TT_PLATFORM_CONTROL_TOKEN:secret}:{})};
 const me=(c.tables.User||[]).find(u=>u.platform_owner===true)||null;
 c.tables.User=[...(c.tables.User||[]),{id:"drv1",email:"driver@example.com",role:"driver",display_name:"Dee"}];
 c.tables.KioskDevice=[{id:"tablet-1",label:"Bus 1",paired:true,status:"active",kiosk_type:"driver",helper_health:{reported_at:new Date().toISOString(),native_app_version:"2.4.2",native_app_code:17}}];
 c.tables.AuditLog=c.tables.AuditLog||[];
 const handler=load("platformControl",c).default;
 const call=async(body,auth="Bearer "+TOKEN)=>{const r=await handler(new Request("https://isolated.test",{method:"POST",headers:auth?{Authorization:auth,"Content-Type":"application/json"}:{"Content-Type":"application/json"},body:JSON.stringify(body)}));return {status:r.status,body:await r.json()}};
 return {c,call,me};
}
describe("platform control (IT dashboard actions)",()=>{
 it("refuses a missing, wrong or unset token and does nothing",async()=>{
  const f=fixture();const who={actor_email:f.me?.email||"x@y.co"};
  for(const auth of [null,"Bearer "+"z".repeat(48)]) expect((await f.call({operation:"list_users",...who},auth)).status).toBe(401);
  expect((await fixture(null).call({operation:"list_users",...who})).status).toBe(401);
  expect((await f.call({operation:"set_user_disabled",user_id:"drv1",disabled:true,...who},"Bearer nope")).status).toBe(401);
  expect(f.c.tables.User.find(u=>u.id==="drv1").disabled).toBeUndefined();
 });
 it("needs a real, active main admin as the acting person",async()=>{
  const f=fixture();
  expect((await f.call({operation:"list_users",actor_email:"driver@example.com"})).status).toBe(403);
  expect((await f.call({operation:"list_users",actor_email:"nobody@example.com"})).status).toBe(403);
  expect((await f.call({operation:"list_users"})).status).toBe(403);
 });
 it("only knows its named operations",async()=>{
  const f=fixture();const who={actor_email:f.me.email};
  expect((await f.call({operation:"run_sql",...who})).status).toBe(400);
  expect((await f.call({operation:"tablet_action",device_id:"tablet-1",action:"shell",...who})).status).toBe(400);
  expect((await f.call({operation:"tablet_action",device_id:"tablet-1",action:"kiosk_disable",...who})).status).toBe(400);
 });
 it("lists users and tablets",async()=>{
  const f=fixture();const who={actor_email:f.me.email};
  const u=await f.call({operation:"list_users",query:"dee",...who});expect(u.status).toBe(200);expect(u.body.users.map(x=>x.id)).toEqual(["drv1"]);
  const t=await f.call({operation:"list_tablets",...who});expect(t.body.tablets[0]).toMatchObject({id:"tablet-1",name:"Bus 1",build:17});
 });
 it("switches an account off and on, records it, and protects main admins and the actor",async()=>{
  const f=fixture();const who={actor_email:f.me.email};
  expect((await f.call({operation:"set_user_disabled",user_id:"drv1",disabled:true,...who})).status).toBe(200);
  expect(f.c.tables.User.find(u=>u.id==="drv1").disabled).toBe(true);
  expect(f.c.tables.AuditLog.at(-1).summary).toMatch(/Switched off account driver@example.com.*IT dashboard/);
  expect((await f.call({operation:"set_user_disabled",user_id:"drv1",disabled:false,...who})).status).toBe(200);
  expect((await f.call({operation:"set_user_disabled",user_id:f.me.id,disabled:true,...who})).status).toBe(409);
  expect((await f.call({operation:"set_user_disabled",user_id:"nope",disabled:true,...who})).status).toBe(404);
  expect((await f.call({operation:"set_user_disabled",user_id:"drv1",disabled:"yes",...who})).status).toBe(400);
 });
 it("sends tablet commands through the same safety checks as Admin",async()=>{
  const f=fixture();const who={actor_email:f.me.email};
  const refused=await f.call({operation:"tablet_action",device_id:"tablet-1",action:"reboot",...who});
  expect(refused.status).toBe(409);expect(refused.body.error).toMatch(/pairing/i);
  f.c.tables.DeviceCredential=[{id:"cred",device_id:"tablet-1",issued_at:new Date().toISOString(),expires_at:"2099-01-01T00:00:00Z"}];
  const ok=await f.call({operation:"tablet_action",device_id:"tablet-1",action:"reboot",...who});
  expect(ok.status).toBe(200);
  expect(f.c.tables.KioskDevice[0].control_command).toMatchObject({action:"reboot",requested_by:f.me.id});
  expect(f.c.tables.AuditLog.at(-1).summary).toMatch(/Requested tablet control: reboot.*IT dashboard/);
  expect((await f.call({operation:"tablet_action",device_id:"tablet-1",action:"reboot",...who})).status).toBe(409); // already waiting
 });
 it("lists grouped errors without people's emails, and marks them fixed with a record",async()=>{
  const f=fixture();const who={actor_email:f.me.email};
  f.c.tables.ClientError=[{id:"e1",message:"boom",area:"Driver",created_date:new Date().toISOString(),user_email:"leak@example.com",stack:"at x"},{id:"e2",message:"boom",created_date:new Date().toISOString()}];
  const l=await f.call({operation:"list_errors",...who});
  expect(l.body.groups[0]).toMatchObject({message:"boom",count:2,ids:["e1","e2"]});expect(JSON.stringify(l.body)).not.toContain("leak@example.com");
  expect((await f.call({operation:"set_errors_status",ids:["e1","e2"],status:"resolved",...who})).body.updated).toBe(2);
  expect(f.c.tables.ClientError.every(e=>e.status==="resolved"&&e.resolved_by)).toBe(true);
  expect(f.c.tables.AuditLog.at(-1).summary).toMatch(/Marked 2 error reports fixed.*IT dashboard/);
  expect((await f.call({operation:"set_errors_status",ids:[],status:"resolved",...who})).status).toBe(400);
  expect((await f.call({operation:"set_errors_status",ids:["e1"],status:"deleted",...who})).status).toBe(400);
  expect((await f.call({operation:"list_errors",...who})).body.groups).toEqual([]);
 });
 it("shows the change history and this month's data use",async()=>{
  const f=fixture();const who={actor_email:f.me.email};
  f.c.tables.AuditLog=[{id:"a1",created_date:new Date().toISOString(),actor_email:"x@y.co",summary:"Did a thing",entity:"Fault"}];
  expect((await f.call({operation:"list_audit",...who})).body.entries[0]).toMatchObject({what:"Did a thing"});
  const day=new Date().toISOString().slice(0,10);
  f.c.tables.VehicleDataUsage=[{vehicle_id:"bus-a",day,camera_bytes:4e9}];
  const d=(await f.call({operation:"fleet_data",...who})).body;
  expect(d.allowance_gb).toBe(20);expect(d.vehicles[0]).toMatchObject({vehicle_id:"bus-a",pct:20});
 });
 it("sends alert emails only to the owner, other main admins and IT support",async()=>{
  const f=fixture();const who={actor_email:f.me.email};const sent=f.c.emails.map?f.c.emails:[];const toList=()=>f.c.emails.map(m=>m.to);
  const r=await f.call({operation:"send_alert",subject:"Tablets quiet",text:"3 tablets stopped reporting",to:[f.me.email,"stranger@evil.example"],...who});
  expect(r.status).toBe(200);expect(toList()).toEqual([f.me.email.toLowerCase()]);
  expect((await f.call({operation:"send_alert",subject:"",text:"x",...who})).status).toBe(400);
  const none=await f.call({operation:"send_alert",subject:"x",text:"y",to:["stranger@evil.example"],...who});expect(none.status).toBe(502);expect(toList()).toHaveLength(1);
 });
});

