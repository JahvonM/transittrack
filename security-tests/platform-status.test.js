import {describe,it,expect} from "vitest";
import {mock,load} from "./helpers.js";
const TOKEN="p".repeat(48);
const ago=m=>new Date(Date.now()-m*60000).toISOString();
function fixture(secret=TOKEN) {
 const c=mock("main-admin");
 c.testSecrets={TT_DURABLE_WRITES_ENABLED:"true",TT_ATOMIC_STORE_URL:"https://example.supabase.co",TT_ATOMIC_SERVICE_ROLE_KEY:"sb_secret_synthetic-test-key-never-real",...(secret?{TT_PLATFORM_STATUS_TOKEN:secret}:{})};
 c.tables.KioskDevice=[
  {id:"t1",name:"Bus 1",paired:true,helper_health:{reported_at:ago(2),native_app_version:"2.5.0",native_app_code:18}},
  {id:"t2",name:"Bus 2",paired:true,helper_health:{reported_at:ago(90),native_app_version:"2.4.2",native_app_code:17}},
 ];
 c.tables.ClientError=[{id:"e1",message:"boom",area:"Driver tablet",created_date:ago(5),user_email:"someone@example.com",stack:"secret stack"}];
 const handler=load("platformStatus",c).default;
 const call=async(auth,method="POST")=>{const r=await handler(new Request("https://isolated.test",{method,headers:auth?{Authorization:auth}:{}}));return {status:r.status,body:await r.json()}};
 return {c,call};
}
describe("platform status for the scheduled checks",()=>{
 it("answers a correct token with counts and quiet tablets only",async()=>{
  const r=await fixture().call("Bearer "+TOKEN);
  expect(r.status).toBe(200);
  expect(r.body).toMatchObject({tablets:{total:2,online:1,quiet:1},errors:{last_hour:1,open:1}});
  expect(r.body.tablets.quiet_list[0]).toMatchObject({name:"Bus 2"});
  const text=JSON.stringify(r.body);
  expect(text).not.toContain("someone@example.com");expect(text).not.toContain("secret stack");
 });
 it("refuses a missing, wrong or unset token, and anything but POST",async()=>{
  const f=fixture();
  expect((await f.call(null)).status).toBe(401);
  expect((await f.call("Bearer "+"q".repeat(48))).status).toBe(401);
  expect((await fixture(null).call("Bearer "+TOKEN)).status).toBe(401);
  expect((await fixture("short").call("Bearer short")).status).toBe(401);
  expect((await f.call("Bearer "+TOKEN,"GET")).status).toBe(405);
 });
 it("changes nothing",async()=>{
  const f=fixture();await f.call("Bearer "+TOKEN);
  expect(f.c.writes??[]).toHaveLength(0);
 });
});
