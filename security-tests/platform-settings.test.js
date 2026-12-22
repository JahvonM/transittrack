import {describe,it,expect} from "vitest";
import {mock,load,request} from "./helpers.js";
function fixture(role="main-admin") {
 const c=mock(role);
 c.tables.PlatformBill=[];c.tables.PlatformAlertSetting=[];c.tables.AuditLog=c.tables.AuditLog||[];
 const handler=load("platformSettings",c).default;
 const call=async(body)=>{const r=await handler(request(body));return {status:r.status,body:await r.json()}};
 return {c,call};
}
const bill={operation:"save_bill",name:"Supabase",next_due:"2099-01-05",amount:25,cycle:"monthly",category:"database"};
describe("platform bills and alert settings",()=>{
 it.each([null,"staff","mechanic","company","driver","admin"])("refuses %s (only main admins)",async role=>{
  const f=fixture(role);
  for(const body of [{operation:"list"},bill,{operation:"save_alert",row_type:"contact",name:"x",email:"a@b.co"}]) expect([401,403]).toContain((await f.call(body)).status);
  expect(f.c.tables.PlatformBill).toHaveLength(0);expect(f.c.tables.PlatformAlertSetting).toHaveLength(0);
 });
 it("adds, lists with status, marks paid and removes a bill, and records each change",async()=>{
  const f=fixture();
  const added=await f.call(bill);expect(added.status).toBe(200);
  const listed=(await f.call({operation:"list"})).body;
  expect(listed.bills).toHaveLength(1);expect(listed.bills[0]).toMatchObject({name:"Supabase",status:{state:"later"}});
  const id=listed.bills[0].id;
  const paid=await f.call({operation:"mark_paid",id});expect(paid.status).toBe(200);
  expect(f.c.tables.PlatformBill[0].next_due).toBe("2099-02-05");
  expect((await f.call({operation:"delete_bill",id})).status).toBe(200);
  expect(f.c.tables.PlatformBill).toHaveLength(0);
  expect(f.c.tables.AuditLog.map(a=>a.summary).join("|")).toMatch(/Added bill.*Marked paid.*Removed bill/);
 });
 it("rejects bad input with a message, and unknown ids",async()=>{
  const f=fixture();
  expect((await f.call({...bill,next_due:"soon"})).status).toBe(400);
  expect((await f.call({...bill,payment_url:"http://x.example"})).status).toBe(400);
  expect((await f.call({operation:"mark_paid",id:"missing-id"})).status).toBe(404);
  expect((await f.call({operation:"drop_table"})).status).toBe(400);
 });
 it("stores rules and contacts, and keeps phone numbers out of the change history",async()=>{
  const f=fixture();
  expect((await f.call({operation:"save_alert",row_type:"contact",name:"Owner",phone:"+14735550100",email:"o@example.com"})).status).toBe(200);
  expect((await f.call({operation:"save_alert",row_type:"rule",name:"Tablets quiet",event_key:"tablets_quiet",severity:"high",channels:["call"],threshold:20})).status).toBe(200);
  const listed=(await f.call({operation:"list"})).body;
  expect(listed.contacts[0].phone).toBe("+14735550100");expect(listed.rules[0]).toMatchObject({severity:"high",channels:["call"]});
  const log=JSON.stringify(f.c.tables.AuditLog);
  expect(log).not.toContain("+14735550100");expect(log).toContain("+1473•••0100");
  expect((await f.call({operation:"save_alert",row_type:"contact",name:"Bad",phone:"12345"})).status).toBe(400);
 });
});
