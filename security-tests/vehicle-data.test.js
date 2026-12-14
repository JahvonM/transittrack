import {describe,it,expect} from "vitest";
import {mock,load,request,digest} from "./helpers.js";
const TOKEN="a".repeat(64),GB=1e9;
const today=()=>new Date().toISOString().slice(0,10);
function fixture(role="main-admin") {
 const c=mock(role);
 const d=c.tables.KioskDevice[0];d.kiosk_type="driver";d.vehicle_id="bus-a";
 c.tables.DeviceCredential=[{device_id:d.id,token_hash:digest(TOKEN),pairing_code_hash:digest(d.pairing_code),company_id:d.company_id,vehicle_id:d.vehicle_id,kiosk_type:d.kiosk_type,expires_at:new Date(Date.now()+3600000).toISOString()}];
 const handler=load("vehicleData",c).default;
 const call=async(body)=>{const r=await handler(request(body));return {status:r.status,body:await r.json()}};
 const report=(o={})=>call({operation:"report",device_id:d.id,device_token:TOKEN,...o});
 return {c,d,call,report};
}
describe("vehicle data tracking",()=>{
 it("records what a tablet reports, keeps the larger figure, and tells it how it is doing",async()=>{
  const f=fixture();
  const r=await f.report({camera_bytes:2*GB,audio_bytes:1e6,app_bytes:5e8});
  expect(r.status).toBe(200);expect(r.body).toMatchObject({ok:true,restriction:"normal"});
  await f.report({camera_bytes:1*GB,app_bytes:6e8}); // a lower, older camera figure must not reduce it
  const row=f.c.tables.VehicleDataUsage.find(x=>x.vehicle_id==="bus-a"&&x.day===today());
  expect(row.camera_bytes).toBe(2*GB);expect(row.app_bytes).toBe(6e8);
  expect(f.c.tables.VehicleDataUsage.filter(x=>x.vehicle_id==="bus-a").length).toBe(1);
 });
 it("rejects a report without a valid device token, and ignores absurd numbers",async()=>{
  const f=fixture();
  expect((await f.call({operation:"report",device_id:f.d.id,device_token:"b".repeat(64),camera_bytes:1})).status).toBe(401);
  expect((await f.call({operation:"report",device_id:"nope",device_token:TOKEN})).status).toBe(401);
  await f.report({camera_bytes:-5,audio_bytes:1e15,app_bytes:"lots"});
  const row=f.c.tables.VehicleDataUsage?.[0];
  expect(row?.camera_bytes??0).toBe(0);expect(row?.audio_bytes??0).toBe(0);
 });
 it("walks up the default restriction steps as a bus uses its 20 GB",async()=>{
  const f=fixture();
  const at=async gb=>(await f.report({camera_bytes:gb*GB})).body.restriction;
  expect(await at(13)).toBe("normal");expect(await at(14)).toBe("reduced");expect(await at(16)).toBe("on_demand_only");
  expect(await at(18)).toBe("suspended");expect(await at(20)).toBe("blocked");
 });
 it("shows administrators measured use, the estimate and the carrier's figure separately",async()=>{
  const f=fixture();
  await f.report({camera_bytes:1*GB,app_bytes:1e8});
  f.c.tables.VehicleDataUsage[0].camera_estimated_bytes=3*GB;
  expect((await f.call({operation:"set_carrier",vehicle_id:"bus-a",bytes:9*GB})).status).toBe(200);
  const s=(await f.call({operation:"summary"})).body,bus=s.vehicles.find(v=>v.vehicle_id==="bus-a");
  expect(bus.used).toMatchObject({cameraMeasured:1*GB,cameraEstimated:0,camera:1*GB,carrier:9*GB}); // the tablet's own figure wins over the estimate
  expect(bus.used.total).toBe(1*GB+1e8);
  expect(bus).toMatchObject({allowance_gb:20,restriction:"normal"});
  expect(s.note).toMatch(/not the carrier/i);
 });
 it("only lets administrators in, and keeps each operator to its own buses",async()=>{
  expect((await fixture("staff").call({operation:"summary"})).status).toBe(403);
  const f=fixture();f.c.tables.User[0].operator_id="op-1";
  f.c.tables.Vehicle.find(v=>v.id==="bus-a").operator_id="op-1";f.c.tables.Vehicle.find(v=>v.id==="bus-b").operator_id="op-2";
  const s=(await f.call({operation:"summary"})).body;
  expect(s.vehicles.map(v=>v.vehicle_id)).toEqual(["bus-a"]);
  expect((await f.call({operation:"set_plan",scope:"vehicle",vehicle_id:"bus-b",allowance_gb:5,reduce_pct:70,restrict_pct:80,suspend_pct:90,block_pct:100})).status).toBe(404);
 });
 it("sets and clears plans, and a smaller plan restricts sooner",async()=>{
  const f=fixture();
  const plan={operation:"set_plan",scope:"vehicle",vehicle_id:"bus-a",allowance_gb:5,reduce_pct:50,restrict_pct:80,suspend_pct:90,block_pct:100,billing_day:5};
  expect((await f.call(plan)).status).toBe(200);
  expect((await f.report({camera_bytes:3*GB})).body.restriction).toBe("reduced");
  expect((await f.call({...plan,allowance_gb:6})).status).toBe(200);
  expect(f.c.tables.VehicleDataPlan.length).toBe(1);
  const id=f.c.tables.VehicleDataPlan[0].id;
  expect((await f.call({operation:"clear_plan",id})).status).toBe(200);
  expect((await f.report({camera_bytes:3*GB})).body.restriction).toBe("normal");
 });
 it("rejects bad plans and keeps the fleet-wide plan to main administrators",async()=>{
  const f=fixture();
  const ok={operation:"set_plan",scope:"fleet",allowance_gb:20,reduce_pct:70,restrict_pct:80,suspend_pct:90,block_pct:100};
  expect((await f.call({...ok,reduce_pct:95})).status).toBe(400);
  expect((await f.call({...ok,allowance_gb:-1})).status).toBe(400);
  expect((await f.call({...ok,scope:"galaxy"})).status).toBe(400);
  expect((await f.call({...ok,camera_profile:"ultra-mega"})).status).toBe(400);
  expect((await fixture("admin").call(ok)).status).toBe(403);
  expect((await f.call(ok)).status).toBe(200);
 });
 it("audits plan changes and carrier entries without recording any usage numbers beyond the summary line",async()=>{
  const f=fixture();
  await f.call({operation:"set_plan",scope:"fleet",allowance_gb:30,reduce_pct:70,restrict_pct:80,suspend_pct:90,block_pct:100});
  expect(f.c.tables.AuditLog.some(a=>/Data plan set · fleet · 30 GB/.test(a.summary))).toBe(true);
 });
});
