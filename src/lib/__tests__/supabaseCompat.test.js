import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import ts from "typescript";

// Step 6: the Base44 functions run on Supabase Edge Functions through
// supabase/functions/_shared/base44-compat.ts. These tests pin down how it
// turns Base44 calls into Supabase requests.

const root = new URL("../../../", import.meta.url);
// Transpiled copies live inside the project so the test runner may load them.
const dir = fileURLToPath(new URL("node_modules/.cache/supabase-compat-test/", root));
fs.mkdirSync(dir, { recursive: true });
const toMjs = (file) => ts.transpileModule(fs.readFileSync(new URL(file, root), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText.replace(/from '\.\/([A-Za-z0-9]+)\.ts'/g, "from './$1.mjs'");
fs.writeFileSync(path.join(dir, "supabaseTables.mjs"), toMjs("supabase/functions/_shared/supabaseTables.ts"));
fs.writeFileSync(path.join(dir, "supabaseFiles.mjs"), toMjs("supabase/functions/_shared/supabaseFiles.ts"));
fs.writeFileSync(path.join(dir, "photoMetadata.mjs"), toMjs("supabase/functions/_shared/photoMetadata.ts"));
fs.writeFileSync(path.join(dir, "emailProviders.mjs"), toMjs("supabase/functions/_shared/emailProviders.ts"));
fs.writeFileSync(path.join(dir, "compat.mjs"), toMjs("supabase/functions/_shared/base44-compat.ts"));
const compat = await import(pathToFileURL(path.join(dir, "compat.mjs")).href);

const URL_ = "https://proj.supabase.co";
const KEY = "sb_secret_synthetic-test-key-never-real";
const COLUMNS = {
  fault: { id: "text", created_date: "timestamp with time zone", updated_date: "timestamp with time zone", status: "text", company_id: "text", resolved: "boolean", photo_uris: "jsonb", cost: "double precision", consumed_at: "timestamp with time zone" },
  app_user: { id: "text", created_date: "timestamp with time zone", email: "text", role: "text", full_name: "text", auth_user_id: "text", disabled: "boolean", phone: "text", photo_url: "text" },
  company: { id: "text", created_date: "timestamp with time zone", name: "text", logo_url: "text" },
  group_message: { id: "text", created_date: "timestamp with time zone", text: "text", media_url: "text" },
};

function fake({ rows = () => [], env = {} } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ url: u, method: init.method || "GET", headers: init.headers || {}, body: init.body });
    if (u.pathname === "/rest/v1/") {
      return Response.json({ definitions: Object.fromEntries(Object.entries(COLUMNS).map(([t, c]) => [t, { properties: Object.fromEntries(Object.entries(c).map(([k, f]) => [k, { format: f }])) }])) });
    }
    if (u.pathname === "/auth/v1/user") {
      const token = (init.headers?.Authorization || "").replace("Bearer ", "");
      if (token === "good" || token === "off") return Response.json({ id: "auth-" + token });
      return Response.json({ msg: "bad jwt" }, { status: 401 });
    }
    if (u.pathname === "/storage/v1/object/sign/private") {
      const { paths } = JSON.parse(init.body);
      return Response.json(paths.map((p) => ({ path: p, signedURL: `/object/sign/private/${p}?token=t-${calls.length}`, error: null })));
    }
    if (u.pathname.startsWith("/storage/v1/object/private/")) return Response.json({ Key: u.pathname.slice(18) });
    if (u.pathname === "/storage/v1/object/copy") return Response.json({ Key: "public/x" });
    if (u.pathname.startsWith("/rest/v1/")) {
      const out = rows(u, init);
      if (out instanceof Response) return out;
      return new Response(JSON.stringify(out), { status: 200 });
    }
    return new Response("no", { status: 404 });
  };
  compat.__setRuntimeForTests({ fetch, env: { get: (n) => ({ SUPABASE_URL: URL_, SUPABASE_SECRET_KEYS: JSON.stringify({ default: KEY }), ...env })[n] } });
  return { calls, client: (headers = {}) => compat.createClientFromRequest(new Request("https://x/f", { method: "POST", headers })) };
}
const tableCalls = (calls) => calls.filter((c) => c.url.pathname.startsWith("/rest/v1/") && c.url.pathname !== "/rest/v1/");

