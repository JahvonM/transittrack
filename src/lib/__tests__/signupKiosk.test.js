import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { load, mock, request } from "../../../security-tests/helpers.js";

// Sign-up day iPads: connected by QR from the admin's PC, staff sign up on
// them, the admin sees typing live and decides what they show.
const sha = (v) => createHash("sha256").update(v).digest("hex");
const TOKEN = "a".repeat(64);
const SECRETS = { SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_synthetic-test-key-never-real", TT_DURABLE_WRITES_ENABLED: "true", TT_ATOMIC_STORE_URL: "https://example.supabase.co", TT_ATOMIC_SERVICE_ROLE_KEY: "sb_secret_synthetic-test-key-never-real" };

function setup(role = "admin") {
  const sdk = mock(role);
  sdk.testSecrets = SECRETS;
  sdk.sent = [];
  // Supabase admin API: making a sign-in also makes its app account (the database does that).
  sdk.atomicFetch = async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : {};
    sdk.sent.push({ url: String(url), body });
    if (String(url).endsWith("/auth/v1/admin/users")) {
      if (sdk.tables.User.some((u) => u.email === body.email)) return Response.json({ msg: "exists" }, { status: 422 });
      sdk.tables.User.push({ id: "new-" + sdk.tables.User.length, email: body.email, role: "user", auth_user_id: "auth-new" });
      return Response.json({ id: "auth-new" });
    }
    if (String(url).endsWith("/auth/v1/admin/generate_link")) return Response.json({ hashed_token: "hashed-sign-in" });
    if (String(url).includes("rpc/tt_reserve_attempt")) return Response.json(sdk.reserveOk !== false);
    throw new Error("unexpected " + url);
  };
  Object.assign(sdk.tables, { KioskDevice: [], DeviceCredential: [], VerificationGrant: [], AuditLog: [], CompanyMembership: sdk.tables.CompanyMembership || [] });
  // A sign-up day running at hotel a: the iPads only sign people up during one.
  sdk.tables.SignupDay = [{ id: "day-a", company_id: "a", name: "December sign-up", active: true, started_at: "2026-12-01T08:00:00Z" }];
  sdk.tables.SignupDayPerson = [];
  return sdk;
}
const call = async (sdk, body) => { const r = await load("signupKiosk", sdk).default(request(body)); return { status: r.status, body: await r.json() }; };
// An iPad that scanned the admin's QR (pairKioskDevice made its key).
function pairedIpad(sdk, id = "ipad-1", company = "a") {
  sdk.tables.KioskDevice.push({ id, kiosk_type: "signup", label: "Sign-up iPad 1", company_id: company, status: "active", paired: true, pairing_code: "PAIRCODE1234" });
  sdk.tables.DeviceCredential.push({ id: "cred-" + id, device_id: id, kiosk_type: "signup", company_id: company, vehicle_id: "", token_hash: sha(TOKEN), pairing_code_hash: sha("PAIRCODE1234"), expires_at: "2099-01-01T00:00:00Z", issued_at: new Date(Date.now() - 3600_000).toISOString() });
  return { device_id: id, device_token: TOKEN };
}

describe("connecting a sign-up iPad", () => {
  it("a main admin makes a 15-minute pairing code for the hotel's iPad", async () => {
    const sdk = setup("main-admin");
    const res = await call(sdk, { action: "pair_start", company_id: "a" });
    expect(res.status).toBe(200);
    expect(res.body.pairing_code).toMatch(/^[A-Z0-9]{12}$/);
    expect(sdk.tables.KioskDevice[0]).toMatchObject({ kiosk_type: "signup", company_id: "a", paired: false, label: "Sign-up iPad 1" });
    expect(Date.parse(res.body.expires_at) - Date.now()).toBeLessThanOrEqual(15 * 60_000);
  });
  // Connecting iPads is a main admin's (shared/mainAdmin.ts).
  it.each(["staff", "driver", "mechanic", "company", "admin"])("a %s cannot", async (role) => {
    expect((await call(setup(role), { action: "pair_start", company_id: "a" })).status).toBe(403);
  });
  it("an iPad without its key gets nothing", async () => {
    const sdk = setup();
    pairedIpad(sdk);
    expect((await call(sdk, { action: "state", device_id: "ipad-1", device_token: "b".repeat(64) })).status).toBe(401);
    expect((await call(sdk, { action: "register", device_id: "ipad-1", device_token: "nope", name: "X", email: "x@test.invalid" })).status).toBe(401);
  });
});

