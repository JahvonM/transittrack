import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "node:fs";
import ts from "typescript";
import { inlineShared, load, mock, request } from "../../../security-tests/helpers.js";

// Admin → Notifications: the shared check every email and phone alert passes
// through, and the admin function behind the tab.
function policy() {
  const source = inlineShared("import { NOTIFICATION_TYPES, notificationPolicy, pushWithPolicy, emailWithPolicy, emailAllowance, utcDayStart } from '../../shared/notificationPolicy.ts';")
    + "\nexport { NOTIFICATION_TYPES, notificationPolicy, pushWithPolicy, emailWithPolicy, emailAllowance, utcDayStart };";
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  new Function("exports", js)(exports);
  return exports;
}
const P = policy();
function setup() {
  const sdk = mock("admin");
  sdk.tables.PushToken = [
    { id: "t1", token: "tok-ann", email: "ann@test.invalid" },
    { id: "t2", token: "tok-bob", email: "bob@test.invalid" },
    { id: "t3", token: "tok-shared", email: "bob@test.invalid" },
    { id: "t4", token: "tok-shared", email: "cat@test.invalid" },
    { id: "t5", token: "tok-tablet", device_id: "tablet", role: "driver" },
  ];
  sdk.tables.NotificationSetting = [];
  sdk.tables.NotificationLog = [];
  return sdk;
}
const allTokens = ["tok-ann", "tok-bob", "tok-shared", "tok-tablet"];
const sender = () => { const calls = []; return { calls, send: async (list) => { calls.push(list); return { sent: list.length }; } }; };