describe("Base44 calls on Supabase", () => {
  beforeEach(() => fake());

  it("turns a filter into one PostgREST query with the same sort, limit and skip", async () => {
    const { calls, client } = fake();
    await client().asServiceRole.entities.Fault.filter({ company_id: "a", status: { $in: ["open", "waiting"] } }, "-updated_date", 5, 10);
    const [c] = tableCalls(calls);
    expect(c.url.pathname).toBe("/rest/v1/fault");
    expect(c.url.searchParams.get("and")).toBe('(company_id.eq."a",status.in.("open","waiting"))');
    expect(c.url.searchParams.get("order")).toBe("updated_date.desc.nullslast,id.asc");
    expect(c.url.searchParams.get("limit")).toBe("5");
    expect(c.url.searchParams.get("offset")).toBe("10");
    // The new secret key goes only in apikey.
    expect(c.headers.apikey).toBe(KEY);
    expect(c.headers.Authorization).toBeUndefined();
  });

  it("keeps Mongo meanings: $ne and $nin also match empty fields, a date is never ''", async () => {
    const { calls, client } = fake();
    const db = client().asServiceRole.entities;
    await db.Fault.filter({ status: { $ne: "resolved" } });
    await db.Fault.filter({ status: { $nin: ["a", "b"] } });
    await db.Fault.filter({ $or: [{ consumed_at: { $exists: false } }, { consumed_at: "" }, { consumed_at: null }] });
    await db.Fault.filter({ resolved: false, cost: { $gte: 10, $lt: 20 } });
    await db.Fault.filter({ status: { $regex: "^Open$", $options: "i" } });
    const q = tableCalls(calls).map((c) => c.url.searchParams.get("and"));
    expect(q[0]).toBe('(or(status.not.eq."resolved",status.is.null))');
    expect(q[1]).toBe('(or(status.not.in.("a","b"),status.is.null))');
    expect(q[2]).toBe("(or(and(consumed_at.is.null),and(id.is.null),and(consumed_at.is.null)))");
    expect(q[3]).toBe('(resolved.is.false,cost.gte."10",cost.lt."20")');
    expect(q[4]).toBe('(status.imatch."^Open$")');
  });

  it("matches one value inside a list field, and escapes quotes", async () => {
    const { calls, client } = fake();
    await client().asServiceRole.entities.Fault.filter({ photo_uris: "x.jpg", status: 'say "hi", ok' });
    expect(tableCalls(calls)[0].url.searchParams.get("and")).toBe('(or(photo_uris.cs."[\\"x.jpg\\"]",photo_uris.eq."\\"x.jpg\\""),status.eq."say \\"hi\\", ok")');
  });

  it("a field the table doesn't have is empty everywhere", async () => {
    const { calls, client } = fake();
    const db = client().asServiceRole.entities;
    await db.Fault.filter({ no_such: "x" });
    await db.Fault.filter({ no_such: { $ne: "x" } });
    const q = tableCalls(calls).map((c) => c.url.searchParams.get("and"));
    expect(q).toEqual(["(id.is.null)", "(id.not.is.null)"]);
  });

  it("refuses odd field names instead of passing them to the database", async () => {
    const { client } = fake();
    await expect(client().asServiceRole.entities.Fault.filter({ "status),or(id": "x" })).rejects.toMatchObject({ status: 400 });
    await expect(client().asServiceRole.entities.Fault.filter({ status: { $where: "1" } })).rejects.toMatchObject({ status: 400 });
  });

  it("reads past Supabase's 1000-row page, and lists newest first by default", async () => {
    const { calls, client } = fake({ rows: (u) => Array.from({ length: Math.min(Number(u.searchParams.get("limit")), 2300 - Number(u.searchParams.get("offset"))) }, (_, i) => ({ id: "r" + (Number(u.searchParams.get("offset")) + i) })) });
    const rows = await client().asServiceRole.entities.Fault.list(undefined, 5000);
    expect(rows).toHaveLength(2300);
    const pages = tableCalls(calls).map((c) => [c.url.searchParams.get("offset"), c.url.searchParams.get("limit")]);
    expect(pages).toEqual([["0", "1000"], ["1000", "1000"], ["2000", "1000"]]);
    expect(tableCalls(calls)[0].url.searchParams.get("order")).toBe("created_date.desc.nullslast,id.asc");
  });

  it("filter(query, { limit, fields }) gives one page with items, like the newer SDK", async () => {
    const { calls, client } = fake({ rows: () => [{ id: "a" }, { id: "b" }] });
    const page = await client().asServiceRole.entities.Fault.filter({ status: "open" }, { limit: 1, fields: ["status", "nope"] });
    expect(page).toEqual({ items: [{ id: "a" }], next_cursor: "1" });
    expect(tableCalls(calls)[0].url.searchParams.get("select")).toBe("id,status");
  });

  it("records look like Base44's: no empty fields, UTC times", async () => {
    fake({ rows: () => [{ id: "a", status: null, updated_date: "2026-10-18T17:06:57.696+00:00", photo_uris: ["x"] }] });
    const [row] = await compat.createClientFromRequest(new Request("https://x")).asServiceRole.entities.Fault.list();
    expect(row).toEqual({ id: "a", updated_date: "2026-10-18T17:06:57.696Z", photo_uris: ["x"] });
  });

  it("a missing record is a 404 the functions can recognise", async () => {
    const { client } = fake({ rows: () => [] });
    const err = await client().asServiceRole.entities.Fault.get("nope").catch((e) => e);
    expect(err.status).toBe(404);
    expect(err.response.status).toBe(404);
    await expect(client().asServiceRole.entities.Fault.update("nope", { status: "x" })).rejects.toMatchObject({ status: 404 });
  });

  it("writes only real fields, and saves blank dates and Base44-style times correctly", async () => {
    const { calls, client } = fake({ rows: (u, init) => [{ id: "new", ...JSON.parse(init.body || "{}") }] });
    const row = await client().asServiceRole.entities.Fault.create({ status: "open", consumed_at: "", updated_date: "2026-09-01T10:00:00", invented: 1, cost: undefined });
    const body = JSON.parse(tableCalls(calls)[0].body);
    expect(body).toEqual({ status: "open", consumed_at: null, updated_date: "2026-09-01T10:00:00Z" });
    expect(tableCalls(calls)[0].headers.Prefer).toBe("return=representation");
    expect(row).toEqual({ id: "new", status: "open", updated_date: "2026-09-01T10:00:00Z" });
  });

  it("a database error never shows its details to the caller", async () => {
    const { client } = fake({ rows: () => Response.json({ code: "42P01", message: "relation secret_table does not exist" }, { status: 400 }) });
    const err = await client().asServiceRole.entities.Fault.list().catch((e) => e);
    expect(err.status).toBe(400);
    expect(err.message).not.toMatch(/secret_table/);
  });
});