describe("the admin decides what the iPads show", () => {
  it("shows the company code only while the admin puts it on screen", async () => {
    const sdk = setup();
    const ipad = pairedIpad(sdk);
    expect((await call(sdk, { action: "state", ...ipad })).body.screen.company_code).toBeUndefined();
    expect((await call(sdk, { action: "screen", device_id: "ipad-1", screen: { kind: "company_code" } })).status).toBe(200);
    expect((await call(sdk, { action: "state", ...ipad })).body.screen).toMatchObject({ kind: "company_code", company_code: "JOIN12345678" });
    await call(sdk, { action: "screen", device_id: "ipad-1", screen: { kind: "message", text: "Please see the desk" } });
    expect((await call(sdk, { action: "state", ...ipad })).body.screen).toMatchObject({ kind: "message", text: "Please see the desk" });
    expect((await call(sdk, { action: "screen", device_id: "ipad-1", screen: { kind: "javascript" } })).status).toBe(400);
  });
  it("sees what is typed, live", async () => {
    const sdk = setup();
    const ipad = pairedIpad(sdk);
    await call(sdk, { action: "live", ...ipad, step: "details", draft: { name: "Ana Jo", email: "ana@" } });
    const list = await call(sdk, { action: "list", company_id: "a" });
    expect(list.body.kiosks[0]).toMatchObject({ id: "ipad-1", online: true, live: { step: "details", help: false, draft: { name: "Ana Jo", email: "ana@" } } });
    // Call the desk: only a real true counts.
    await call(sdk, { action: "live", ...ipad, step: "details", help: true, draft: {} });
    expect((await call(sdk, { action: "list", company_id: "a" })).body.kiosks[0].live.help).toBe(true);
    await call(sdk, { action: "live", ...ipad, step: "details", help: "yes", draft: {} });
    expect((await call(sdk, { action: "list", company_id: "a" })).body.kiosks[0].live.help).toBe(false);
  });
  it("only a main admin can disconnect an iPad; any admin still runs it", async () => {
    const other = setup("admin");
    const otherIpad = pairedIpad(other);
    expect((await call(other, { action: "remove", device_id: "ipad-1" })).status).toBe(403);
    expect((await call(other, { action: "state", ...otherIpad })).status).toBe(200);
    expect((await call(other, { action: "screen", device_id: "ipad-1", screen: { kind: "lock" } })).status).toBe(200);
    expect((await call(other, { action: "list", company_id: "a" })).body.kiosks).toHaveLength(1);
    const sdk = setup("main-admin");
    const ipad = pairedIpad(sdk);
    await call(sdk, { action: "remove", device_id: "ipad-1" });
    expect((await call(sdk, { action: "state", ...ipad })).status).toBe(401);
  });
});