describe("notification policy", () => {
  it("sends to everyone and logs it when nothing has been changed", async () => {
    const sdk = setup();
    const s = sender();
    await P.pushWithPolicy(sdk, "chat_message", allTokens, { title: "Bus 1 · Driver" }, s.send);
    expect(s.calls[0]).toEqual(allTokens);
    expect(sdk.tables.NotificationLog).toHaveLength(1);
    expect(sdk.tables.NotificationLog[0]).toMatchObject({ key: "chat_message", channel: "push", status: "sent", sent: 4, skipped: 0 });
    expect(sdk.tables.NotificationLog[0].recipients.sort()).toEqual(["ann@test.invalid", "bob@test.invalid", "bus tablet", "cat@test.invalid"]);
  });

  it("holds back people who were unticked, but keeps a shared device for the others and bus tablets", async () => {
    const sdk = setup();
    sdk.tables.NotificationSetting.push({ id: "s", key: "chat_message", enabled: true, blocked_emails: ["bob@test.invalid", "ANN@test.invalid "] });
    const s = sender();
    await P.pushWithPolicy(sdk, "chat_message", allTokens, { title: "x" }, s.send);
    expect(s.calls[0]).toEqual(["tok-shared", "tok-tablet"]);
    expect(sdk.tables.NotificationLog[0]).toMatchObject({ status: "sent", sent: 2, skipped: 2 });
    expect(sdk.tables.NotificationLog[0].recipients).not.toContain("bob@test.invalid");
  });

  it("sends nothing when a kind is switched off, and says so in the log", async () => {
    const sdk = setup();
    sdk.tables.NotificationSetting.push({ id: "s", key: "stop_ahead", enabled: false, blocked_emails: [] });
    const s = sender();
    await P.pushWithPolicy(sdk, "stop_ahead", ["tok-ann"], { title: "x" }, s.send);
    expect(s.calls).toHaveLength(0);
    expect(sdk.tables.NotificationLog[0]).toMatchObject({ status: "off", sent: 0, skipped: 1 });
  });

  it("never silences SOS: switching it off is ignored and an empty list falls back to everyone", async () => {
    const sdk = setup();
    sdk.tables.NotificationSetting.push({ id: "s", key: "sos", enabled: false, blocked_emails: ["ann@test.invalid", "bob@test.invalid"] });
    const s = sender();
    await P.pushWithPolicy(sdk, "sos", ["tok-ann", "tok-bob"], { title: "SOS" }, s.send);
    expect(s.calls[0]).toEqual(["tok-ann", "tok-bob"]);
    sdk.tables.NotificationSetting[0].blocked_emails = ["ann@test.invalid"];
    await P.pushWithPolicy(sdk, "sos", ["tok-ann", "tok-bob"], { title: "SOS" }, s.send);
    expect(s.calls[1]).toEqual(["tok-bob"]);
  });

  it("sends as before when the settings can't be read", async () => {
    const sdk = setup();
    const entities = sdk.asServiceRole.entities;
    sdk.asServiceRole.entities = new Proxy(entities, { get: (t, name) => (name === "NotificationSetting" ? { filter: async () => { throw new Error("down"); } } : t[name]) });
    const s = sender();
    await P.pushWithPolicy(sdk, "chat_message", ["tok-ann"], { title: "x" }, s.send);
    expect(s.calls[0]).toEqual(["tok-ann"]);
  });

  it("counts devices that didn't accept a push as failed", async () => {
    const sdk = setup();
    await P.pushWithPolicy(sdk, "driver_request", ["tok-ann", "tok-bob"], { title: "x" }, async () => ({ sent: 1 }));
    expect(sdk.tables.NotificationLog[0]).toMatchObject({ status: "partial", sent: 1, failed: 1 });
    await P.pushWithPolicy(sdk, "driver_request", ["tok-ann"], { title: "x" }, async () => ({ sent: 0, error: "Phone alerts are not set up" }));
    expect(sdk.tables.NotificationLog[1]).toMatchObject({ status: "failed", failed: 1, error: "Phone alerts are not set up" });
  });

  it("emails only allowed people, records failures, and logs nothing when nobody was due one", async () => {
    const sdk = setup();
    sdk.tables.NotificationSetting.push({ id: "s", key: "weekly_report", enabled: true, blocked_emails: ["bob@test.invalid"] });
    const sent = [];
    const result = await P.emailWithPolicy(sdk, "weekly_report",
      [{ email: "ann@test.invalid" }, { email: "Bob@test.invalid" }, { email: "cat@test.invalid" }, { email: "ann@test.invalid" }],
      async (r) => { if (r.email.startsWith("cat")) throw new Error("bounced"); sent.push(r.email); }, { title: "Weekly" });
    expect(sent).toEqual(["ann@test.invalid"]);
    expect(result).toMatchObject({ sent: 1, failed: 1, skipped: 1 });
    expect(sdk.tables.NotificationLog[0]).toMatchObject({ channel: "email", status: "partial", recipients: ["ann@test.invalid", "cat@test.invalid"] });
    await P.emailWithPolicy(sdk, "weekly_report", [], async () => {});
    expect(sdk.tables.NotificationLog).toHaveLength(1);
  });

  it("every function that sends an email or a phone alert goes through the policy", () => {
    const root = new URL("../../../base44/functions/", import.meta.url);
    const offenders = [];
    for (const name of fs.readdirSync(root)) {
      const file = new URL(`${name}/entry.ts`, root);
      if (!fs.existsSync(file)) continue;
      const source = fs.readFileSync(file, "utf8");
      const sends = /integrations\.Core\.SendEmail\(|[^.]sendPushToTokens\(serviceAccountJson/.test(source);
      if (!sends) continue;
      const calls = source.split("\n").filter((l) => /integrations\.Core\.SendEmail\(|sendPushToTokens\(/.test(l) && !/async function sendPushToTokens/.test(l));
      const unguarded = calls.filter((l) => !/=> base44\.asServiceRole\.integrations\.Core\.SendEmail|\(list\) => sendPushToTokens|return base44\.asServiceRole\.integrations\.Core\.SendEmail/.test(l));
      if (unguarded.length || !/notificationPolicy\.ts/.test(source)) offenders.push(name);
    }
    expect(offenders).toEqual([]);
  });
});

function adminSetup(role = "main-admin") {
  const sdk = mock(role);
  sdk.tables.User.push(
    { id: "a2", role: "admin", email: "boss@test.invalid", full_name: "Boss" },
    { id: "m1", role: "company", email: "manager@test.invalid", full_name: "Manny" },
    { id: "k1", role: "mechanic", email: "mech@test.invalid", full_name: "Mo" },
    { id: "p1", role: "passenger", email: "pat@test.invalid", full_name: "Pat" },
    { id: "p2", role: "passenger", email: "nomember@test.invalid", full_name: "No Member" },
  );
  sdk.tables.CompanyMembership.push(
    { id: "mm", user_id: "m1", company_id: "a", scope: "manager", active: true },
    { id: "pm", user_id: "p1", company_id: "a", scope: "passenger", active: true },
  );
  sdk.tables.Driver = [{ id: "d1", full_name: "Dee", email: "dee@test.invalid", company_id: "a", phone_app_access: true }];
  sdk.tables.NotificationSetting = [];
  sdk.tables.NotificationLog = [];
  sdk.tables.AuditLog = [];
  sdk.asServiceRole.integrations.Core.SendEmail = async (data) => { sdk.emails.push(data); return {}; };
  const call = async (body) => { const r = await load("notificationSettings", sdk).default(request(body)); return { status: r.status, body: await r.json() }; };
  return { sdk, call };
}

describe("notificationSettings function", () => {
  it("is for administrators only", async () => {
    for (const role of ["company", "mechanic", "staff", "passenger"]) {
      const { call } = adminSetup(role);
      expect((await call({ action: "overview" })).status).toBe(403);
    }
  });

  it("lists every kind and the people each can reach", async () => {
    const { call } = adminSetup();
    const { status, body } = await call({ action: "overview" });
    expect(status).toBe(200);
    expect(body.types.map((t) => t.key)).toContain("weekly_report");
    expect(body.people.admin.map((p) => p.email).sort()).toEqual(["boss@test.invalid", "caller@test.invalid"]);
    expect(body.people.company).toEqual([{ email: "manager@test.invalid", name: "Manny", company: "A", company_id: "a", opted_out: [] }]);
    expect(body.people.mechanic.map((p) => p.email)).toEqual(["mech@test.invalid"]);
    // Only passengers with an approved company membership.
    expect(body.people.passenger.map((p) => p.email)).toEqual(["pat@test.invalid"]);
    expect(body.people.driver.map((p) => p.email)).toEqual(["dee@test.invalid"]);
  });

  it("saves choices, records them in Change history, and keeps SOS reaching someone", async () => {
    const { sdk, call } = adminSetup();
    expect((await call({ action: "save", key: "nope", enabled: true, blocked_emails: [] })).status).toBe(400);
    expect((await call({ action: "save", key: "sos", enabled: false, blocked_emails: [] })).status).toBe(400);
    expect((await call({ action: "save", key: "sos", enabled: true, blocked_emails: ["caller@test.invalid", "boss@test.invalid"] })).status).toBe(400);
    const ok = await call({ action: "save", key: "crash_alert", enabled: true, blocked_emails: ["Boss@test.invalid", "not-an-email"] });
    expect(ok.status).toBe(200);
    expect(sdk.tables.NotificationSetting).toEqual([expect.objectContaining({ key: "crash_alert", enabled: true, blocked_emails: ["boss@test.invalid"] })]);
    await call({ action: "save", key: "crash_alert", enabled: false, blocked_emails: [] });
    expect(sdk.tables.NotificationSetting).toHaveLength(1);
    expect(sdk.tables.NotificationSetting[0].enabled).toBe(false);
    expect(sdk.tables.AuditLog.map((r) => r.summary)).toEqual(["Crash alert (email): on, 1 person left out", "Crash alert (email): off"]);
  });

  it("sends a test email to the admin and shows it in the recent list", async () => {
    const { sdk, call } = adminSetup();
    const res = await call({ action: "test", channel: "email" });
    expect(res).toEqual({ status: 200, body: { ok: true, to: "caller@test.invalid" } });
    expect(sdk.emails.map((e) => e.to)).toEqual(["caller@test.invalid"]);
    const recent = await call({ action: "recent" });
    expect(recent.body.recent[0]).toMatchObject({ key: "test", channel: "email", status: "sent" });
    expect((await call({ action: "test", channel: "push" })).status).toBe(409); // no device signed up
  });
});

describe("senders honour the settings", () => {
  it("the weekly report skips an admin who was unticked", async () => {
    const { sdk } = adminSetup();
    sdk.tables.NotificationSetting.push({ id: "s", key: "weekly_report", enabled: true, blocked_emails: ["boss@test.invalid"] });
    const res = await load("weeklyReport", sdk).default(request({}));
    expect(res.status).toBe(200);
    expect(sdk.emails.map((e) => e.to)).toEqual(["caller@test.invalid"]);
    expect(sdk.tables.NotificationLog[0]).toMatchObject({ key: "weekly_report", sent: 1, skipped: 1 });
  });

  it("a crash alert sends its message in the email body", async () => {
    const { sdk } = adminSetup();
    sdk.tables.ClientError = [];
    await load("reportClientError", sdk).default(request({ message: "Boom" }));
    // Main admins see App errors, so the main admin (the caller) is emailed, not the other admin, and the IT support mailbox gets a copy.
    expect(sdk.emails.map((e) => e.to).sort()).toEqual(["caller@test.invalid", "it.support@mcsweenstransport.com"]);
    expect(sdk.emails[0].body).toContain("Boom");
  });
});

describe("company switches and passengers' own choices", () => {
  it("a kind switched off for one company sends nothing about that company's buses, but still for others", async () => {
    const sdk = setup();
    sdk.tables.NotificationSetting.push({ id: "s", key: "chat_message", enabled: true, blocked_emails: [], blocked_company_ids: ["a"] });
    const s = sender();
    await P.pushWithPolicy(sdk, "chat_message", ["tok-ann"], { title: "x" }, s.send, { companyId: "a" });
    expect(s.calls).toHaveLength(0);
    expect(sdk.tables.NotificationLog[0]).toMatchObject({ status: "off", company_id: "a" });
    await P.pushWithPolicy(sdk, "chat_message", ["tok-ann"], { title: "x" }, s.send, { companyId: "b" });
    expect(s.calls).toEqual([["tok-ann"]]);
    // SOS ignores company switches; kinds that aren't per company ignore them too.
    sdk.tables.NotificationSetting.push({ id: "t", key: "sos", enabled: true, blocked_emails: [], blocked_company_ids: ["a"] });
    await P.pushWithPolicy(sdk, "sos", ["tok-ann"], { title: "SOS" }, s.send, { companyId: "a" });
    expect(s.calls).toHaveLength(2);
  });

  it("passengers who turned a kind off don't get it; a shared phone still does for the other person", async () => {
    const sdk = setup();
    sdk.tables.User.push(
      { id: "u-bob", role: "passenger", email: "bob@test.invalid", notification_opt_out: ["chat_message"] },
      { id: "u-ann", role: "passenger", email: "ann@test.invalid", notification_opt_out: ["weekly_report"] },
    );
    const s = sender();
    await P.pushWithPolicy(sdk, "chat_message", allTokens, { title: "x" }, s.send);
    expect(s.calls[0]).toEqual(["tok-ann", "tok-shared", "tok-tablet"]);
    // Opting out only works for kinds passengers are allowed to choose.
    const sent = [];
    await P.emailWithPolicy(sdk, "weekly_report", [{ email: "ann@test.invalid" }], async (r) => { sent.push(r.email); });
    expect(sent).toEqual(["ann@test.invalid"]);
    sdk.tables.User.find((u) => u.id === "u-ann").notification_opt_out = ["bus_approaching_email"];
    const r = await P.emailWithPolicy(sdk, "bus_approaching_email", [{ email: "ann@test.invalid" }], async (x) => { sent.push(x.email); });
    expect(r).toMatchObject({ sent: 0, skipped: 1 });
  });

  it("quiet hours hold back chat but never ride alerts", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-30T03:00:00Z")); // 11pm Tuesday in Grenada
    try {
      const sdk = setup();
      sdk.tables.User.push({ id: "u-ann", role: "staff", email: "ann@test.invalid", quiet_hours: { on: true, from: "22:00", to: "06:00", days: [2] } });
      const s = sender();
      await P.pushWithPolicy(sdk, "chat_message", ["tok-ann", "tok-bob"], { title: "x" }, s.send);
      await P.pushWithPolicy(sdk, "bus_approaching_push", ["tok-ann", "tok-bob"], { title: "x" }, s.send);
      expect(s.calls).toEqual([["tok-bob"], ["tok-ann", "tok-bob"]]);
      vi.setSystemTime(new Date("2026-12-30T12:00:00Z")); // 8am: quiet hours are over
      await P.pushWithPolicy(sdk, "chat_message", ["tok-ann"], { title: "x" }, s.send);
      expect(s.calls[2]).toEqual(["tok-ann"]);
    } finally { vi.useRealTimers(); }
  });

  it("the pickup email isn't sent when its company is switched off", async () => {
    const { sdk } = adminSetup();
    sdk.tables.NotificationSetting.push({ id: "s", key: "bus_approaching_email", enabled: true, blocked_emails: [], blocked_company_ids: ["a"] });
    const sent = [];
    const send = async (r) => { sent.push(r.email); };
    await P.emailWithPolicy(sdk, "bus_approaching_email", [{ email: "pat@test.invalid" }], send, { companyId: "a" });
    expect(sent).toEqual([]);
    await P.emailWithPolicy(sdk, "bus_approaching_email", [{ email: "pat@test.invalid" }], send, { companyId: "b" });
    expect(sent).toEqual(["pat@test.invalid"]);
  });

  it("admins see companies and who turned things off; unknown companies are dropped on save", async () => {
    const { sdk, call } = adminSetup();
    sdk.tables.User.find((u) => u.id === "p1").notification_opt_out = ["chat_message", "nonsense"];
    const { body } = await call({ action: "overview" });
    expect(body.companies).toEqual([{ id: "a", name: "A" }, { id: "b", name: "B" }]);
    expect(body.people.passenger[0]).toMatchObject({ email: "pat@test.invalid", company_id: "a", opted_out: ["chat_message"] });
    await call({ action: "save", key: "chat_message", enabled: true, blocked_emails: [], blocked_company_ids: ["b", "ghost"] });
    expect(sdk.tables.NotificationSetting[0].blocked_company_ids).toEqual(["b"]);
    // Company switches only apply to kinds about one company's buses.
    await call({ action: "save", key: "weekly_report", enabled: true, blocked_emails: [], blocked_company_ids: ["a"] });
    expect(sdk.tables.NotificationSetting[1].blocked_company_ids).toEqual([]);
    expect((await call({ action: "save", key: "chat_message", enabled: true, blocked_emails: [], blocked_company_ids: "a" })).status).toBe(400);
  });
});

describe("myNotifications (passenger's own choices)", () => {
  const mine = async (sdk, body) => { const r = await load("myNotifications", sdk).default(request(body)); return { status: r.status, body: await r.json() }; };
  it("is for passengers only", async () => {
    for (const role of ["admin", "company", "mechanic", "driver"]) expect((await mine(mock(role), { action: "get" })).status).toBe(403);
  });
  it("lists the kinds a passenger can choose and saves turning one off", async () => {
    const sdk = mock("passenger");
    sdk.tables.NotificationSetting = [];
    const got = await mine(sdk, { action: "get" });
    expect(got.body.choices.map((c) => [c.key, c.on, c.available])).toEqual([
      ["return_pickup_push", true, true], ["return_pickup_email", true, true], ["case_update", true, true], ["case_update_email", true, true], ["ride_confirmed", true, true],
      ["chat_message", true, true], ["bus_approaching_push", true, true], ["schedule_changed", true, true], ["bus_late", true, true], ["bus_approaching_email", true, true],
    ]);
    const off = await mine(sdk, { action: "set", key: "chat_message", on: false });
    expect(off.body.choices.find(c => c.key === "chat_message")).toMatchObject({ key: "chat_message", on: false });
    expect(sdk.tables.User[0].notification_opt_out).toEqual(["chat_message"]);
    await mine(sdk, { action: "set", key: "chat_message", on: true });
    expect(sdk.tables.User[0].notification_opt_out).toEqual([]);
    expect((await mine(sdk, { action: "set", key: "sos", on: false })).status).toBe(400);
    expect((await mine(sdk, { action: "set", key: "weekly_report", on: false })).status).toBe(400);
  });
  it("saves quiet hours and refuses ones that can't work", async () => {
    const sdk = mock("passenger");
    sdk.tables.NotificationSetting = [];
    const got = await mine(sdk, { action: "get" });
    expect(got.body.quiet_hours).toEqual({ on: false, from: "22:00", to: "06:00", days: [0, 1, 2, 3, 4, 5, 6] });
    expect(got.body.choices.filter((c) => c.quiet).map((c) => c.key)).toEqual(["case_update", "chat_message", "schedule_changed"]);
    const saved = await mine(sdk, { action: "set_quiet", quiet_hours: { on: true, from: "21:30", to: "05:00", days: [5, 6, 6, 9] } });
    expect(saved.body.quiet_hours).toEqual({ on: true, from: "21:30", to: "05:00", days: [5, 6] });
    expect(sdk.tables.User[0].quiet_hours).toEqual(saved.body.quiet_hours);
    expect((await mine(sdk, { action: "set_quiet", quiet_hours: { on: true, days: [] } })).status).toBe(400);
    expect((await mine(sdk, { action: "set_quiet", quiet_hours: { on: true, from: "22:00", to: "22:00" } })).status).toBe(400);
  });
  it("shows a kind as unavailable when the admin switched it off for them, their company or everyone", async () => {
    const sdk = mock("passenger");
    sdk.tables.NotificationSetting = [
      { id: "1", key: "chat_message", enabled: true, blocked_emails: [], blocked_company_ids: ["a"] },
      { id: "2", key: "bus_approaching_push", enabled: true, blocked_emails: ["caller@test.invalid"] },
      { id: "3", key: "bus_approaching_email", enabled: false, blocked_emails: [] },
    ];
    const got = await mine(sdk, { action: "get" });
    expect(got.body.choices.map((c) => c.available)).toEqual([true, true, true, true, true, false, false, true, true, false]);
  });
});

// Legacy daily allowance behavior retained for older deployments.
describe("daily email allowance", () => {
  const sentToday = (sdk, n, at = new Date().toISOString()) => sdk.tables.NotificationLog.push({ id: "log-" + sdk.tables.NotificationLog.length, key: "signup_invite", channel: "email", sent: n, created_date: at });
  const send = (out) => async (r) => { out.push(r.email); };

  it("sends everything while the day's emails are well under the limit", async () => {
    const sdk = setup();
    sentToday(sdk, 59);
    const out = [];
    await P.emailWithPolicy(sdk, "account_created", [{ email: "ann@test.invalid" }, { email: "bob@test.invalid" }], send(out));
    expect(out).toEqual(["ann@test.invalid", "bob@test.invalid"]);
  });

  it("holds back new-account alerts and welcome emails once 60 have gone today, and says why", async () => {
    const sdk = setup();
    sentToday(sdk, 40);
    sentToday(sdk, 20);
    const out = [];
    const alert = await P.emailWithPolicy(sdk, "account_created", [{ email: "ann@test.invalid" }, { email: "bob@test.invalid" }], send(out));
    const welcome = await P.emailWithPolicy(sdk, "welcome", [{ email: "new@test.invalid" }], send(out));
    expect(out).toEqual([]);
    expect(alert).toMatchObject({ sent: 0, failed: 0, skipped: 2, held: true });
    expect(welcome).toMatchObject({ sent: 0, skipped: 1, held: true });
    const logged = sdk.tables.NotificationLog.filter((r) => r.key === "account_created" || r.key === "welcome");
    expect(logged.map((r) => r.status)).toEqual(["held", "held"]);
    expect(logged[0].error).toMatch(/sign-up codes/);
  });

  it("still sends the emails people need, however many have gone", async () => {
    const sdk = setup();
    sentToday(sdk, 99);
    const out = [];
    for (const key of ["signup_invite", "password_changed", "card_update", "ride_changed", "booking_reply", "new_sign_in"]) {
      await P.emailWithPolicy(sdk, key, [{ email: `${key}@test.invalid` }], send(out));
    }
    expect(out).toHaveLength(6);
  });

  it("counts from midnight UTC, when the email account's count starts again", async () => {
    const sdk = setup();
    sentToday(sdk, 90, new Date(P.utcDayStart() - 60_000).toISOString());
    const out = [];
    await P.emailWithPolicy(sdk, "welcome", [{ email: "new@test.invalid" }], send(out));
    expect(out).toEqual(["new@test.invalid"]);
    expect((await P.emailAllowance(sdk)).sent_today).toBe(1);
  });

  it("holds nothing back once the admin says the email account has no daily limit", async () => {
    const sdk = setup();
    sentToday(sdk, 500);
    sdk.tables.NotificationSetting.push({ id: "s", key: "email_allowance", enabled: false, blocked_emails: [] });
    const out = [];
    await P.emailWithPolicy(sdk, "account_created", [{ email: "ann@test.invalid" }], send(out));
    expect(out).toEqual(["ann@test.invalid"]);
    expect(await P.emailAllowance(sdk)).toMatchObject({ limited: false, holding: false });
  });

  it("leaves Resend Pro limits to the provider and never holds app emails", async () => {
    const sdk = setup();
    sdk.tables.NotificationSetting.push({ id: "s", key: "email_allowance", enabled: true, blocked_emails: [] });
    sdk.asServiceRole.integrations.Core.EmailUsage = async () => ({
      known: false,
      quota_managed: true,
      services: [{ id: "resend", label: "Resend", per_day: null, safe_limit: null, sent: 0, configured: true, full: false }],
    });
    const out = [];
    const allowance = await P.emailAllowance(sdk);
    expect(allowance).toMatchObject({ quota_managed: true, limited: false, holding: false, per_day: null });
    await P.emailWithPolicy(sdk, "welcome", [{ email: "new@test.invalid" }], send(out));
    expect(out).toEqual(["new@test.invalid"]);
  });

  it("sends as usual when the day's count can't be read", async () => {
    const sdk = setup();
    sdk.asServiceRole.entities.NotificationLog.filter = async () => { throw new Error("down"); };
    const out = [];
    await P.emailWithPolicy(sdk, "welcome", [{ email: "new@test.invalid" }], send(out));
    expect(out).toEqual(["new@test.invalid"]);
  });

  it("admins see today's count and can say there's no daily limit; it is saved and audited", async () => {
    const { sdk, call } = adminSetup();
    sdk.tables.NotificationLog.push({ id: "x", key: "welcome", channel: "email", sent: 61, created_date: new Date().toISOString() });
    const { body } = await call({ action: "overview" });
    expect(body.allowance).toEqual({ limited: true, per_day: 100, spare_from: 60, sent_today: 61, holding: true });
    expect(body.settings.email_allowance).toBeUndefined();
    expect((await call({ action: "allowance", limited: "no" })).status).toBe(400);
    const off = await call({ action: "allowance", limited: false });
    expect(off.body.allowance).toMatchObject({ limited: false, holding: false });
    expect(sdk.tables.NotificationSetting).toEqual([expect.objectContaining({ key: "email_allowance", enabled: false })]);
    expect(sdk.tables.AuditLog.at(-1).summary).toBe("Daily email allowance: no daily limit");
    await call({ action: "allowance", limited: true });
    expect(sdk.tables.NotificationSetting).toHaveLength(1);
    expect(sdk.tables.NotificationSetting[0].enabled).toBe(true);
    for (const role of ["company", "mechanic", "passenger"]) expect((await adminSetup(role).call({ action: "allowance", limited: false })).status).toBe(403);
  });
});

// Legacy deployment allowance behavior for older multi-provider configurations.
describe("legacy daily email allowance across providers", () => {
  const usage = (services) => async () => ({ known: true, services });
  const svc = (id, label, per_day, safe_limit, sent, extra = {}) => ({ id, label, per_day, safe_limit, sent, configured: true, full: false, ...extra });
  const out = [];
  const send = async (r) => { out.push(r.email); };

  it("keeps sending while more than 40 are left across the services", async () => {
    const sdk = setup();
    sdk.asServiceRole.integrations.Core.EmailUsage = usage([svc("resend", "Resend", 100, 95, 95), svc("brevo", "Brevo", 300, 290, 200), svc("mailjet", "Mailjet", 200, 190, 0, { configured: false })]);
    const a = await P.emailAllowance(sdk);
    expect(a).toMatchObject({ per_day: 400, sent_today: 295, left: 90, holding: false, spare_from: 345 });
    expect(a.services.map((x) => [x.id, x.configured])).toEqual([["resend", true], ["brevo", true], ["mailjet", false]]);
    out.length = 0;
    await P.emailWithPolicy(sdk, "welcome", [{ email: "new@test.invalid" }], send);
    expect(out).toEqual(["new@test.invalid"]);
  });

  it("holds back what can wait when 40 or fewer are left, counting a full service as none", async () => {
    const sdk = setup();
    sdk.asServiceRole.integrations.Core.EmailUsage = usage([svc("resend", "Resend", 100, 95, 10, { full: true }), svc("brevo", "Brevo", 300, 290, 250)]);
    expect(await P.emailAllowance(sdk)).toMatchObject({ left: 40, holding: true });
    out.length = 0;
    const r = await P.emailWithPolicy(sdk, "account_created", [{ email: "ann@test.invalid" }], send);
    expect(r).toMatchObject({ held: true, sent: 0 });
    await P.emailWithPolicy(sdk, "signup_invite", [{ email: "pat@test.invalid" }], send);
    expect(out).toEqual(["pat@test.invalid"]);
  });

  it("falls back to the app's own log when the counts can't be read", async () => {
    const sdk = setup();
    sdk.asServiceRole.integrations.Core.EmailUsage = async () => ({ known: false, services: [] });
    sdk.tables.NotificationLog.push({ id: "x", key: "welcome", channel: "email", sent: 61, created_date: new Date().toISOString() });
    expect(await P.emailAllowance(sdk)).toEqual({ limited: true, per_day: 100, spare_from: 60, sent_today: 61, holding: true });
  });

  it("admins see each service's count", async () => {
    const { sdk, call } = adminSetup();
    sdk.asServiceRole.integrations.Core.EmailUsage = usage([svc("resend", "Resend", 100, 95, 12), svc("brevo", "Brevo", 300, 290, 0)]);
    const { body } = await call({ action: "overview" });
    expect(body.allowance).toMatchObject({ limited: true, per_day: 400, sent_today: 12, holding: false });
    expect(body.allowance.services).toEqual([
      { id: "resend", label: "Resend", per_day: 100, sent: 12, configured: true, full: false },
      { id: "brevo", label: "Brevo", per_day: 300, sent: 0, configured: true, full: false },
    ]);
  });
});