describe("files", () => {
  it("an upload goes to the private area and comes back as a link the app can show", async () => {
    const { calls, client } = fake();
    const file = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" });
    file.name = "Jane Doe.jpg";
    const { file_url } = await client().asServiceRole.integrations.Core.UploadPublicFile({ file });
    const put = calls.find((c) => c.url.pathname.startsWith("/storage/v1/object/private/"));
    expect(put.url.pathname).toMatch(/^\/storage\/v1\/object\/private\/uploads\/\d{4}-\d\d\/[0-9a-f-]{36}\.jpg$/);
    expect(file_url).toMatch(new RegExp(`^${URL_}/storage/v1/object/sign/private/uploads/.+\\.jpg\\?token=`));
    expect(file_url).not.toMatch(/Jane/);
  });

  it("a photo is stored without the GPS position the phone wrote into it", async () => {
    const { calls, client } = fake();
    const jpeg = Buffer.from("/9j/4AAQSkZJRgABAQAAAAAAAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAIABADAREAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAABAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAACQcI/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AhTZqCDjlK8//2Q==", "base64");
    const exif = Buffer.from("Exif\0\0MM\0*\0\0\0\x08\0\0\0\0\0\0GPS-SECRET 12.05N", "latin1");
    const phone = Buffer.concat([jpeg.subarray(0, 20), Buffer.from([0xff, 0xe1, 0, exif.length + 2]), exif, jpeg.subarray(20)]);
    const file = new Blob([phone], { type: "image/jpeg" });
    file.name = "photo.jpg";
    await client().asServiceRole.integrations.Core.UploadPrivateFile({ file });
    const put = calls.find((c) => c.url.pathname.startsWith("/storage/v1/object/private/"));
    expect(Buffer.from(put.body).includes("GPS-SECRET")).toBe(false);
    expect(Buffer.from(put.body).equals(jpeg)).toBe(true);
    expect(put.headers["Content-Type"]).toBe("image/jpeg");
  });

  it("saving a signed link stores the file itself: private fields keep it private, public fields copy it", async () => {
    const { calls, client } = fake({ rows: (u, init) => [{ id: "r1", ...JSON.parse(init.body || "{}") }] });
    const db = client().asServiceRole.entities;
    const link = `${URL_}/storage/v1/object/sign/private/uploads/2026-10/abc.jpg?token=xyz`;
    const msg = await db.GroupMessage.create({ text: "hi", media_url: link });
    expect(JSON.parse(tableCalls(calls).at(-1).body).media_url).toBe("storage://private/uploads/2026-10/abc.jpg");
    expect(msg.media_url).toBe("storage://private/uploads/2026-10/abc.jpg");
    await db.Company.update("c1", { logo_url: link });
    const copy = calls.find((c) => c.url.pathname === "/storage/v1/object/copy");
    expect(JSON.parse(copy.body)).toEqual({ bucketId: "private", sourceKey: "uploads/2026-10/abc.jpg", destinationBucket: "public", destinationKey: "uploads/2026-10/abc.jpg" });
    expect(JSON.parse(tableCalls(calls).at(-1).body).logo_url).toBe(`${URL_}/storage/v1/object/public/public/uploads/2026-10/abc.jpg`);
    // Someone else's link, or any other text, is saved as it is.
    await db.GroupMessage.create({ media_url: "https://evil.example/storage/v1/object/sign/private/x.jpg?token=a" });
    expect(JSON.parse(tableCalls(calls).at(-1).body).media_url).toBe("https://evil.example/storage/v1/object/sign/private/x.jpg?token=a");
  });

  it("replies show private files as signed links, signed once and reused", async () => {
    const { calls } = fake();
    const handler = compat.withCors(async () => Response.json({ result: [{ id: "a", photo: "storage://private/staff_check_in/a/p-1.jpg" }, { id: "b", photos: ["storage://private/incident/b/x.jpg", "storage://public/no"] }] }));
    const first = await (await handler(new Request("https://x/f"))).json();
    expect(first.result[0].photo).toMatch(new RegExp(`^${URL_}/storage/v1/object/sign/private/staff_check_in/a/p-1.jpg\\?token=`));
    expect(first.result[1].photos[0]).toMatch(/\/object\/sign\/private\/incident\/b\/x\.jpg\?token=/);
    expect(first.result[1].photos[1]).toBe("storage://public/no");
    const second = await (await handler(new Request("https://x/f"))).json();
    expect(second).toEqual(first);
    expect(calls.filter((c) => c.url.pathname === "/storage/v1/object/sign/private")).toHaveLength(1);
  });
});