describe("signing up on the iPad", () => {
  it("adds them to the hotel's list, makes their account, joins the company and gives both codes", async () => {
    const sdk = setup();
    sdk.tables.SignupDay = [{ id: "day-a", company_id: "a", name: "December sign-up", active: true }];
    sdk.tables.SignupDayPerson = [];
    const ipad = pairedIpad(sdk);
    const res = await call(sdk, { action: "register", ...ipad, name: "Ana Joseph", email: "Ana@Test.invalid", phone: "555" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ person_ref: "email:ana@test.invalid", company_code: "JOIN12345678" });
    expect(res.body.sign_in_code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(sdk.tables.Contact.find((c) => c.email === "ana@test.invalid")).toMatchObject({ name: "Ana Joseph", company_id: "a", type: "staff" });
    expect(sdk.tables.SignupDayPerson).toMatchObject([
      { company_id: "a", signup_day_id: "day-a", person_ref: "email:ana@test.invalid", person_name: "Ana Joseph" },
    ]);
    const account = sdk.tables.User.find((u) => u.email === "ana@test.invalid");
    expect(account).toMatchObject({ role: "staff", full_name: "Ana Joseph" });
    expect(sdk.tables.CompanyMembership).toContainEqual(expect.objectContaining({ user_id: account.id, company_id: "a", scope: "passenger", active: true }));
    // The code is kept only as a hash.
    expect(JSON.stringify(sdk.tables.VerificationGrant)).not.toContain(res.body.sign_in_code.replace("-", ""));

    // Their pickup spot goes on their list entry and their new account.
    expect((await call(sdk, { action: "pickup", ...ipad, person_ref: res.body.person_ref, pickup_name: "Coast stop", pickup_lat: 17.3, pickup_lng: -62.79 })).status).toBe(200);
    expect(account).toMatchObject({ pickup_name: "Coast stop", pickup_lat: 17.3 });

    // On their phone: the code signs them in, once.
    const redeem = await call(sdk, { action: "redeem", code: res.body.sign_in_code.toLowerCase().replace("-", " ") });
    expect(redeem).toMatchObject({ status: 200, body: { token_hash: "hashed-sign-in" } });
    expect(sdk.sent.at(-1)).toMatchObject({ body: { type: "magiclink", email: "ana@test.invalid" } });
    expect((await call(sdk, { action: "redeem", code: res.body.sign_in_code })).status).toBe(404);
  });

  it("never gives a code for an email that already has an account", async () => {
    const sdk = setup();
    const ipad = pairedIpad(sdk);
    const res = await call(sdk, { action: "register", ...ipad, name: "Someone", email: "caller@test.invalid" });
    expect(res.body).toMatchObject({ existing: true });
    expect(res.body.sign_in_code).toBeUndefined();
    expect(sdk.tables.VerificationGrant).toHaveLength(0);
    expect(sdk.tables.User.find((u) => u.email === "caller@test.invalid").full_name).not.toBe("Someone");
  });

  it("refuses made-up and expired codes", async () => {
    const sdk = setup();
    const ipad = pairedIpad(sdk);
    const { sign_in_code } = (await call(sdk, { action: "register", ...ipad, name: "Ben", email: "ben@test.invalid" })).body;
    expect((await call(sdk, { action: "redeem", code: "ZZZZ-ZZZZ" })).status).toBe(404);
    sdk.tables.VerificationGrant[0].expires_at = "2020-01-01T00:00:00Z";
    expect((await call(sdk, { action: "redeem", code: sign_in_code })).status).toBe(410);
  });

  it("asks for a name and a real email", async () => {
    const sdk = setup();
    const ipad = pairedIpad(sdk);
    expect((await call(sdk, { action: "register", ...ipad, name: "", email: "a@test.invalid" })).status).toBe(400);
    expect((await call(sdk, { action: "register", ...ipad, name: "A", email: "not-an-email" })).status).toBe(400);
  });
});

describe("videos the iPads play when nobody is using them", () => {
  const URI = "storage://private/uploads/2026-11/0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0.mp4";
  const withSigning = (sdk) => {
    sdk.asServiceRole.integrations.Core.CreateFileSignedUrl = async ({ file_uri }) => ({ signed_url: "https://example.supabase.co/signed/" + file_uri.split("/").pop() });
    return sdk;
  };
  it("an admin adds and removes the hotel's videos, and the iPads get links to play them", async () => {
    const sdk = withSigning(setup());
    const ipad = pairedIpad(sdk);
    const added = await call(sdk, { action: "video_add", company_id: "a", file_uri: URI, name: "Welcome" });
    expect(added.status).toBe(200);
    expect(added.body.videos).toEqual([expect.objectContaining({ uri: URI, name: "Welcome", url: expect.stringContaining("/signed/") })]);
    const state = await call(sdk, { action: "state", ...ipad, with_videos: true });
    expect(state.body.videos).toHaveLength(1);
    expect(state.body.videos_at).toBeTruthy();
    // Without asking, the iPad gets only whether they changed.
    expect((await call(sdk, { action: "state", ...ipad })).body.videos).toBeUndefined();
    await call(sdk, { action: "video_remove", company_id: "a", uri: URI });
    expect((await call(sdk, { action: "state", ...ipad, with_videos: true })).body.videos).toEqual([]);
  });
  it("takes the signed link the upload actually replies with, and removes by it too", async () => {
    // Replies turn storage://private/... into a signed link (base44-compat), so
    // that is what the browser has in hand.
    const sdk = withSigning(setup());
    const path = URI.replace("storage://private/", "");
    const signed = `https://example.supabase.co/storage/v1/object/sign/private/${path}?token=abc.def.ghi`;
    const added = await call(sdk, { action: "video_add", company_id: "a", file_uri: signed, name: "Welcome" });
    expect(added.status).toBe(200);
    expect(sdk.tables.Company.find((c) => c.id === "a").signup_videos).toEqual([expect.objectContaining({ uri: URI })]);
    // Another project's link, or a link to the wrong area, is refused.
    for (const bad of [signed.replace("example.supabase.co", "evil.example"), signed.replace("/sign/private/", "/sign/public/")]) {
      expect((await call(sdk, { action: "video_add", company_id: "a", file_uri: bad })).status).toBe(400);
    }
    await call(sdk, { action: "video_remove", company_id: "a", uri: signed });
    expect(sdk.tables.Company.find((c) => c.id === "a").signup_videos).toEqual([]);
  });
  it("takes only videos uploaded through the app, at most ten", async () => {
    const sdk = withSigning(setup());
    for (const bad of ["https://example.com/video.mp4", "storage://private/uploads/2026-11/x.exe", "storage://public/uploads/2026-11/0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0.mp4"]) {
      expect((await call(sdk, { action: "video_add", company_id: "a", file_uri: bad })).status).toBe(400);
    }
    sdk.tables.Company.find((c) => c.id === "a").signup_videos = Array.from({ length: 10 }, (_, i) => ({ uri: URI.replace("0b1c", "0b1" + i), name: "V" + i }));
    expect((await call(sdk, { action: "video_add", company_id: "a", file_uri: URI })).status).toBe(400);
  });
  it.each(["staff", "driver"])("a %s cannot change them", async (role) => {
    expect((await call(withSigning(setup(role)), { action: "video_add", company_id: "a", file_uri: URI })).status).toBe(403);
  });
});

describe("helping people type on the iPad", async () => {
  const { emailHelp, looksLikeEmail, signInLink, codeFromHash } = await import("@/lib/signupKiosk");
  it("finishes the email ending and catches slips", () => {
    expect(emailHelp("ana@g").endings).toEqual(["ana@gmail.com"]);
    expect(emailHelp("ana@").endings).toHaveLength(5);
    expect(emailHelp("ana@gmial.com")).toEqual({ endings: [], fix: "ana@gmail.com" });
    expect(emailHelp("ana@work.org")).toEqual({ endings: [], fix: "" });
    expect(emailHelp("ana")).toEqual({ endings: [], fix: "" });
    expect(emailHelp("a@b@c")).toEqual({ endings: [], fix: "" });
    expect(looksLikeEmail("ana@gmail.com")).toBe(true);
    expect(looksLikeEmail("ana@gmail")).toBe(false);
  });
  it("puts the sign-in code in the QR link's #fragment, and reads it back", () => {
    const link = signInLink("https://app.test", "K7QM-4P2X");
    expect(link).toBe("https://app.test/login#kiosk_code=K7QM-4P2X");
    expect(codeFromHash(new URL(link).hash)).toBe("K7QM-4P2X");
    expect(codeFromHash("#kiosk_code=k7qm4p2x")).toBe("K7QM4P2X");
    expect(codeFromHash("#kiosk_code=<script>")).toBe("");
    expect(codeFromHash("")).toBe("");
  });
});

describe("the Sign-up day list follows the iPads", async () => {
  const { typingNow, justSignedUp } = await import("@/lib/signupKiosk");
  const k = (step, name = "Ana Jo", extra = {}) => ({ id: "ipad-1", label: "iPad 1", paired: true, online: true, live: { step, draft: { name, email: "Ana@Test.invalid" } }, ...extra });
  it("lists who is signing up now", () => {
    expect(typingNow([k("details")])).toEqual([{ id: "ipad-1", label: "iPad 1", step: "details", name: "Ana Jo", email: "ana@test.invalid" }]);
    expect(typingNow([k("welcome"), k("details", " "), k("details", "Ana", { online: false }), k("done")])).toEqual([]);
  });
  it("says who just finished their details, once", () => {
    expect(justSignedUp([k("details")], [k("codes")]).map((w) => w.name)).toEqual(["Ana Jo"]);
    expect(justSignedUp([k("codes")], [k("pickup")])).toEqual([]);
    expect(justSignedUp([], [k("codes")])).toEqual([]);
  });
});

describe("the hotel's rules for its sign-up iPads", () => {
  const JPEG = "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString("base64");
  const withUploads = (sdk) => { sdk.asServiceRole.integrations.Core.UploadPublicFile = async () => ({ file_url: "https://files.test/face.jpg" }); return sdk; };

  it("only signs people up while a sign-up day is running", async () => {
    const sdk = setup();
    sdk.tables.SignupDay = [{ id: "day-old", company_id: "a", active: false, ended_at: "2026-12-01T18:00:00Z" }];
    const ipad = pairedIpad(sdk);
    expect((await call(sdk, { action: "state", ...ipad })).body.open).toBe(false);
    const res = await call(sdk, { action: "register", ...ipad, name: "Ana Joseph", email: "ana@test.invalid" });
    expect(res).toMatchObject({ status: 409, body: { code: "DAY_CLOSED" } });
    expect(sdk.tables.Contact.some((c) => c.email === "ana@test.invalid")).toBe(false);
    expect((await call(sdk, { action: "list", company_id: "a" })).body.open).toBe(false);
  });

  it("stops an iPad after too many sign-ups in an hour", async () => {
    const sdk = setup();
    const ipad = pairedIpad(sdk);
    sdk.reserveOk = false;
    expect((await call(sdk, { action: "register", ...ipad, name: "Ana Joseph", email: "ana@test.invalid" }))).toMatchObject({ status: 429, body: { code: "TOO_MANY" } });
  });

  it("needs a new QR after three days", async () => {
    const sdk = setup();
    const ipad = pairedIpad(sdk);
    sdk.tables.DeviceCredential[0].issued_at = new Date(Date.now() - 3 * 86400_000 - 60_000).toISOString();
    expect((await call(sdk, { action: "state", ...ipad })).body.code).toBe("NOT_PAIRED");
  });

  it("with a required staff number list, only people on it sign up", async () => {
    const sdk = setup();
    const ipad = pairedIpad(sdk);
    const saved = await call(sdk, { action: "save_rules", company_id: "a", check: "require", staff_ids: "E-1024\ne1025, E1025\n\n" });
    expect(saved.body).toMatchObject({ check: "require", approval: false, staff_ids: ["E1024", "E1025"] });
    const no = await call(sdk, { action: "register", ...ipad, name: "Ana Joseph", email: "ana@test.invalid", employee_id: "E9" });
    expect(no).toMatchObject({ status: 403, body: { code: "NOT_ON_LIST" } });
    const yes = await call(sdk, { action: "register", ...ipad, name: "Ben Charles", email: "ben@test.invalid", employee_id: "e 1024" });
    expect(yes.status).toBe(200);
    expect(yes.body.sign_in_code).toBeTruthy();
  });

  it("someone not on a flagged list waits; the desk approves them and their codes reach the iPad once", async () => {
    const sdk = setup();
    const ipad = pairedIpad(sdk);
    await call(sdk, { action: "save_rules", company_id: "a", check: "flag", staff_ids: ["E1024"] });
    const res = await call(sdk, { action: "register", ...ipad, name: "Ana Joseph", email: "ana@test.invalid", employee_id: "X1" });
    expect(res.body).toMatchObject({ waiting: true, person_ref: "email:ana@test.invalid" });
    // Nothing is made yet.
    expect(sdk.tables.Contact.some((c) => c.email === "ana@test.invalid")).toBe(false);
    expect(sdk.tables.User.some((u) => u.email === "ana@test.invalid")).toBe(false);
    expect((await call(sdk, { action: "check", ...ipad, person_ref: "email:ana@test.invalid" })).body).toEqual({ waiting: true });
    const list = (await call(sdk, { action: "list", company_id: "a" })).body;
    expect(list.waiting).toEqual([expect.objectContaining({ name: "Ana Joseph", employee_id: "X1", reason: "not_on_list", device_id: "ipad-1" })]);
    // Another iPad can't collect their codes.
    const other = pairedIpad(sdk, "ipad-2");
    expect((await call(sdk, { action: "check", ...other, person_ref: "email:ana@test.invalid" })).status).toBe(404);
    expect((await call(sdk, { action: "approve", person_id: list.waiting[0].id, approve: true })).status).toBe(200);
    const done = await call(sdk, { action: "check", ...ipad, person_ref: "email:ana@test.invalid" });
    expect(done.body.sign_in_code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(sdk.tables.Contact.find((c) => c.email === "ana@test.invalid")).toMatchObject({ name: "Ana Joseph", employee_id: "X1" });
    const again = await call(sdk, { action: "check", ...ipad, person_ref: "email:ana@test.invalid" });
    expect(again.body.done).toBe(true);
    expect(again.body.sign_in_code).toBeUndefined();
    expect((await call(sdk, { action: "list", company_id: "a" })).body.waiting).toEqual([]);
  });

  it("with approval on, a refused sign-up makes nothing", async () => {
    const sdk = setup();
    const ipad = pairedIpad(sdk);
    await call(sdk, { action: "save_rules", company_id: "a", approval: true });
    await call(sdk, { action: "register", ...ipad, name: "Ana Joseph", email: "ana@test.invalid" });
    const [waiting] = (await call(sdk, { action: "list", company_id: "a" })).body.waiting;
    expect(waiting.reason).toBe("approval_on");
    await call(sdk, { action: "approve", person_id: waiting.id, approve: false });
    expect((await call(sdk, { action: "check", ...ipad, person_ref: "email:ana@test.invalid" })).body).toEqual({ refused: true });
    expect(sdk.tables.User.some((u) => u.email === "ana@test.invalid")).toBe(false);
    expect((await call(sdk, { action: "approve", person_id: waiting.id, approve: true })).status).toBe(409);
  });

  it("only the hotel's admins change its rules or answer its sign-ups", async () => {
    const sdk = setup("staff");
    expect((await call(sdk, { action: "save_rules", company_id: "a", approval: true })).status).toBe(403);
    expect((await call(sdk, { action: "rules", company_id: "a" })).status).toBe(403);
  });

  it("adds a photo only to the account this iPad has just made", async () => {
    const sdk = withUploads(setup());
    const ipad = pairedIpad(sdk);
    const res = await call(sdk, { action: "register", ...ipad, name: "Ana Joseph", email: "ana@test.invalid" });
    expect(res.body.photo).toBe(true);
    const other = pairedIpad(sdk, "ipad-2");
    expect((await call(sdk, { action: "photo", ...other, person_ref: "email:ana@test.invalid", photo_data: JPEG })).status).toBe(403);
    expect((await call(sdk, { action: "photo", ...ipad, person_ref: "email:ana@test.invalid", photo_data: "data:image/jpeg;base64,AAAA" })).status).toBe(400);
    const saved = await call(sdk, { action: "photo", ...ipad, person_ref: "email:ana@test.invalid", photo_data: JPEG });
    expect(saved.status).toBe(200);
    expect(sdk.tables.User.find((u) => u.email === "ana@test.invalid").photo_url).toBe("https://files.test/face.jpg");
    // Someone who already had an account: no photo from the iPad.
    sdk.tables.User.push({ id: "old", email: "ben@test.invalid", role: "staff" });
    const ben = await call(sdk, { action: "register", ...ipad, name: "Ben Charles", email: "ben@test.invalid" });
    expect(ben.body.photo).toBeUndefined();
    expect((await call(sdk, { action: "photo", ...ipad, person_ref: "email:ben@test.invalid", photo_data: JPEG })).status).toBe(403);
  });
});
