import {describe,it,expect} from "vitest";
import fs from "node:fs";
import ts from "typescript";
import {webcrypto,createHmac} from "node:crypto";
import {mock,request,digest} from "./helpers.js";
const offer="v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=sendonly\r\na=fingerprint:sha-256 "+Array(32).fill("AA").join(":")+"\r\n";
const answer=offer.replace("sendonly","recvonly");
function fixture(role="main-admin") {
 const c=mock(role),modules={};
 const settings={TT_SUPPORT_ENABLED:"true",TT_SUPPORT_TRANSPORT:"webrtc"};
 const secrets={get:n=>settings[n]};
 function module(file) {
  if(modules[file])return modules[file];
  const js=ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const out={};modules[file]=out;
  const require=name=> name.includes("@base44/sdk")?{createClientFromRequest:()=>c}:name==="base44:runtime"?{secrets}:module("base44/shared/"+name.split("/").pop());
  new Function("exports","require","crypto",js)(out,require,webcrypto);return out;
 }
 const handler=module("base44/functions/tabletSupport/entry.ts").default;
 const d=c.tables.KioskDevice[0];d.helper_health={support_available:true,support_transport:"webrtc"};
 const token="a".repeat(64);
 c.tables.DeviceCredential=[{device_id:d.id,token_hash:digest(token),pairing_code_hash:digest(d.pairing_code),
  company_id:d.company_id,vehicle_id:d.vehicle_id,kiosk_type:d.kiosk_type,expires_at:new Date(Date.now()+3600000).toISOString()}];
 const call=async(operation,body={})=>{const r=await handler(request({operation,...body}));return {status:r.status,body:await r.json()}};
 const begin=async(capability="screen")=>{
  const r=await call("request",{device_id:d.id,capability});expect(r.status).toBe(200);
  return {session_id:r.body.session.id,device_id:d.id,device_token:token};
 };
 return {c,d,token,call,begin,settings};
}
describe("direct WebRTC tablet viewing handlers",()=>{
 it.each([null,"staff","mechanic","company","driver"])("rejects %s before entity reads",async role=>{
  const f=fixture(role),r=await f.call("request",{device_id:"tablet",capability:"screen"});
  expect([401,403]).toContain(r.status);expect(f.c.reads).toHaveLength(0);
 });
 it("requires explicit WebRTC activation, and does not inherit old provider settings",async()=>{
  const f=fixture();f.settings.TT_SUPPORT_TRANSPORT="livekit";
  expect((await f.call("config")).body.enabled).toBe(false);
  expect((await f.call("request")).status).toBe(503);expect(f.c.writes).toHaveLength(0);
 });
 it("requires the updated native protocol and approval state",async()=>{
  const f=fixture();delete f.d.helper_health.support_transport;
  expect((await f.call("request",{device_id:"tablet",capability:"screen"})).status).toBe(409);
  f.d.helper_health.support_transport="webrtc";const b=await f.begin();
  expect((await f.call("viewer",b)).status).toBe(409);
  expect((await f.call("publish",b)).status).toBe(409);
  expect((await f.call("prepare",b)).body.capability).toBe("screen");
 });
 it.each(["screen","camera_front","camera_back"])("exchanges only authorized video signaling: %s",async cap=>{
  const f=fixture(),b=await f.begin(cap);await f.call("prepare",b);
  const pub=await f.call("publish",b);expect(pub.status).toBe(200);
  expect(pub.body.iceServers).toEqual([]);expect(pub.body.token).toBeUndefined();
  expect((await f.call("offer",{...b,sdp:offer})).status).toBe(200);
  expect((await f.call("viewer",b)).body.sdp).toBe(offer);
  expect((await f.call("answer",{...b,sdp:answer})).status).toBe(200);
  expect((await f.call("answer_poll",b)).body.sdp).toBe(answer);
  expect((await f.call("started",b)).status).toBe(200);
  expect((await f.call("status",b)).body.session.state).toBe("active");
  await f.call("end",b);
  expect(f.c.tables.TabletSupportSession[0]).toMatchObject({offer_sdp:"",answer_sdp:""});
  expect(JSON.stringify(f.c.tables.AuditLog)).not.toContain("fingerprint");
 });
 it.each([offer+"m=audio 9 UDP/TLS/RTP/SAVPF 111\r\n",offer+"m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n",offer.replace("sendonly","sendrecv"),"x".repeat(65537)])("rejects extra media, directions or oversized signaling",async sdp=>{
  const f=fixture(),b=await f.begin();await f.call("prepare",b);
  expect((await f.call("offer",{...b,sdp})).status).toBe(400);
 });
 it("rejects wrong device/token and stops a demoted requester",async()=>{
  const f=fixture(),b=await f.begin();await f.call("prepare",b);
  expect((await f.call("publish",{...b,device_id:"another"})).status).toBe(401);
  expect((await f.call("publish",{...b,device_token:"b".repeat(64)})).status).toBe(401);
  f.c.tables.User[0].role="staff";
  expect((await f.call("pulse",b)).status).toBe(403);
  expect(f.c.tables.TabletSupportSession[0].ended_at).toBeTruthy();
 });
 it("prevents another admin from reading or writing the answer",async()=>{
  const f=fixture(),b=await f.begin();await f.call("prepare",b);await f.call("offer",{...b,sdp:offer});
  f.c.tables.User[0].id="another-admin";
  expect((await f.call("viewer",b)).status).toBe(403);
  expect((await f.call("answer",{...b,sdp:answer})).status).toBe(403);
 });
 it("never reauthorizes an ended session after a stale active state write",async()=>{
  const f=fixture(),b=await f.begin();await f.call("prepare",b);await f.call("end",b);
  f.c.tables.TabletSupportSession[0].state="active";
  expect((await f.call("publish",b)).status).toBe(410);
  expect((await f.call("pulse",b)).status).toBe(410);
  expect((await f.call("viewer",b)).status).toBe(410);
  expect((await f.call("status",b)).body.session.state).toBe("ended");
 });
 it("invalidates the old session after reassignment or pointer replacement",async()=>{
  const f=fixture(),b=await f.begin();await f.call("prepare",b);
  f.d.support_request.id="new-request";
  expect((await f.call("publish",b)).status).toBe(403);
 });
 it("expires before connection authorization",async()=>{
  const f=fixture(),b=await f.begin();await f.call("prepare",b);
  f.c.tables.TabletSupportSession[0].expires_at=new Date(Date.now()-1).toISOString();
  expect((await f.call("publish",b)).status).toBe(410);
 });
 it("issues short-lived coturn credentials without disclosing the relay secret",async()=>{
  const f=fixture();Object.assign(f.settings,{TT_SUPPORT_TURN_URL:"turns:relay.example.com:5349?transport=tcp",TT_SUPPORT_TURN_SECRET:"synthetic-secret-never-real-1234567890"});
  const b=await f.begin();await f.call("prepare",b);
  const r=await f.call("publish",b),ice=r.body.iceServers[0];
  expect(r.status).toBe(200);
  expect(ice.credential).toBe(createHmac("sha1",f.settings.TT_SUPPORT_TURN_SECRET).update(ice.username).digest("base64"));
  const exp=Number(ice.username.split(":")[0]);expect(exp).toBeLessThanOrEqual(Math.ceil(Date.now()/1000)+3661);expect(exp).toBeGreaterThan(Math.floor(Date.now()/1000)+3000);
  expect(JSON.stringify(r)).not.toContain(f.settings.TT_SUPPORT_TURN_SECRET);
 });
 it("fails closed for malformed relay configuration",async()=>{
  const f=fixture();f.settings.TT_SUPPORT_TURN_URL="https://example.com/";
  expect((await f.call("config")).body.enabled).toBe(false);
 });
 it("allows stop even if remote viewing was disabled after session creation",async()=>{
  const f=fixture(),b=await f.begin();f.settings.TT_SUPPORT_ENABLED="false";
  expect((await f.call("end",b)).status).toBe(200);
 });
 it("does not expose private support signaling through the entity gateway",()=>{
  expect(fs.readFileSync("base44/functions/entityAccess/entry.ts","utf8")).not.toContain("'TabletSupportSession'");
 });
});