describe("the signed-in person", () => {
  it("the scheduler's token is an admin in the four scheduled functions, and nowhere else", async () => {
    const GOOD = "a".repeat(64);
    const asked = [];
    const { client, calls } = fake({
      rows: (u, init) => {
        if (u.pathname === "/rest/v1/rpc/tt_scheduler_token_ok") {
          const { p_token } = JSON.parse(init.body);
          asked.push(p_token);
          return p_token === GOOD;
        }
        return [];
      },
    });
    globalThis.Deno = { serve() {} };
    try {
      compat.serve(() => new Response("ok"), "weeklyReport");
      expect(await client({ "x-tt-scheduler": GOOD }).auth.me()).toMatchObject({ id: "scheduler", role: "admin" });
      const check = calls.find((c) => c.url.pathname === "/rest/v1/rpc/tt_scheduler_token_ok");
      expect(check.headers.apikey).toBe(KEY); // asked with the server key
      await expect(client({ "x-tt-scheduler": "b".repeat(64) }).auth.me()).rejects.toMatchObject({ status: 401 });
      // A malformed token never reaches the database, and never falls back to a session.
      await expect(client({ "x-tt-scheduler": "nope", Authorization: "Bearer good" }).auth.me()).rejects.toMatchObject({ status: 401 });
      // Any other function: the token is nobody.
      compat.serve(() => new Response("ok"), "entityAccess");
      await expect(client({ "x-tt-scheduler": GOOD }).auth.me()).rejects.toMatchObject({ status: 401 });
      expect(asked).toEqual([GOOD, "b".repeat(64)]);
    } finally {
      compat.serve(() => new Response("ok"), "");
      delete globalThis.Deno;
    }
  });

  it("nobody signed in, an app key, or a bad session is a 401", async () => {
    const { client } = fake();
    for (const headers of [{}, { Authorization: "Bearer sb_publishable_abc" }, { Authorization: "Bearer bad" }]) {
      const err = await client(headers).auth.me().catch((e) => e);
      expect(err.status).toBe(401);
      expect(err.response.status).toBe(401);
    }
  });

  it("a Supabase session becomes the app_user it is linked to; a disabled person is refused", async () => {
    const { calls, client } = fake({ rows: (u) => u.searchParams.get("auth_user_id") === "eq.auth-good" ? [{ id: "u1", email: "a@b.c", role: "admin", auth_user_id: "auth-good", phone: null }] : [{ id: "u2", disabled: true }] });
    const me = await client({ Authorization: "Bearer good" }).auth.me();
    expect(me).toEqual({ id: "u1", email: "a@b.c", role: "admin", auth_user_id: "auth-good" });
    const authCall = calls.find((c) => c.url.pathname === "/auth/v1/user");
    expect(authCall.headers.Authorization).toBe("Bearer good");
    expect((await client({ Authorization: "Bearer off" }).auth.me().catch((e) => e)).status).toBe(401);
  });
});

