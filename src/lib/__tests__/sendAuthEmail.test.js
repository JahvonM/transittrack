import { describe, it, expect } from "vitest";
import { createHmac, randomBytes } from "node:crypto";
import { load, mock } from "../../../security-tests/helpers.js";

// Supabase's Send Email Hook (base44/functions/sendAuthEmail): sign-up codes,
// password resets and invitations go through the same free email services
// in turn as the app's own emails.
const SECRET_BYTES = randomBytes(32);
const SECRET = "v1,whsec_" + SECRET_BYTES.toString("base64");

function setup({ secret = SECRET, send } = {}) {
  const sdk = mock(null);
  sdk.testSecrets = { SEND_EMAIL_HOOK_SECRET: secret, AUTH_EMAIL_EXPIRES: "in 1 hour" };
  if (send) sdk.asServiceRole.integrations.Core.SendEmail = send;
  const hook = load("sendAuthEmail", sdk, ["signedBySupabase", "siteFor", "authEmail"]);
  return { sdk, hook };
}

function signed(payload, { key = SECRET_BYTES, at = Math.floor(Date.now() / 1000), id = "msg_1", body } = {}) {
  const text = body ?? JSON.stringify(payload);
  const sig = createHmac("sha256", key).update(`${id}.${at}.${text}`).digest("base64");
  return new Request("https://isolated.test/functions/v1/sendAuthEmail", {
    method: "POST", body: text,
    headers: { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": String(at), "webhook-signature": `v1,${sig}` },
  });
}

const signup = (extra = {}) => ({ user: { email: "pat@test.invalid" }, email_data: { email_action_type: "signup", token: "482913", token_hash: "abc123def4567890", redirect_to: "https://app.mcsweenstransport.com/login", site_url: "https://ghqpznxqngvhmkiwcauj.supabase.co/auth/v1", ...extra } });

describe("sign-up codes and sign-in links through the email services", () => {
  it("sends the sign-up code email, as the app's own emails go", async () => {
    const { sdk, hook } = setup();
    const res = await hook.default(signed(signup()));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({});
    expect(sdk.emails).toHaveLength(1);
    const [email] = sdk.emails;
    expect(email).toMatchObject({ to: "pat@test.invalid", subject: "Your McSween Transport sign-up code", from_name: "McSween Transport", timeout_ms: 3500 });
    expect(email.body).toContain("482913");
    expect(email.body).toContain("The code expires in 1 hour.");
    expect(email.body).not.toMatch(/\{\{|%EXPIRES%/);
    // It shows in Admin -> Notifications, under Sign-in emails.
    expect(sdk.tables.NotificationLog).toEqual([expect.objectContaining({ key: "sign_in_email", channel: "email", status: "sent", title: "Your McSween Transport sign-up code", recipients: ["pat@test.invalid"] })]);
  });

  it("puts the one-time key in the reset and invite links, on one of the app's own sites", async () => {
    const { sdk, hook } = setup();
    await hook.default(signed(signup({ email_action_type: "recovery", token_hash: "pkce_9f8e7d6c5b4a", redirect_to: "https://new.mcsweenstransport.com" })));
    expect(sdk.emails[0].subject).toBe("Reset your McSween Transport password");
    expect(sdk.emails[0].body).toContain("https://new.mcsweenstransport.com/reset-password?token=pkce_9f8e7d6c5b4a&amp;type=recovery");
    // A link to somewhere else never ends up in the email.
    await hook.default(signed(signup({ email_action_type: "invite", token_hash: "inv1234567890", redirect_to: "https://evil.example/steal" })));
    expect(sdk.emails[1].body).toContain("https://app.mcsweenstransport.com/reset-password?token=inv1234567890&amp;type=invite");
    expect(sdk.emails[1].body).not.toContain("evil.example");
  });

  it("sends a plain code for the rarer code emails, and nothing for Supabase's own notices", async () => {
    const { sdk, hook } = setup();
    await hook.default(signed(signup({ email_action_type: "reauthentication", token: "771100" })));
    expect(sdk.emails[0]).toMatchObject({ subject: "Your McSween Transport code" });
    expect(sdk.emails[0].body).toContain("771100");
    const notice = await hook.default(signed(signup({ email_action_type: "password_changed_notification" })));
    expect(notice.status).toBe(200);
    expect(sdk.emails).toHaveLength(1);
  });

  it("turns away calls Supabase didn't sign, old ones, and changed ones", async () => {
    const { sdk, hook } = setup();
    expect((await hook.default(signed(signup(), { key: randomBytes(32) }))).status).toBe(401);
    expect((await hook.default(signed(signup(), { at: Math.floor(Date.now() / 1000) - 600 }))).status).toBe(401);
    const tampered = signed(signup());
    const changed = new Request(tampered.url, { method: "POST", headers: tampered.headers, body: JSON.stringify(signup({ token: "000000" })) });
    expect((await hook.default(changed)).status).toBe(401);
    const bare = new Request("https://isolated.test", { method: "POST", body: JSON.stringify(signup()) });
    expect((await hook.default(bare)).status).toBe(401);
    expect((await hook.default(new Request("https://isolated.test", { method: "GET" }))).status).toBe(405);
    expect(sdk.emails).toEqual([]);
    // With no secret set, nothing is accepted.
    const none = setup({ secret: "" });
    expect((await none.hook.default(signed(signup()))).status).toBe(401);
  });

  it("accepts either secret while one replaces the other", async () => {
    const next = randomBytes(32);
    const { sdk, hook } = setup({ secret: `v1,whsec_${next.toString("base64")} | ${SECRET}` });
    expect((await hook.default(signed(signup()))).status).toBe(200);
    expect((await hook.default(signed(signup(), { key: next }))).status).toBe(200);
    expect(sdk.emails).toHaveLength(2);
  });

  it("refuses what the app doesn't send, without sending", async () => {
    const { sdk, hook } = setup();
    for (const payload of [
      signup({ email_action_type: "email_change" }),
      signup({ email_action_type: "something_new" }),
      signup({ token: "<b>1</b>" }),
      signup({ email_action_type: "recovery", token_hash: "bad hash\"><script>" }),
      { ...signup(), user: { email: "not-an-address" } },
    ]) {
      const res = await hook.default(signed(payload));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatchObject({ http_code: 400 });
    }
    expect(sdk.emails).toEqual([]);
  });

  it("when no email service can send it, tells Supabase in words the sign-up screen recognises", async () => {
    const { hook } = setup({ send: async () => { throw Object.assign(new Error("The email could not be sent"), { status: 502 }); } });
    const res = await hook.default(signed(signup()));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: { http_code: 500, message: "Error sending email: no email service could send it just now" } });
  });

  it("only links to the app's own sites", () => {
    const { hook } = setup();
    expect(hook.siteFor("https://app.mcsweenstransport.com/login")).toBe("https://app.mcsweenstransport.com");
    expect(hook.siteFor("https://new.mcsweenstransport.com")).toBe("https://new.mcsweenstransport.com");
    expect(hook.siteFor("https://app.mcsweenstransport.com.evil.example")).toBe("https://app.mcsweenstransport.com");
    expect(hook.siteFor("javascript:alert(1)")).toBe("https://app.mcsweenstransport.com");
    expect(hook.siteFor("")).toBe("https://app.mcsweenstransport.com");
  });
});
