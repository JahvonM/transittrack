import { describe, it, expect } from "vitest";
import { load, mock, request } from "../../../security-tests/helpers.js";
import { operatorOf } from "../../../base44/shared/operators.ts";

// Transport operators, step 4 (docs/operators.md): main admins add and run
// operators, look at one at a time, make admins for them, and pause them; an
// admin's new accounts belong to their operator from the start.

function setup(role = "main-admin", operator = "op-mcsween") {
  const sdk = mock(role);
  Object.assign(sdk.tables.User[0], { operator_id: operator });
  sdk.tables.TransportOperator = [
    { id: "op-mcsween", name: "McSween Transport", slug: "mcsween", status: "active", is_default: true, created_date: "2026-01-01" },
    { id: "op-b", name: "Island Shuttles", slug: "island-shuttles", status: "active", created_date: "2026-02-01" },
  ];
  sdk.tables.Company[0].operator_id = "op-mcsween";
  sdk.tables.Company[1].operator_id = "op-b";
  sdk.tables.Vehicle = [
    { id: "bus-a", company_id: "a", name: "Bus A", operator_id: "op-mcsween" },
    { id: "bus-b", company_id: "b", name: "Bus B", operator_id: "op-b" },
  ];
  sdk.tables.User.push(
    { id: "admin-b", role: "admin", email: "b@test.invalid", full_name: "Ben B", operator_id: "op-b" },
    { id: "rider", role: "staff", email: "Rider@Test.invalid", full_name: "Rae Rider", operator_id: "op-mcsween" },
  );
  sdk.tables.AuditLog = [];
  return sdk;
}
const call = async (name, sdk, body) => {
  const r = await load(name, sdk).default(request(body));
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
// The owner's removal code, which looking at another operator asks for.
const CODE = "harbour-blue-77";
async function withCode(sdk) {
  sdk.tables.OwnerCode = [];
  sdk.tables.VerificationAttempt = [];
  expect((await call("operators", sdk, { action: "set_code", code: CODE })).status).toBe(200);
  return sdk;
}
const asUser = (sdk, id) => {
  const i = sdk.tables.User.findIndex((u) => u.id === id);
  const [row] = sdk.tables.User.splice(i, 1);
  sdk.tables.User.unshift(row);
};

describe("Admin → Transport operators", () => {
  it("is for main admins only; anyone signed in learns their own operator's name and logo", async () => {
    const sdk = setup("admin", "op-b");
    expect((await call("operators", sdk, { action: "list" })).status).toBe(403);
    expect((await call("operators", sdk, { action: "create", name: "Mine" })).status).toBe(403);
    expect((await call("operators", sdk, { action: "switch", operator_id: "op-mcsween" })).status).toBe(403);
    const current = await call("operators", sdk, { action: "current" });
    expect(current.body).toMatchObject({ operator: { id: "op-b", name: "Island Shuttles" }, main_admin: false });
    expect(current.body.operators).toBeUndefined();
  });

  it("lists every operator with its admins, companies and buses", async () => {
    const res = await call("operators", setup(), { action: "list" });
    expect(res.status).toBe(200);
    expect(res.body.operators.map((o) => [o.id, o.admins, o.companies, o.buses])).toEqual([
      ["op-mcsween", 1, 1, 1],
      ["op-b", 1, 1, 1],
    ]);
  });

  it("adds an operator with a unique name and short name", async () => {
    const sdk = setup();
    expect((await call("operators", sdk, { action: "create", name: " " })).status).toBe(400);
    expect((await call("operators", sdk, { action: "create", name: "island shuttles" })).status).toBe(409);
    expect((await call("operators", sdk, { action: "create", name: "Isle Tours", logo_url: "http://plain.example/logo.png" })).status).toBe(400);
    const res = await call("operators", sdk, { action: "create", name: "Isle Tours", logo_url: "https://cdn.example/logo.png" });
    expect(res.body.operator).toMatchObject({ name: "Isle Tours", slug: "isle-tours", status: "active", is_default: false, logo_url: "https://cdn.example/logo.png" });
    expect(sdk.tables.AuditLog.at(-1).summary).toContain("Added transport operator: Isle Tours");
  });

  it("renames and pauses an operator, but never McSween Transport", async () => {
    const sdk = setup();
    expect((await call("operators", sdk, { action: "update", operator_id: "op-mcsween", status: "suspended" })).status).toBe(409);
    const res = await call("operators", sdk, { action: "update", operator_id: "op-b", name: "Island Shuttles Ltd", status: "suspended" });
    expect(res.body.operator).toMatchObject({ name: "Island Shuttles Ltd", status: "suspended" });
  });

  it("makes an existing account an admin of an operator, never a main admin's", async () => {
    const sdk = setup();
    expect((await call("operators", sdk, { action: "make_admin", operator_id: "op-b", email: "nobody@test.invalid" })).status).toBe(404);
    expect((await call("operators", sdk, { action: "make_admin", operator_id: "op-b", email: "caller@test.invalid" })).status).toBe(409);
    const res = await call("operators", sdk, { action: "make_admin", operator_id: "op-b", email: "rider@test.invalid" });
    expect(res.status).toBe(200);
    expect(sdk.tables.User.find((u) => u.id === "rider")).toMatchObject({ role: "admin", operator_id: "op-b" });
  });
});

describe("a main admin looks at another operator", () => {
  it("works in that operator until they switch back; their own account stays McSween's", async () => {
    const sdk = await withCode(setup());
    expect((await call("operators", sdk, { action: "switch", operator_id: "op-nope", code: CODE })).status).toBe(404);
    // Without the removal code, or with a wrong one, nothing changes.
    expect(await call("operators", sdk, { action: "switch", operator_id: "op-b" })).toMatchObject({ status: 403, body: { error: "That removal code is wrong" } });
    expect((await call("operators", sdk, { action: "switch", operator_id: "op-b", code: "not-the-code" })).status).toBe(403);
    expect(sdk.tables.User[0].viewing_operator_id).toBeUndefined();
    expect((await call("operators", sdk, { action: "switch", operator_id: "op-b", code: CODE })).body).toMatchObject({ ok: true, viewing: "op-b" });
    expect(sdk.tables.User[0]).toMatchObject({ operator_id: "op-mcsween", viewing_operator_id: "op-b" });
    const list = await call("entityAccess", sdk, { entity: "Vehicle", operation: "list" });
    expect(list.body.result.map((v) => v.id)).toEqual(["bus-b"]);
    // What they add is that operator's.
    const made = await call("entityAccess", sdk, { entity: "Part", operation: "create", data: { part_name: "Filter" } });
    expect(sdk.tables.Part.find((p) => p.id === made.body.result.id).operator_id).toBe("op-b");
    const current = await call("operators", sdk, { action: "current" });
    expect(current.body).toMatchObject({ operator: { id: "op-b" }, viewing: "op-b", home: "op-mcsween" });
    // Back to their own needs no code.
    expect((await call("operators", sdk, { action: "switch", operator_id: "" })).status).toBe(200);
    expect(sdk.tables.User[0].viewing_operator_id).toBeNull();
    expect((await call("entityAccess", sdk, { entity: "Vehicle", operation: "list" })).body.result.map((v) => v.id)).toEqual(["bus-a"]);
    expect(JSON.stringify(sdk.tables.AuditLog)).not.toContain(CODE);
  });

  it("asks for the code on every move to another operator, and to set one first if there is none", async () => {
    const sdk = setup();
    sdk.tables.OwnerCode = [];
    sdk.tables.VerificationAttempt = [];
    sdk.tables.TransportOperator.push({ id: "op-c", name: "Coast Cabs", slug: "coast-cabs", status: "active", created_date: "2026-03-01" });
    expect(await call("operators", sdk, { action: "switch", operator_id: "op-b", code: CODE })).toMatchObject({ status: 409, body: { error: "Set your removal code first (Transport operators → Removal code)" } });
    await withCode(sdk);
    expect((await call("operators", sdk, { action: "switch", operator_id: "op-b", code: CODE })).status).toBe(200);
    // From one operator straight to another asks again.
    expect((await call("operators", sdk, { action: "switch", operator_id: "op-c" })).status).toBe(403);
    expect(sdk.tables.User[0].viewing_operator_id).toBe("op-b");
    expect((await call("operators", sdk, { action: "switch", operator_id: "op-c", code: CODE })).body).toMatchObject({ ok: true, viewing: "op-c" });
    // Their own operator by its id counts as going back.
    expect((await call("operators", sdk, { action: "switch", operator_id: "op-mcsween" })).body).toMatchObject({ ok: true, viewing: "" });
  });

  it("only a main admin's switch counts", () => {
    expect(operatorOf({ role: "admin", platform_owner: true, operator_id: "op-mcsween", viewing_operator_id: "op-b" })).toBe("op-b");
    expect(operatorOf({ role: "admin", operator_id: "op-mcsween", viewing_operator_id: "op-b" })).toBe("op-mcsween");
    expect(operatorOf({ role: "admin", platform_owner: true, disabled: true, operator_id: "op-mcsween", viewing_operator_id: "op-b" })).toBe("op-mcsween");
  });

  it("the app can never set the switch itself", async () => {
    const sdk = setup();
    const res = await call("entityAccess", sdk, { entity: "User", operation: "update", id: "caller", data: { viewing_operator_id: "op-b" } });
    expect(res.status).toBe(400);
    expect(sdk.tables.User[0].viewing_operator_id).toBeUndefined();
  });
});

describe("a paused operator", () => {
  it("its admins can't use the office screens, but still load their account; main admins carry on", async () => {
    const sdk = setup("admin", "op-b");
    sdk.tables.TransportOperator[1].status = "suspended";
    const list = await call("entityAccess", sdk, { entity: "Vehicle", operation: "list" });
    expect(list).toMatchObject({ status: 403, body: { error: "Your transport operator's account is paused. Contact McSween Transport." } });
    expect((await call("entityAccess", sdk, { entity: "User", operation: "get", id: "me" })).status).toBe(200);
    const boss = await withCode(setup());
    boss.tables.TransportOperator[1].status = "suspended";
    await call("operators", boss, { action: "switch", operator_id: "op-b", code: CODE });
    expect((await call("entityAccess", boss, { entity: "Vehicle", operation: "list" })).status).toBe(200);
  });
});

describe("Users → Create account", () => {
  // Supabase's sign-in admin API, and the app account its new sign-in makes.
  function signInApi(sdk) {
    const calls = [];
    sdk.testSecrets = { SUPABASE_URL: "https://unit-test.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "test-key-not-real" };
    sdk.atomicFetch = async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(init.body) : null });
      if (String(url).endsWith("/auth/v1/admin/users") && init.method === "POST") {
        const body = JSON.parse(init.body);
        const authId = "auth-" + calls.length;
        sdk.tables.User.push({ id: "new-user-" + calls.length, auth_user_id: authId, email: body.email, role: "user", operator_id: "op-mcsween" });
        return new Response(JSON.stringify({ id: authId }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    };
    return calls;
  }

  it("the new account belongs to the admin's operator, with its role, and gets its email code", async () => {
    const sdk = setup("admin", "op-b");
    asUser(sdk, "admin-b");
    const calls = signInApi(sdk);
    const res = await call("accessRoles", sdk, { action: "create_account", email: "New.Driver@test.invalid", password: "long-enough-1", full_name: "Nia New", role: "mechanic" });
    expect(res.status).toBe(200);
    const made = sdk.tables.User.find((u) => u.id === res.body.user_id);
    expect(made).toMatchObject({ operator_id: "op-b", role: "mechanic", full_name: "Nia New" });
    expect(calls.find((c) => c.url.endsWith("/auth/v1/admin/users")).body).toMatchObject({ email: "new.driver@test.invalid", email_confirm: false });
    expect(calls.some((c) => c.url.endsWith("/auth/v1/resend"))).toBe(true);
    expect(JSON.stringify(sdk.tables.AuditLog)).not.toContain("long-enough-1");
  });

  it("a main admin looking at another operator makes that operator's account", async () => {
    const sdk = await withCode(setup());
    signInApi(sdk);
    await call("operators", sdk, { action: "switch", operator_id: "op-b", code: CODE });
    const res = await call("accessRoles", sdk, { action: "create_account", email: "first.admin@test.invalid", password: "long-enough-1", role: "admin" });
    expect(sdk.tables.User.find((u) => u.id === res.body.user_id)).toMatchObject({ operator_id: "op-b", role: "admin" });
  });

  it("one email is one account across every operator; passwords follow the sign-up rules", async () => {
    const sdk = setup("admin", "op-b");
    asUser(sdk, "admin-b");
    const calls = signInApi(sdk);
    expect((await call("accessRoles", sdk, { action: "create_account", email: "rider@test.invalid", password: "long-enough-1", role: "staff" })).status).toBe(409);
    expect((await call("accessRoles", sdk, { action: "create_account", email: "x@test.invalid", password: "short", role: "staff" })).status).toBe(400);
    expect((await call("accessRoles", sdk, { action: "create_account", email: "x@test.invalid", password: "long-enough-1", role: "owner" })).status).toBe(400);
    expect((await call("accessRoles", sdk, { action: "create_account", email: "x@test.invalid", password: "long-enough-1", role: "company", company_id: "a" })).status).toBe(404);
    expect(calls).toEqual([]);
  });

  it("is for admins only", async () => {
    const sdk = setup("staff", "op-b");
    signInApi(sdk);
    expect((await call("accessRoles", sdk, { action: "create_account", email: "x@test.invalid", password: "long-enough-1", role: "staff" })).status).toBe(403);
  });
});

describe("an operator's own look and dashboard", () => {
  it("lets an admin set their operator's colour, picture and office layout, seen by its people", async () => {
    const sdk = setup("admin", "op-b");
    const saved = await call("operators", sdk, { action: "save_look", accent_color: "#1F8A70", banner_url: "https://files.test/beach.webp",
      dashboard: { sections: [{ id: "runs" }, { id: "map", wide: true }, { id: "made-up" }, { id: "runs" }], links: ["trips", "nope"] } });
    expect(saved.status).toBe(200);
    expect(saved.body.operator).toMatchObject({ accent_color: "#1f8a70", banner_url: "https://files.test/beach.webp" });
    const row = sdk.tables.TransportOperator.find((o) => o.id === "op-b");
    expect(row.dashboard.sections.slice(0, 2)).toEqual([{ id: "runs", hidden: false, wide: false }, { id: "map", hidden: false, wide: true }]);
    expect(row.dashboard.sections.map((s) => s.id)).not.toContain("made-up");
    expect(row.dashboard.links).toEqual(["trips"]);
    expect(sdk.tables.TransportOperator.find((o) => o.id === "op-mcsween").accent_color).toBeUndefined();
    expect(sdk.tables.AuditLog.at(-1).summary).toMatch(/colour, dashboard picture, dashboard layout/);
  });

  it("saves the operator's own fields for jobs and passengers, and its admins see them", async () => {
    const sdk = setup("admin", "op-b");
    expect((await call("operators", sdk, { action: "save_fields", fields: [{ label: "", type: "text", place: "job" }] })).status).toBe(400);
    const saved = await call("operators", sdk, { action: "save_fields", fields: [{ label: "Room number", type: "text", place: "passenger", required: true }, { label: "Size", type: "list", place: "job", options: ["S", "L"] }] });
    expect(saved.body.custom_fields.map((f) => f.id)).toEqual(["room_number", "size"]);
    expect(sdk.tables.TransportOperator.find((o) => o.id === "op-b").custom_fields).toEqual(saved.body.custom_fields);
    expect((await call("operators", sdk, { action: "current" })).body.custom_fields).toEqual(saved.body.custom_fields);
    expect(sdk.tables.AuditLog.at(-1).summary).toMatch(/custom fields: Room number, Size/);
    asUser(sdk, "rider");
    expect((await call("operators", sdk, { action: "save_fields", fields: [] })).status).toBe(403);
  });

  it("saves a one-line email footer for the operator's emails", async () => {
    const sdk = setup("admin", "op-b");
    const saved = await call("operators", sdk, { action: "save_look", email_footer: "  Office <b>473</b>\n444 0000 " });
    expect(saved.body.operator.email_footer).toBe("Office  b 473 /b  444 0000".replace(/\s+/g, " "));
    expect(sdk.tables.AuditLog.at(-1).summary).toMatch(/email footer/);
  });

  it("refuses bad colours and pictures, and anyone who isn't an admin", async () => {
    const sdk = setup("admin", "op-b");
    expect((await call("operators", sdk, { action: "save_look", accent_color: "red" })).status).toBe(400);
    expect((await call("operators", sdk, { action: "save_look", banner_url: "javascript:alert(1)" })).status).toBe(400);
    expect((await call("operators", sdk, { action: "save_look", banner_url: "http://files.test/x.png" })).status).toBe(400);
    asUser(sdk, "rider");
    expect((await call("operators", sdk, { action: "save_look", accent_color: "#000000" })).status).toBe(403);
    expect((await call("operators", sdk, { action: "save_my_dashboard", dashboard: { sections: [] } })).status).toBe(403);
  });

  it("sets a whole-app theme for everyone in the operator, and takes it off again", async () => {
    const sdk = setup("admin", "op-b");
    const saved = await call("operators", sdk, { action: "save_look", app_theme: "Sand", accent_color: "#0E7490" });
    expect(saved.body.operator).toMatchObject({ app_theme: "sand", accent_color: "#0e7490" });
    expect(sdk.tables.AuditLog.at(-1).summary).toMatch(/colour, theme/);
    // Everyone in the operator learns it, a passenger included.
    asUser(sdk, "admin-b");
    sdk.tables.User.push({ id: "rider-b", role: "passenger", email: "rb@test.invalid", operator_id: "op-b" });
    asUser(sdk, "rider-b");
    expect((await call("operators", sdk, { action: "current" })).body.operator).toMatchObject({ app_theme: "sand", accent_color: "#0e7490" });
    asUser(sdk, "admin-b");
    expect((await call("operators", sdk, { action: "save_look", app_theme: "neon" })).status).toBe(400);
    expect((await call("operators", sdk, { action: "save_look", app_theme: "" })).body.operator.app_theme).toBe("");
  });

  it("a main admin gives a new operator its own theme and colour, and changes them later", async () => {
    const sdk = setup();
    const made = await call("operators", sdk, { action: "create", name: "Coast Cabs", app_theme: "midnight", accent_color: "#EA580C" });
    expect(made.status).toBe(200);
    const row = sdk.tables.TransportOperator.find((o) => o.name === "Coast Cabs");
    expect(row).toMatchObject({ app_theme: "midnight", accent_color: "#ea580c" });
    expect(made.body.operator).toMatchObject({ app_theme: "midnight", accent_color: "#ea580c" });
    expect((await call("operators", sdk, { action: "create", name: "Bad Theme", app_theme: "rainbow" })).status).toBe(400);
    expect(sdk.tables.TransportOperator.some((o) => o.name === "Bad Theme")).toBe(false);
    const changed = await call("operators", sdk, { action: "update", operator_id: row.id, app_theme: "daylight", accent_color: "" });
    expect(changed.body.operator).toMatchObject({ app_theme: "daylight", accent_color: "" });
    expect(sdk.tables.AuditLog.at(-1).summary).toMatch(/colour, theme/);
    // McSween Transport's own theme too.
    expect((await call("operators", sdk, { action: "update", operator_id: "op-mcsween", app_theme: "sea" })).status).toBe(200);
  });

  it("keeps each admin's own layout, and goes back to the office's", async () => {
    const sdk = setup("admin", "op-b");
    const mine = await call("operators", sdk, { action: "save_my_dashboard", dashboard: { sections: [{ id: "incidents" }, { id: "map", hidden: true }] } });
    expect(mine.body.my_dashboard.sections.slice(0, 2)).toEqual([{ id: "incidents", hidden: false, wide: false }, { id: "map", hidden: true, wide: false }]);
    const current = await call("operators", sdk, { action: "current" });
    expect(current.body.my_dashboard.sections[0].id).toBe("incidents");
    expect(current.body.can_edit_look).toBe(true);
    await call("operators", sdk, { action: "save_my_dashboard", dashboard: null });
    expect((await call("operators", sdk, { action: "current" })).body.my_dashboard).toBeNull();
    // A staff member gets the colour and picture, never anyone's layout.
    await call("operators", sdk, { action: "save_look", accent_color: "#2563eb" });
    asUser(sdk, "rider");
    sdk.tables.User[0].operator_id = "op-b";
    const theirs = await call("operators", sdk, { action: "current" });
    expect(theirs.body.operator.accent_color).toBe("#2563eb");
    expect(theirs.body.my_dashboard).toBeUndefined();
  });

  it("keeps a person's own picture to themselves", async () => {
    const sdk = setup("admin", "op-b");
    await call("operators", sdk, { action: "save_look", banner_url: "https://files.test/office.webp" });
    const saved = await call("operators", sdk, { action: "save_my_picture", banner_url: "https://files.test/mine.webp" });
    expect(saved.status).toBe(200);
    expect(sdk.tables.TransportOperator.find((o) => o.id === "op-b").banner_url).toBe("https://files.test/office.webp");
    const current = await call("operators", sdk, { action: "current" });
    expect(current.body).toMatchObject({ my_banner: "https://files.test/mine.webp", operator: { banner_url: "https://files.test/office.webp" } });
    expect((await call("operators", sdk, { action: "save_my_picture", banner_url: "javascript:alert(1)" })).status).toBe(400);
    // Someone else in the office sees the office's picture, not this one.
    asUser(sdk, "rider");
    sdk.tables.User[0].operator_id = "op-b";
    const theirs = await call("operators", sdk, { action: "current" });
    expect(theirs.body).toMatchObject({ my_banner: "", operator: { banner_url: "https://files.test/office.webp" } });
  });
});