describe("secrets, files and serving", () => {
  it("the rate-limit store is this same project unless set otherwise", () => {
    fake();
    expect(compat.secrets.get("TT_ATOMIC_STORE_URL")).toBe(URL_);
    expect(compat.secrets.get("TT_ATOMIC_SERVICE_ROLE_KEY")).toBe(KEY);
    fake({ env: { TT_ATOMIC_STORE_URL: "https://other.supabase.co" } });
    expect(compat.secrets.get("TT_ATOMIC_STORE_URL")).toBe("https://other.supabase.co");
    expect(compat.secrets.get("FIREBASE_SERVICE_ACCOUNT")).toBeUndefined();
  });

  it("signs links only for files in Supabase storage", async () => {
    const calls = [];
    compat.__setRuntimeForTests({
      fetch: async (url, init) => { calls.push(url); return Response.json({ signedURL: "/object/sign/private/a/b.jpg?token=t" }); },
      env: { get: (n) => ({ SUPABASE_URL: URL_, SUPABASE_SECRET_KEYS: JSON.stringify({ default: KEY }) })[n] },
    });
    const core = compat.createClientFromRequest(new Request("https://x")).asServiceRole.integrations.Core;
    expect(await core.CreateFileSignedUrl({ file_uri: "storage://private/a/b.jpg", expires_in: 60 })).toEqual({ signed_url: `${URL_}/storage/v1/object/sign/private/a/b.jpg?token=t` });
    expect(calls[0]).toBe(`${URL_}/storage/v1/object/sign/private/a/b.jpg`);
    await expect(core.CreateFileSignedUrl({ file_uri: "https://evil.example/x" })).rejects.toMatchObject({ status: 404 });
    await expect(core.SendEmail({ to: "a@b.c", subject: "s", body: "b" })).rejects.toMatchObject({ status: 503 });
  });

  it("answers the app's own sites only, and turns errors into tidy replies", async () => {
    fake();
    const ok = compat.withCors(async () => Response.json({ ok: true }));
    const pre = await ok(new Request("https://x/f", { method: "OPTIONS", headers: { Origin: "https://app.mcsweenstransport.com" } }));
    expect(pre.status).toBe(204);
    expect(pre.headers.get("Access-Control-Allow-Origin")).toBe("https://app.mcsweenstransport.com");
    for (const site of ["https://new.mcsweenstransport.com", "https://mcsween-transport.pages.dev", "https://a1b2c3d4.mcsween-transport.pages.dev"]) {
      expect((await ok(new Request("https://x/f", { method: "OPTIONS", headers: { Origin: site } }))).headers.get("Access-Control-Allow-Origin")).toBe(site);
    }
    for (const site of ["https://evil.pages.dev", "https://x.mcsween-transport.pages.dev.evil.example", "http://mcsween-transport.pages.dev"]) {
      expect((await ok(new Request("https://x/f", { method: "OPTIONS", headers: { Origin: site } }))).headers.get("Access-Control-Allow-Origin")).toBeNull();
    }
    const other = await ok(new Request("https://x/f", { method: "POST", headers: { Origin: "https://evil.example" } }));
    expect(other.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(await other.json()).toEqual({ ok: true });

    // The visitor ride-tracking page is part of the app now; the old ChatGPT
    // copy of it gets no access at all.
    expect(compat.corsHeaders("https://mcsween-grenada-travel.modestejahvon.chatgpt.site")["Access-Control-Allow-Origin"]).toBeUndefined();

    const notFound = await compat.withCors(async () => { throw compat.httpError(404, "Trip not found"); })(new Request("https://x/f"));
    expect(notFound.status).toBe(404);
    expect(await notFound.json()).toEqual({ error: "Trip not found" });
    const crash = await compat.withCors(async () => { throw new Error("db password is hunter2"); })(new Request("https://x/f"));
    expect(crash.status).toBe(500);
    expect(JSON.stringify(await crash.json())).not.toMatch(/hunter2/);
  });
});

describe("supabase/functions", () => {
  it("is in step with base44/functions (run node tools/supabase/build-functions.mjs)", () => {
    expect(() => execFileSync("node", [fileURLToPath(new URL("tools/supabase/build-functions.mjs", root)), "--check"], { stdio: "pipe" })).not.toThrow();
  });
});

describe('transactional company cleanup extension',()=>{
 it('sends one service-only RPC with the server-authenticated actor',async()=>{
  const {client,calls}=fake({rows:()=>({ok:true,detached:{Vehicle:1}})});
  expect(await client().asServiceRole.companyLifecycle('admin-id','company-id','recover')).toEqual({ok:true,detached:{Vehicle:1}});
  expect(calls).toHaveLength(1);
  expect(calls[0].url.pathname).toBe('/rest/v1/rpc/tt_company_lifecycle');
  expect(JSON.parse(calls[0].body)).toEqual({p_actor_id:'admin-id',p_company_id:'company-id',p_action:'recover'});
  expect(calls[0].headers.apikey).toBe(KEY);
 });
 it.each([['42501',403],['22023',409],['XX000',503]])('maps %s without leaking database details',async(code,status)=>{
  const {client,calls}=fake({rows:()=>Response.json({code,message:'private details'},{status:400})});
  await expect(client().asServiceRole.companyLifecycle('admin-id','company-id','delete')).rejects.toMatchObject({status});
  expect(calls).toHaveLength(1);
 });
});

describe('transactional user profile extension',()=>{
 it('sends the profile fields through one service-only RPC',async()=>{
  const {client,calls}=fake({rows:()=>({id:'person',display_name:'New Name',full_name:'New Name',phone:'555-0100'})});
  const profile=await client().asServiceRole.updateUserProfile('person',{display_name:'New Name',phone:'555-0100'});
  expect(profile).toMatchObject({id:'person',display_name:'New Name',full_name:'New Name'});
  expect(calls).toHaveLength(1);
  expect(calls[0].url.pathname).toBe('/rest/v1/rpc/tt_update_user_profile');
  expect(JSON.parse(calls[0].body)).toEqual({p_user_id:'person',p_data:{display_name:'New Name',phone:'555-0100'}});
  expect(calls[0].headers.apikey).toBe(KEY);
  calls.length=0;
  await client().asServiceRole.updateUserProfile('person',{full_name:'Legacy Name'});
  expect(JSON.parse(calls[0].body)).toEqual({p_user_id:'person',p_data:{full_name:'Legacy Name'}});
 });
 it.each([['42501',403],['22023',400],['XX000',503]])('maps %s without leaking database details',async(code,status)=>{
  const {client,calls}=fake({rows:()=>Response.json({code,message:'private details'},{status:400})});
  await expect(client().asServiceRole.updateUserProfile('person',{display_name:'New Name'})).rejects.toMatchObject({status});
  expect(calls).toHaveLength(1);
 });
});

describe("a database rule's answer reaches the person", () => {
  it("passes on a PT409 refusal's own words, and keeps other conflicts generic", async () => {
    const refuse = (code, message) => fake({ rows: (u, init) => (init.method === "POST" ? Response.json({ code, message, details: "private details" }, { status: 409 }) : []) });
    const shelf = refuse("PT409", "Only 2 left on the shelf");
    await expect(shelf.client().asServiceRole.entities.Fault.create({ status: "open" })).rejects.toMatchObject({ status: 409, message: "Only 2 left on the shelf" });
    const twice = refuse("23505", "duplicate key value violates unique constraint \"fault_pkey\"");
    await expect(twice.client().asServiceRole.entities.Fault.create({ status: "open" })).rejects.toMatchObject({ status: 409, message: "That record already exists" });
  });
});

// Emails go through the free services in turn (base44/shared/emailProviders.ts):
// Resend, then Brevo, then Mailjet, each up to its count for the day.
describe("emails through the free services in turn", () => {
  const KEYS = { RESEND_API_KEY: "re_test", BREVO_API_KEY: "brevo_test", MAILJET_API_KEY: "mj_key", MAILJET_SECRET_KEY: "mj_secret" };
  // answers: provider -> (call number) => Response; counts: the database's counts.
  function mail({ keys = KEYS, answers = {}, counts = {}, limits = {}, countDown = false } = {}) {
    const sent = [], returned = [], counted = { ...counts };
    const host = { "api.resend.com": "resend", "api.brevo.com": "brevo", "api.mailjet.com": "mailjet" };
    const tries = {};
    const fetch = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname === "/rest/v1/rpc/tt_email_take") {
        if (countDown) return new Response("down", { status: 503 });
        const { p_provider, p_limit } = JSON.parse(init.body);
        if ((limits[p_provider] ?? Infinity) <= (counted[p_provider] || 0) || (counted[p_provider] || 0) >= p_limit) return Response.json(false);
        counted[p_provider] = (counted[p_provider] || 0) + 1;
        return Response.json(true);
      }
      if (u.pathname === "/rest/v1/rpc/tt_email_return") {
        const body = JSON.parse(init.body); returned.push(body);
        counted[body.p_provider] -= 1;
        if (body.p_full) limits[body.p_provider] = 0;
        return new Response(null, { status: 204 });
      }
      if (u.pathname === "/rest/v1/rpc/tt_email_usage") return Response.json(Object.entries(counted).map(([provider, n]) => ({ provider, sent: n, full: limits[provider] === 0 })));
      const id = host[u.host];
      if (!id) return new Response("no", { status: 404 });
      tries[id] = (tries[id] || 0) + 1;
      sent.push({ id, headers: init.headers, body: JSON.parse(init.body) });
      const answer = answers[id]?.(tries[id]);
      if (answer) return answer;
      return id === "mailjet" ? Response.json({ Messages: [{ Status: "success" }] }) : Response.json({ id: "m1" }, { status: id === "brevo" ? 201 : 200 });
    };
    compat.__setRuntimeForTests({ fetch, env: { get: (n) => ({ SUPABASE_URL: URL_, SUPABASE_SECRET_KEYS: JSON.stringify({ default: KEY }), ...keys })[n] } });
    return { core: compat.createClientFromRequest(new Request("https://x")).asServiceRole.integrations.Core, sent, returned, counted, limits };
  }
  const email = { to: "pat@test.invalid", subject: "Hello", body: "<p>Hi</p>" };

  it("sends through Resend first, in each service's own format", async () => {
    const m = mail();
    expect(await m.core.SendEmail(email)).toEqual({ ok: true, provider: "resend" });
    expect(m.sent).toHaveLength(1);
    expect(m.sent[0].headers.Authorization).toBe("Bearer re_test");
    expect(m.sent[0].body).toEqual({ from: "McSween Transport <no-reply@mcsweenstransport.com>", to: "pat@test.invalid", subject: "Hello", html: "<p>Hi</p>" });
    expect(m.counted).toEqual({ resend: 1 });
  });

  it("moves on before a service's daily limit, and marks one that says it is full", async () => {
    const m = mail({ counts: { resend: 95 } });
    expect(await m.core.SendEmail(email)).toMatchObject({ provider: "brevo" });
    expect(m.sent.map((s) => s.id)).toEqual(["brevo"]);
    expect(m.sent[0].headers["api-key"]).toBe("brevo_test");
    expect(m.sent[0].body).toEqual({ sender: { name: "McSween Transport", email: "no-reply@mcsweenstransport.com" }, to: [{ email: "pat@test.invalid" }], subject: "Hello", htmlContent: "<p>Hi</p>" });

    const full = mail({ answers: { resend: () => Response.json({ name: "daily_quota_exceeded", message: "You have reached your daily email sending quota." }, { status: 429 }) } });
    expect(await full.core.SendEmail(email)).toMatchObject({ provider: "brevo" });
    expect(full.returned).toEqual([{ p_provider: "resend", p_full: true }]);
    expect(full.counted).toEqual({ resend: 0, brevo: 1 });
    // Resend is then skipped for the rest of the day.
    await full.core.SendEmail(email);
    expect(full.sent.map((s) => s.id)).toEqual(["resend", "brevo", "brevo"]);
  });

  it("'too fast' or a server error moves this email on, but keeps the service for the next", async () => {
    const m = mail({ answers: { resend: (n) => (n === 1 ? Response.json({ name: "rate_limit_exceeded" }, { status: 429 }) : null), brevo: () => new Response("oops", { status: 500 }) } });
    expect(await m.core.SendEmail(email)).toMatchObject({ provider: "mailjet" });
    expect(m.returned).toEqual([{ p_provider: "resend", p_full: false }, { p_provider: "brevo", p_full: false }]);
    expect(await m.core.SendEmail(email)).toMatchObject({ provider: "resend" });
  });

  it("checks Mailjet's answer for each email, and sends plain text as text", async () => {
    const m = mail({ keys: { MAILJET_API_KEY: "mj_key", MAILJET_SECRET_KEY: "mj_secret" }, answers: { mailjet: (n) => (n === 1 ? Response.json({ Messages: [{ Status: "error", Errors: [{ ErrorMessage: "x" }] }] }) : null) } });
    await expect(m.core.SendEmail(email)).rejects.toMatchObject({ status: 502 });
    expect(m.returned).toEqual([{ p_provider: "mailjet", p_full: false }]);
    await m.core.SendEmail({ ...email, body: "Line one\nLine two" });
    expect(m.sent[1].headers.Authorization).toBe("Basic " + Buffer.from("mj_key:mj_secret").toString("base64"));
    expect(m.sent[1].body).toEqual({ Messages: [{ From: { Email: "no-reply@mcsweenstransport.com", Name: "McSween Transport" }, To: [{ Email: "pat@test.invalid" }], Subject: "Hello", TextPart: "Line one\nLine two" }] });
  });

  it("uses only the services that are set up, and says so when none is", async () => {
    const m = mail({ keys: { BREVO_API_KEY: "b", MAILJET_API_KEY: "only-half" } });
    expect(await m.core.SendEmail(email)).toMatchObject({ provider: "brevo" });
    const none = mail({ keys: {} });
    await expect(none.core.SendEmail(email)).rejects.toMatchObject({ status: 503 });
    expect(none.sent).toEqual([]);
  });

  it("fails only when every service is full or refuses", async () => {
    const m = mail({ counts: { resend: 95, brevo: 290, mailjet: 190 } });
    await expect(m.core.SendEmail(email)).rejects.toMatchObject({ status: 502, message: "The email could not be sent" });
    expect(m.sent).toEqual([]);
  });

  it("still sends when today's count can't be reached", async () => {
    const m = mail({ countDown: true });
    expect(await m.core.SendEmail(email)).toMatchObject({ provider: "resend" });
  });

  it("tells Admin today's count for each service", async () => {
    const m = mail({ keys: { RESEND_API_KEY: "r", BREVO_API_KEY: "b" }, counts: { resend: 40 } });
    expect(await m.core.EmailUsage()).toEqual({ known: true, services: [
      { id: "resend", label: "Resend", per_day: 100, safe_limit: 95, configured: true, sent: 40, full: false },
      { id: "brevo", label: "Brevo", per_day: 300, safe_limit: 290, configured: true, sent: 0, full: false },
      { id: "mailjet", label: "Mailjet", per_day: 200, safe_limit: 190, configured: false, sent: 0, full: false },
    ] });
  });
});
