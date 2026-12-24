import {describe,it,expect} from "vitest";
import {mock,load,request} from "./helpers.js";
const run=async(role)=>{globalThis.fetch=async()=>{throw new Error("offline")};const c=mock(role);c.tables.User=[...(c.tables.User||[]),{id:"u1",email:"secret@example.com",role:"driver",created_date:new Date().toISOString()}];
 const h=load("platformHealth",c).default;const r=await h(request({}));return {status:r.status,text:await r.text()};};
describe("platformHealth",()=>{
 it.each([null,"staff","mechanic","company","driver","admin"])("refuses %s",async role=>{expect([401,403]).toContain((await run(role)).status);});
 it("gives a main admin counts only, never people's details",async()=>{
  const r=await run("main-admin");expect(r.status).toBe(200);
  expect(r.text).not.toContain("secret@example.com");expect(JSON.parse(r.text).users).toMatchObject({by_role:{driver:1}});
 });
});
