import { describe, it, expect } from "vitest";
import {
  buildEmails, checkEmails, expiresText, mergeAllowList, planAuthConfig, push, reportUrl, servicesFrom, hookAccepts, checkServices, smtpSettings, CODE_LENGTH,
} from "../../../tools/supabase/auth-emails.mjs";

// The sign-in emails Supabase sends for the app (tools/supabase/auth-emails.mjs)
// and the step that puts them on the project.

const KINDS = ["confirmation", "recovery", "invite"];
const blankConfig = () => ({
  site_url: "https://app.mcsweenstransport.com",
  uri_allow_list: "https://new.mcsweenstransport.com/\\*\\*",
  mailer_otp_length: 8,
  mailer_otp_exp: 3600,
  smtp_host: null,
  rate_limit_email_sent: 2,
  ...Object.fromEntries(KINDS.flatMap((k) => [[`mailer_subjects_${k}`, null], [`mailer_templates_${k}_content`, null]])),
});

describe("sign-in emails", () => {
  it("build cleanly, and the links can't be spent by a mail scanner", () => {
    const emails = buildEmails();
    expect(checkEmails(emails)).toEqual([]);
    expect(emails.confirmation.html).toContain("{{ .Token }}");
    expect(emails.recovery.html).toContain("{{ .RedirectTo }}/reset-password?token={{ .TokenHash }}&amp;type=recovery");
    expect(emails.invite.html).toContain("{{ .RedirectTo }}/reset-password?token={{ .TokenHash }}&amp;type=invite");
    for (const k of KINDS) {
      expect(emails[k].html).not.toContain("ConfirmationURL");
      expect(emails[k].subject).toContain("McSween Transport");
    }
    expect(checkEmails({ ...emails, recovery: { ...emails.recovery, html: "<a href=\"{{ .ConfirmationURL }}\">x</a>" } }).length).toBeGreaterThan(0);
    expect(checkEmails({ ...emails, invite: { subject: "x", html: emails.invite.html.replace("{{ .TokenHash }}", "{{ .Oops }}") } }).length).toBeGreaterThan(0);
  });

  it("say how long the code lasts", () => {
    expect(expiresText(3600)).toBe("in 1 hour");
    expect(expiresText(86400)).toBe("in 24 hours");
    expect(expiresText(900)).toBe("in 15 minutes");
    expect(expiresText(undefined)).toBe("in 1 hour");
  });

  it("keep both sites on the redirect list without dropping anything", () => {
    const merged = mergeAllowList("https://new.mcsweenstransport.com/\\*\\*, http://localhost:5173/**");
    const list = merged.split(",");
    expect(list).toContain("http://localhost:5173/**");
    expect(list).toContain("https://new.mcsweenstransport.com/**");
    expect(list).toContain("https://new.mcsweenstransport.com");
    expect(list).toContain("https://app.mcsweenstransport.com");
    expect(list.filter((s) => s === "https://new.mcsweenstransport.com/**")).toHaveLength(1);
    expect(merged).not.toContain("\\");
    expect(mergeAllowList(merged)).toBe(merged);
  });

  it("change only what is different", () => {
    const emails = buildEmails();
    const first = planAuthConfig(blankConfig(), { emails });
    expect(first.mailer_otp_length).toBe(CODE_LENGTH);
    expect(first.mailer_templates_recovery_content).toBe(emails.recovery.html);
    expect(first.smtp_host).toBeUndefined();
    expect(planAuthConfig({ ...blankConfig(), ...first }, { emails })).toEqual({});
    // Without emails it only keeps the redirects and the code length right.
    expect(Object.keys(planAuthConfig(blankConfig())).sort()).toEqual(["mailer_otp_length", "uri_allow_list"]);
    // With its own sender the project may send 30 sign-in emails an hour (never fewer).
    expect(planAuthConfig({ ...blankConfig(), ...first }, { emails, sender: true })).toEqual({ rate_limit_email_sent: 30 });
    expect(planAuthConfig({ ...blankConfig(), ...first, rate_limit_email_sent: 100 }, { emails, sender: true })).toEqual({});
    // New passwords: Supabase refuses the same short ones the screens do.
    expect(planAuthConfig({ ...blankConfig(), ...first, password_min_length: 6 }, { emails })).toEqual({ password_min_length: 8 });
    expect(planAuthConfig({ ...blankConfig(), ...first, password_min_length: 8 }, { emails })).toEqual({});
    // ...nor passwords that turned up in a data breach.
    expect(planAuthConfig({ ...blankConfig(), ...first, password_hibp_enabled: false }, { emails })).toEqual({ password_hibp_enabled: true });
    expect(planAuthConfig({ ...blankConfig(), ...first, password_hibp_enabled: true }, { emails })).toEqual({});
    // Settings Supabase leaves out count as empty, so they get filled in.
    expect(planAuthConfig({}, { emails }).mailer_templates_invite_content).toBe(emails.invite.html);
    expect(smtpSettings({ key: "re_test" })).toEqual({
      smtp_host: "smtp.resend.com", smtp_port: "465", smtp_user: "resend", smtp_pass: "re_test",
      smtp_admin_email: "no-reply@mcsweenstransport.com", smtp_sender_name: "McSween Transport",
    });
  });

  it("put them on the project and never print a secret", async () => {
    let config = blankConfig();
    const calls = [];
    // Like Supabase: a free project on the built-in email can't change its emails.
    const fetchImpl = async (url, init) => {
      const body = init.body ? JSON.parse(init.body) : null;
      calls.push({ url, method: init.method, auth: init.headers.Authorization, body });
      if (init.method === "PATCH") {
        const templates = Object.keys(body).some((k) => k.startsWith("mailer_templates_"));
        if (templates && !config.smtp_host) {
          return new Response(JSON.stringify({ message: "Email template modification is not available for free tier projects using the default email provider." }), { status: 400 });
        }
        config = { ...config, ...body, smtp_pass: undefined };
        if ("smtp_host" in body) config.rate_limit_email_sent = 2; // what Supabase did
      }
      if (init.method === "POST") return new Response("", { status: 201 });
      return new Response(JSON.stringify(config), { status: 200 });
    };
    const lines = [];
    const log = (line) => lines.push(line);
    const token = "sbp_secrettoken0000000000";
    const resendKey = "re_secretkey000000";

    // Before Resend: the redirects and code length are set, the emails wait.
    const waiting = await push({ ref: "ghqpznxqngvhmkiwcauj", token, fetchImpl, log });
    expect(waiting.templates).toBe("waiting for Resend");
    expect(waiting.changed.sort()).toEqual(["mailer_otp_length", "uri_allow_list"]);
    expect(calls.map((c) => c.method)).toEqual(["GET", "PATCH", "GET"]);
    expect(lines.join("\n")).toContain("RESEND_API_KEY");

    // With Resend: the sender first, then the emails.
    calls.length = 0;
    const result = await push({ ref: "ghqpznxqngvhmkiwcauj", token, resendKey, fetchImpl, log });
    expect(result.templates).toBe("live");
    expect(result.changed).toContain("mailer_templates_recovery_content");
    expect(calls.map((c) => c.method)).toEqual(["GET", "PATCH", "POST", "GET", "PATCH", "GET"]);
    expect(config.rate_limit_email_sent).toBe(30);
    expect(result.perHour).toBe(30);
    expect(calls[0].url).toBe("https://api.supabase.com/v1/projects/ghqpznxqngvhmkiwcauj/config/auth");
    expect(calls.every((c) => c.auth === `Bearer ${token}`)).toBe(true);
    expect(calls[1].body.smtp_host).toBe("smtp.resend.com");
    expect(calls[2].body).toEqual([{ name: "RESEND_API_KEY", value: resendKey }]);
    expect(config.mailer_templates_invite_content).toContain("type=invite");
    const printed = lines.join("\n");
    expect(printed).not.toContain(token);
    expect(printed).not.toContain(resendKey);
    expect(printed).toContain("https://new.mcsweenstransport.com/**");

    // A later run with nothing to change only reads.
    calls.length = 0;
    expect((await push({ ref: "ghqpznxqngvhmkiwcauj", token, fetchImpl, log })).templates).toBe("live");
    expect(calls.map((c) => c.method)).toEqual(["GET", "GET"]);

    // Errors from Supabase are shown without the secrets in them.
    const failing = async () => new Response(`bad token ${token}`, { status: 401 });
    const error = await push({ ref: "ghqpznxqngvhmkiwcauj", token, fetchImpl: failing, log }).catch((e) => e);
    expect(error.message).toContain("401");
    expect(error.message).not.toContain(token);
    await expect(push({ ref: "../x", token, fetchImpl, log })).rejects.toThrow(/project ref/);
  });

  it("hand Brevo and Mailjet to the functions, and switch sign-up codes to the hook once two services are set up", async () => {
    let config = { ...blankConfig(), smtp_host: "smtp.resend.com" };
    const secrets = new Map();
    let functionThere = false;
    const calls = [];
    const fetchImpl = async (url, init) => {
      const body = init.body ? JSON.parse(init.body) : null;
      const path = url.replace("https://api.supabase.com/v1/projects/ghqpznxqngvhmkiwcauj", "");
      calls.push({ path, method: init.method, body });
      if (path === "/functions/sendAuthEmail") return new Response(functionThere ? "{}" : "not found", { status: functionThere ? 200 : 404 });
      if (path === "/secrets" && init.method === "POST") { for (const x of body) secrets.set(x.name, x.value); return new Response("", { status: 201 }); }
      if (path === "/secrets") return new Response(JSON.stringify([...secrets.keys()].map((name) => ({ name, value: "digest" }))), { status: 200 });
      if (init.method === "PATCH") config = { ...config, ...body, smtp_pass: undefined };
      return new Response(JSON.stringify(config), { status: 200 });
    };
    const lines = [];
    const log = (line) => lines.push(line);
    const token = "sbp_secrettoken0000000000";
    const resendKey = "re_secretkey000000";
    const keys = { BREVO_API_KEY: "xkeysib-secret0000", MAILJET_API_KEY: "mjkey0000", MAILJET_SECRET_KEY: "mjsecret0000" };
    const hookSecret = "v1,whsec_" + Buffer.alloc(32, 7).toString("base64");
    const checked = [];
    const checkHook = async (uri, secret) => { checked.push({ uri, secret, at: calls.length }); return true; };
    let ready = { brevo: { ok: true, problems: [] }, mailjet: { ok: true, problems: [] } };
    const check = async ({ keys: k }) => Object.fromEntries(Object.entries(ready).filter(([name]) => (name === "brevo" ? k.BREVO_API_KEY : k.MAILJET_API_KEY)));
    const run = (extra = {}) => push({ ref: "ghqpznxqngvhmkiwcauj", token, resendKey, fetchImpl, log, makeSecret: () => hookSecret, checkHook, check, ...extra });

    // Resend alone: nothing about the hook is touched.
    const alone = await run();
    expect(alone).toMatchObject({ services: "resend", hook: "off" });
    expect(calls.some((c) => c.path.startsWith("/functions"))).toBe(false);

    // Brevo and Mailjet added, but the function isn't on the project yet.
    calls.length = 0;
    const waiting = await run({ keys });
    expect(waiting).toMatchObject({ services: "resend brevo mailjet", hook: "waiting for the function" });
    expect(secrets.get("BREVO_API_KEY")).toBe(keys.BREVO_API_KEY);
    expect(secrets.get("MAILJET_SECRET_KEY")).toBe(keys.MAILJET_SECRET_KEY);
    expect(secrets.get("AUTH_EMAIL_EXPIRES")).toBe("in 1 hour");
    expect(config.hook_send_email_enabled).toBeUndefined();

    // Once it is there, the hook is switched on with a new secret both sides know.
    functionThere = true;
    calls.length = 0;
    const on = await run({ keys });
    expect(on.hook).toBe("on");
    expect(on.changed).toContain("send email hook");
    expect(secrets.get("SEND_EMAIL_HOOK_SECRET")).toBe(hookSecret);
    expect(config).toMatchObject({ hook_send_email_enabled: true, hook_send_email_uri: "https://ghqpznxqngvhmkiwcauj.supabase.co/functions/v1/sendAuthEmail", hook_send_email_secrets: hookSecret });
    const secretPost = calls.findIndex((c) => c.method === "POST" && c.body.some((x) => x.name === "SEND_EMAIL_HOOK_SECRET"));
    const hookPatch = calls.findIndex((c) => c.method === "PATCH" && "hook_send_email_enabled" in c.body);
    expect(secretPost).toBeGreaterThan(-1);
    expect(secretPost).toBeLessThan(hookPatch); // the function knows the secret before Supabase uses it
    expect(checked).toEqual([{ uri: "https://ghqpznxqngvhmkiwcauj.supabase.co/functions/v1/sendAuthEmail", secret: hookSecret, at: secretPost + 1 }]);

    // A later run leaves a working hook and its secret alone.
    calls.length = 0;
    const again = await run({ keys, makeSecret: () => { throw new Error("no new secret wanted"); } });
    expect(again.hook).toBe("on");
    expect(again.changed).not.toContain("send email hook");

    // If the function never accepts the new secret, Supabase isn't switched over.
    config = { ...config, hook_send_email_enabled: false };
    secrets.delete("SEND_EMAIL_HOOK_SECRET");
    calls.length = 0;
    await expect(run({ keys, checkHook: async () => false })).rejects.toThrow(/didn't accept its new secret/);
    expect(calls.some((c) => c.method === "PATCH" && "hook_send_email_enabled" in c.body)).toBe(false);
    expect(config.hook_send_email_enabled).toBe(false);

    // A service that isn't ready (its domain not verified yet) isn't used, and the run says why.
    ready = { brevo: { ok: false, problems: ["mcsweenstransport.com isn't authenticated yet (its DNS records)"] }, mailjet: { ok: true, problems: [] } };
    secrets.delete("BREVO_API_KEY");
    calls.length = 0;
    const partly = await run({ keys });
    expect(partly).toMatchObject({ services: "resend mailjet", checks: "brevo:1 problem mailjet:ok" });
    expect(secrets.has("BREVO_API_KEY")).toBe(false);
    expect(lines.join("\n")).toContain("Brevo isn't ready, so it isn't used yet: mcsweenstransport.com isn't authenticated yet");

    // Mailjet needs both of its keys to count.
    expect(servicesFrom({ resendKey, keys: { MAILJET_API_KEY: "x" } })).toEqual(["resend"]);

    const printed = lines.join("\n");
    for (const secret of [token, resendKey, hookSecret, ...Object.values(keys)]) expect(printed).not.toContain(secret);
    expect(printed).toContain("sign-up codes go through them in turn");
  });

  it("check each service's key, domain and sender before using it, without sending anything", async () => {
    const from = "no-reply@mcsweenstransport.com";
    const answers = {
      "https://api.brevo.com/v3/senders/domains": { domains: [{ domain_name: "mcsweenstransport.com", authenticated: true, verified: true }] },
      "https://api.brevo.com/v3/senders": { senders: [{ email: from, active: true }] },
      "https://api.mailjet.com/v3/REST/dns": { Data: [{ Domain: "mcsweenstransport.com", SPFStatus: "OK", DKIMStatus: "Error" }] },
      "https://api.mailjet.com/v3/REST/sender?Limit=1000": { Data: [{ Email: "*@mcsweenstransport.com", Status: "Active" }] },
    };
    const seen = [];
    const fetchImpl = async (url, init) => {
      seen.push({ url, method: init.method, headers: init.headers });
      return new Response(JSON.stringify(answers[url] ?? {}), { status: answers[url] ? 200 : 404 });
    };
    const keys = { BREVO_API_KEY: "xkeysib-1", MAILJET_API_KEY: "mk", MAILJET_SECRET_KEY: "ms" };
    const result = await checkServices({ keys, from, fetchImpl });
    expect(result).toEqual({
      brevo: { ok: true, problems: [] },
      mailjet: { ok: false, problems: ["DKIM isn't confirmed yet (Mailjet says: Error)"] },
    });
    expect(seen.every((c) => c.method === "GET")).toBe(true);
    expect(seen.find((c) => c.url.includes("brevo")).headers["api-key"]).toBe("xkeysib-1");
    expect(seen.find((c) => c.url.includes("mailjet")).headers.Authorization).toBe("Basic " + Buffer.from("mk:ms").toString("base64"));

    // A refused key, a missing domain and an inactive sender are each named.
    const refusing = await checkServices({ keys: { BREVO_API_KEY: "bad" }, from, fetchImpl: async () => new Response("{}", { status: 401 }) });
    expect(refusing.brevo.problems).toEqual(["the key was refused (check it was copied whole)"]);
    answers["https://api.brevo.com/v3/senders/domains"] = { domains: [] };
    answers["https://api.brevo.com/v3/senders"] = { senders: [{ email: from, active: false }] };
    const notYet = await checkServices({ keys: { BREVO_API_KEY: "k" }, from, fetchImpl });
    expect(notYet.brevo.problems).toEqual(["mcsweenstransport.com isn't added under Senders, Domains & Dedicated IPs -> Domains", "the sender no-reply@mcsweenstransport.com isn't active yet"]);
    expect(await checkServices({ keys: {}, from, fetchImpl })).toEqual({});
  });

  it("check the hook with a call signed like Supabase's before pointing Supabase at it", async () => {
    const { signedBySupabase } = await import("./sendAuthEmailVerify.helper.js");
    const secret = "v1,whsec_" + Buffer.alloc(32, 3).toString("base64");
    const seen = [];
    let answer = 503;
    const fetchImpl = async (url, init) => {
      seen.push(await signedBySupabase(new Headers(init.headers), init.body, secret));
      return new Response("{}", { status: answer });
    };
    const sleep = async () => { answer = 200; };
    expect(await hookAccepts("https://x.supabase.co/functions/v1/sendAuthEmail", secret, { fetchImpl, tries: 3, sleep })).toBe(true);
    expect(seen).toEqual([true, true]);
    answer = 401;
    expect(await hookAccepts("https://x", secret, { fetchImpl, tries: 2, sleep: async () => {} })).toBe(false);
  });

  it("leave a note of how the run went in the project's API logs", () => {
    const url = new URL(reportUrl("ghqpznxqngvhmkiwcauj", { result: "failed", error: "x".repeat(900) }));
    expect(url.origin).toBe("https://ghqpznxqngvhmkiwcauj.supabase.co");
    expect(url.pathname).toBe("/auth/v1/health");
    expect(url.searchParams.get("tt_ci")).toBe("auth-emails");
    expect(url.searchParams.get("result")).toBe("failed");
    expect(url.searchParams.get("error")).toHaveLength(400);
  });
});