describe("safe tablet failure diagnostics",()=>{
 it("returns a fixed failure stage to the requesting admin and clears private signaling",async()=>{
  const f=fixture(),b=await f.begin();await f.call("prepare",b);
  await f.call("offer",{...b,sdp:offer});
  expect((await f.call("stop",{...b,reason:"failed",failure_code:"ICE_GATHERING_TIMEOUT"})).body.session.failure_code).toBe("ICE_GATHERING_TIMEOUT");
  const status=await f.call("status",b);
  expect(status.body.session).toMatchObject({state:"failed",failure_code:"ICE_GATHERING_TIMEOUT"});
  expect(f.c.tables.TabletSupportSession[0].offer_sdp).toBe("");
 });
 it("discards arbitrary diagnostics that could contain tokens or SDP",async()=>{
  const f=fixture(),b=await f.begin();
  const r=await f.call("stop",{...b,reason:"failed",failure_code:"credential="+f.token});
  expect(r.body.session.failure_code).toBeNull();
  expect(JSON.stringify(f.c.tables.TabletSupportSession)).not.toContain(f.token);
 });
 it("rejects forged diagnostic writes from an unauthenticated device",async()=>{
  const f=fixture(),b=await f.begin();
  expect((await f.call("stop",{...b,device_token:"b".repeat(64),reason:"failed",failure_code:"CAPTURE_ERROR"})).status).toBe(401);
  expect(f.c.tables.TabletSupportSession[0].state).toBe("requested");
 });
 it("does not allow an admin stop to inject native failure details",async()=>{
  const f=fixture(),b=await f.begin();
  const r=await f.call("end",{...b,reason:"failed",failure_code:"CAPTURE_ERROR"});
  expect(r.body.session).toMatchObject({state:"ended",failure_code:null});
 });
 it("renews a live session's lease only for its own admin, never a requested or ended one",async()=>{
  const f=fixture(),b=await f.begin("camera_back"),sid={session_id:b.session_id};
  expect((await f.call("renew",sid)).status).toBe(409);
  await f.call("prepare",b);await f.call("offer",{...b,sdp:offer});
  const s=f.c.tables.TabletSupportSession[0];s.expires_at=new Date(Date.now()+30000).toISOString();
  const r=await f.call("renew",sid);
  expect(r.status).toBe(200);
  expect(Date.parse(f.c.tables.TabletSupportSession[0].expires_at)).toBeGreaterThan(Date.now()+300000);
  expect(f.c.tables.KioskDevice[0].support_request.expires_at).toBe(f.c.tables.TabletSupportSession[0].expires_at);
  s.requested_by="someone-else";
  expect((await f.call("renew",sid)).status).toBe(403);
 });
 it("does not renew an expired or ended session",async()=>{
  const f=fixture(),b=await f.begin("camera_back");
  await f.call("prepare",b);await f.call("offer",{...b,sdp:offer});
  f.c.tables.TabletSupportSession[0].expires_at=new Date(Date.now()-1000).toISOString();
  expect((await f.call("renew",{session_id:b.session_id})).status).toBe(410);
 });
 it("tells camera tablets to use Ultra Eco by default, and screen sharing nothing",async()=>{
  const f=fixture(),cam=await f.begin("camera_back");await f.call("prepare",cam);
  expect((await f.call("publish",cam)).body.video).toEqual({profile:"ultra_eco",height:240,fps:5,bitrateKbps:50});
 });
 it("honours a valid fleet profile and ignores an invalid one",async()=>{
  const f=fixture();f.settings.TT_CAMERA_PROFILE="eco";
  const b=await f.begin("camera_back");await f.call("prepare",b);
  expect((await f.call("publish",b)).body.video).toMatchObject({profile:"eco",bitrateKbps:100});
  const g=fixture();g.settings.TT_CAMERA_PROFILE="ultra-mega";
  const c=await g.begin("camera_back");await g.call("prepare",c);
  expect((await g.call("publish",c)).body.video.profile).toBe("ultra_eco");
 });
 it("does not apply a camera profile to screen sharing",async()=>{
  const f=fixture(),b=await f.begin("screen");await f.call("prepare",b);
  expect((await f.call("publish",b)).body.video).toBeNull();
 });
 it("raises a camera view's quality while enlarged, lowers it again, and keeps it across lease renewals",async()=>{
  const f=fixture(),b=await f.begin("camera_back"),sid={session_id:b.session_id};
  await f.call("prepare",b);await f.call("offer",{...b,sdp:offer});
  expect((await f.call("pulse",b)).body.video).toMatchObject({profile:"ultra_eco"});
  expect((await f.call("quality",{...sid,quality:"enlarged"})).status).toBe(200);
  expect((await f.call("pulse",b)).body.video).toMatchObject({profile:"standard",bitrateKbps:300});
  expect((await f.call("renew",sid)).status).toBe(200);
  expect((await f.call("pulse",b)).body.video).toMatchObject({profile:"standard"});
  expect((await f.call("quality",{...sid,quality:"grid"})).status).toBe(200);
  expect((await f.call("pulse",b)).body.video).toMatchObject({profile:"ultra_eco"});
  expect(f.c.tables.AuditLog.some(a=>/quality_enlarged/.test(a.summary))).toBe(true);
 });
 it("never lowers an enlarged view below the grid profile, and rejects bad or unauthorised quality requests",async()=>{
  const f=fixture();f.settings.TT_CAMERA_PROFILE="high";
  const b=await f.begin("camera_back"),sid={session_id:b.session_id};
  await f.call("prepare",b);
  await f.call("quality",{...sid,quality:"enlarged"});
  expect((await f.call("pulse",b)).body.video.profile).toBe("high");
  expect((await f.call("quality",{...sid,quality:"ultra"})).status).toBe(400);
  expect((await f.call("quality",{session_id:"nope",quality:"enlarged"})).status).toBe(404);
  expect((await f.call("pulse",{...b,device_token:"b".repeat(64)})).status).toBe(401);
 });
 it("does not apply quality changes to screen sharing",async()=>{
  const f=fixture(),b=await f.begin("screen");await f.call("prepare",b);
  expect((await f.call("quality",{session_id:b.session_id,quality:"enlarged"})).status).toBe(400);
 });
 it("refuses camera views for a bus that has used its data allowance, says why, and never touches screen support",async()=>{
  const f=fixture(),day=new Date().toISOString().slice(0,10);
  f.c.tables.VehicleDataUsage=[{id:"u",vehicle_id:f.d.vehicle_id,day,camera_bytes:21e9}];
  const r=await f.call("request",{device_id:f.d.id,capability:"camera_back"});
  expect(r.status).toBe(409);expect(r.body.error).toMatch(/data allowance/i);
  expect(f.c.tables.TabletSupportSession||[]).toHaveLength(0);
  expect((await f.call("request",{device_id:f.d.id,capability:"screen"})).status).toBe(200);
 });
 it("pauses routine monitoring first, but still allows an admin to look on demand",async()=>{
  const f=fixture(),day=new Date().toISOString().slice(0,10);
  f.c.tables.VehicleDataUsage=[{id:"u",vehicle_id:f.d.vehicle_id,day,camera_bytes:16.5e9}]; // 82%
  const routine=await f.call("request",{device_id:f.d.id,capability:"camera_back",routine:true});
  expect(routine.status).toBe(409);expect(routine.body.error).toMatch(/on-demand/i);
  const onDemand=await f.call("request",{device_id:f.d.id,capability:"camera_back"});
  expect(onDemand.status).toBe(200);
  expect(f.c.tables.KioskDevice[0].support_request.restriction).toBe("on_demand_only");
 });
 it("lowers the picture as the allowance fills, and stops a watched bus at renewal when it runs out",async()=>{
  const f=fixture(),day=new Date().toISOString().slice(0,10);
  f.settings.TT_CAMERA_PROFILE="standard";
  f.c.tables.VehicleDataUsage=[{id:"u",vehicle_id:f.d.vehicle_id,day,camera_bytes:15e9}]; // 75%: reduced
  const b=await f.begin("camera_back");await f.call("prepare",b);
  expect((await f.call("publish",b)).body.video.profile).toBe("ultra_eco");
  await f.call("offer",{...b,sdp:offer});
  expect((await f.call("renew",{session_id:b.session_id})).status).toBe(200);
  f.c.tables.VehicleDataUsage[0].camera_bytes=21e9;
  const r=await f.call("renew",{session_id:b.session_id});
  expect(r.status).toBe(409);expect(r.body.error).toMatch(/data allowance/i);
  expect(f.c.tables.TabletSupportSession[0].state).toBe("ended");
 });
 it("adds an estimate of what a finished camera view used to the bus's day",async()=>{
  const f=fixture(),b=await f.begin("camera_back");
  await f.call("prepare",b);await f.call("offer",{...b,sdp:offer});
  f.c.tables.TabletSupportSession[0].created_at=new Date(Date.now()-600000).toISOString();
  await f.call("end",{session_id:b.session_id});
  const row=f.c.tables.VehicleDataUsage?.find(r=>r.vehicle_id===f.d.vehicle_id);
  expect(row.camera_estimated_bytes).toBeGreaterThan(3e6); // about 10 minutes at 50 Kbps = 3.75 MB
  expect(row.camera_estimated_bytes).toBeLessThan(5e6);
 });
});
describe("optional listening to a camera view",()=>{
 const audioOffer=offer+"m=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendonly\r\n";
 const ask=async(f,extra={})=>f.call("request",{device_id:f.d.id,capability:"camera_back",listen:true,...extra});
 it("is refused while the server switch is off (the default)",async()=>{
  const f=fixture();
  expect((await f.call("config")).body.audio_available).toBe(false);
  expect((await ask(f)).status).toBe(403);
  expect(f.c.tables.TabletSupportSession||[]).toHaveLength(0);
 });
 it("is refused for screen views and for administrators who are not main admins",async()=>{
  const f=fixture();f.settings.TT_CAMERA_AUDIO="true";
  expect((await ask(f,{capability:"screen"})).status).toBe(400);
  const g=fixture("admin");g.settings.TT_CAMERA_AUDIO="true";
  expect([401,403]).toContain((await ask(g)).status);
 });
 it("allows a video and audio offer only for a view that asked to listen, and says so in the audit log",async()=>{
  const f=fixture();f.settings.TT_CAMERA_AUDIO="true";
  const r=await ask(f);expect(r.status).toBe(200);
  const b={session_id:r.body.session.id,device_id:f.d.id,device_token:f.token};
  await f.call("prepare",b);
  expect((await f.call("publish",b)).body.audio).toBe(true);
  expect((await f.call("offer",{...b,sdp:audioOffer})).status).toBe(200);
  expect(JSON.stringify(f.c.tables.AuditLog)).toContain("requested_with_listening");
  // Cannot add a third stream or a data channel, and audio-only is not accepted.
  const g=fixture();g.settings.TT_CAMERA_AUDIO="true";
  const r2=await ask(g);const b2={session_id:r2.body.session.id,device_id:g.d.id,device_token:g.token};await g.call("prepare",b2);
  expect((await g.call("offer",{...b2,sdp:audioOffer+"m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n"})).status).toBe(400);
 });
 it("keeps every ordinary view video-only, even with the switch on",async()=>{
  const f=fixture();f.settings.TT_CAMERA_AUDIO="true";
  const r=await f.call("request",{device_id:f.d.id,capability:"camera_back"});
  const b={session_id:r.body.session.id,device_id:f.d.id,device_token:f.token};await f.call("prepare",b);
  expect((await f.call("publish",b)).body.audio).toBe(false);
  expect((await f.call("offer",{...b,sdp:audioOffer})).status).toBe(400);
});
 it("ends a listening view if its administrator stops being a main admin",async()=>{
  const f=fixture();f.settings.TT_CAMERA_AUDIO="true";
  const r=await ask(f);const b={session_id:r.body.session.id,device_id:f.d.id,device_token:f.token};
  f.c.tables.User[0].role="staff";
  expect((await f.call("pulse",b)).status).toBe(403);
 });
});
