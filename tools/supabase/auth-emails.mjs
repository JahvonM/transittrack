#!/usr/bin/env node
// McSween Transport's sign-in emails (step 7 of the move from Base44).
//
// Supabase Auth sends three emails for the app:
//   confirmation  the 6-digit code a new account types in on the sign-up screen
//   recovery      "Forgot password": a button to our /reset-password page
//   invite        an admin invited someone: a button to create their password
// The buttons carry the one-time key ({{ .TokenHash }}) to our own page, and
// nothing is used up until the person saves their new password there. So the
// link works in any browser or phone, and mail scanners that open links can't
// spend it first. ({{ .RedirectTo }} is the site the request came from.)
//
//   node tools/supabase/auth-emails.mjs --check           build them and check them
//   node tools/supabase/auth-emails.mjs --preview <dir>   write sample copies to look at
//   node tools/supabase/auth-emails.mjs --push            put them on the Supabase project
//
// --push runs in the "Supabase sign-in emails" GitHub workflow with the
// SUPABASE_ACCESS_TOKEN secret the functions deploy already uses. It also keeps
// both sites on Supabase's redirect list and the sign-up code at 6 digits (the
// sign-up screen has 6 boxes), and new passwords at least as long as the app's
// screens ask for (src/lib/passwordRules.js). Once a RESEND_API_KEY secret is there as well,
// the emails go out through Resend from no-reply@mcsweenstransport.com and the
// functions get the same key. It never prints a secret.
//
// Supabase only lets a free project change these emails once it sends them
// through its own email service, so until Resend is set up the emails wait
// (the run says so) and only the redirect list and code length are set.
//
// When it finishes it also leaves a one-line note in the project's API logs (a
// request to /auth/v1/health?tt_ci=auth-emails&...): ok or the error, and what
// changed. That way whoever looks after the project can see how the last run
// went from the Supabase logs, without opening GitHub. The note never holds a
// secret.
//
// Changing a word here and saving is enough: the workflow puts it live.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHmac, randomBytes } from 'node:crypto';
import { MIN_PASSWORD_LENGTH } from '../../src/lib/passwordRules.js';

// Where the app is opened. The Base44 address stays on the list: the tablets,
// phone app and desktop app open it until they are rebuilt (step 8).
export const SITES = ['https://new.mcsweenstransport.com', 'https://app.mcsweenstransport.com'];
export const LOGO_URL = 'https://app.mcsweenstransport.com/brand/icon-192.png?v=mcsween1';
export const CODE_LENGTH = 6;
const SENDER_NAME = 'McSween Transport';
const DEFAULT_FROM = 'no-reply@mcsweenstransport.com';

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "'SFMono-Regular',Menlo,Consolas,'Liberation Mono',monospace";
const C = {
  page: '#eef2f5', card: '#ffffff', ink: '#0f172a', text: '#334155', muted: '#64748b',
  teal: '#016f83', line: '#e2e8f0', codeBg: '#f1f5f9',
};

// "in 1 hour" from Supabase's code lifetime in seconds.
export function expiresText(seconds) {
  const s = Number(seconds);
  if (!Number.isFinite(s) || s <= 0) return 'in 1 hour';
  if (s % 3600 === 0) { const h = s / 3600; return `in ${h} hour${h === 1 ? '' : 's'}`; }
  const m = Math.max(1, Math.round(s / 60));
  return `in ${m} minute${m === 1 ? '' : 's'}`;
}

const p = (html, style = '') =>
  `<p style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:1.55;color:${C.text};${style}">${html}</p>`;

function button(href, label) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;">
<tr><td align="center" bgcolor="${C.teal}" style="border-radius:10px;background:${C.teal};">
<a href="${href}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:16px;font-weight:700;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:10px;">${label}</a>
</td></tr></table>`;
}

function codeBox(code) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;">
<tr><td align="center" bgcolor="${C.codeBg}" style="background:${C.codeBg};border-radius:12px;padding:18px 12px 18px 22px;font-family:${MONO};font-size:34px;font-weight:700;letter-spacing:10px;color:${C.ink};">${code}</td></tr></table>`;
}

function fallback(href) {
  return p(`Button not working? Copy this into your browser:<br><a href="${href}" target="_blank" style="color:${C.teal};word-break:break-all;">${href}</a>`,
    `font-size:13px;color:${C.muted};margin:0;`);
}

function page({ title, preheader, heading, body, footnote }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.page};">${preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.page}" style="background:${C.page};">
<tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
<tr><td align="center" style="padding:0 0 12px;">
<img src="${LOGO_URL}" width="72" height="72" alt="" style="display:block;width:72px;height:72px;border:0;border-radius:16px;">
</td></tr>
<tr><td align="center" style="padding:0 0 20px;font-family:${FONT};font-size:20px;font-weight:800;letter-spacing:-0.2px;color:${C.ink};">McSween <span style="color:${C.teal};">Transport</span></td></tr>
<tr><td bgcolor="${C.card}" style="background:${C.card};border:1px solid ${C.line};border-radius:16px;padding:32px 28px;">
<h1 style="margin:0 0 12px;font-family:${FONT};font-size:22px;line-height:1.3;font-weight:700;color:${C.ink};">${heading}</h1>
${body}
</td></tr>
<tr><td align="center" style="padding:20px 16px 0;font-family:${FONT};font-size:13px;line-height:1.5;color:${C.muted};">${footnote}</td></tr>
<tr><td align="center" style="padding:12px 16px 0;font-family:${FONT};font-size:12px;line-height:1.5;color:${C.muted};">McSween Transport &middot; Grenada<br>This message was sent automatically. Replies aren&#39;t read.</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
}

// The link in a reset or invite email: our page, with the one-time key.
const pageLink = (type) => `{{ .RedirectTo }}/reset-password?token={{ .TokenHash }}&amp;type=${type}`;

export function buildEmails({ expires = 'in 1 hour' } = {}) {
  const reset = pageLink('recovery');
  const invite = pageLink('invite');
  return {
    confirmation: {
      subject: 'Your McSween Transport sign-up code',
      html: page({
        title: 'Your sign-up code',
        preheader: 'Enter this code to finish creating your account.',
        heading: 'Confirm your email',
        body: p('Enter this code on the sign-up screen to finish creating your McSween Transport account.')
          + codeBox('{{ .Token }}')
          + p(`The code expires ${expires}.`, `font-size:14px;color:${C.muted};margin:0;`),
        footnote: 'Didn&#39;t try to sign up? You can ignore this email.',
      }),
    },
    recovery: {
      subject: 'Reset your McSween Transport password',
      html: page({
        title: 'Reset your password',
        preheader: 'Choose a new password for your McSween Transport account.',
        heading: 'Reset your password',
        body: p('We got a request to reset the password for your McSween Transport account. Tap the button to choose a new one.')
          + button(reset, 'Choose a new password')
          + p(`The link works once and expires ${expires}. You can open it on any phone or computer.`, `font-size:14px;color:${C.muted};`)
          + fallback(reset),
        footnote: 'Didn&#39;t ask for this? You can ignore this email. Your password stays the same.',
      }),
    },
    invite: {
      subject: 'You’re invited to McSween Transport',
      html: page({
        title: 'You’re invited',
        preheader: 'Create your password to start using McSween Transport.',
        heading: 'You’re invited',
        body: p('You’ve been added to McSween Transport. Tap the button to create your password, then sign in with this email address.')
          + button(invite, 'Create your password')
          + p(`The link works once and expires ${expires}.`, `font-size:14px;color:${C.muted};`)
          + fallback(invite),
        footnote: 'Not expecting this? You can ignore this email.',
      }),
    },
  };
}

// The emails the sendAuthEmail hook sends (base44/functions/sendAuthEmail):
// the same three, plus a plain sign-in code for the rarer kinds of code email.
// '%EXPIRES%' is filled in by the hook (AUTH_EMAIL_EXPIRES, set by --push).
export const HOOK_EXPIRES = '%EXPIRES%';
export function buildHookEmails() {
  return {
    ...buildEmails({ expires: HOOK_EXPIRES }),
    code: {
      subject: 'Your McSween Transport code',
      html: page({
        title: 'Your code',
        preheader: 'Enter this code in the McSween Transport app.',
        heading: 'Your code',
        body: p('Enter this code in the McSween Transport app to carry on.')
          + codeBox('{{ .Token }}')
          + p(`The code expires ${HOOK_EXPIRES}.`, `font-size:14px;color:${C.muted};margin:0;`),
        footnote: 'Didn&#39;t ask for a code? You can ignore this email.',
      }),
    },
  };
}

// base44/shared/authEmailTemplates.ts holds them for the hook. It is written
// by --emit and checked by --check, so it can't drift from the emails here.
export const HOOK_TEMPLATES_FILE = new URL('../../base44/shared/authEmailTemplates.ts', import.meta.url);
export function hookTemplatesSource() {
  return `// Generated by tools/supabase/auth-emails.mjs: run node tools/supabase/auth-emails.mjs --emit
// after changing the emails there. Don't edit this file.
// The sign-in emails the sendAuthEmail hook sends, with Supabase's {{ .Token }},
// {{ .TokenHash }} and {{ .RedirectTo }} left in for the hook to fill.

export const AUTH_EMAIL_SITES: string[] = ${JSON.stringify(SITES)};
export const AUTH_EMAIL_EXPIRES = ${JSON.stringify(HOOK_EXPIRES)};
export const AUTH_EMAILS: Record<string, { subject: string; html: string }> = ${JSON.stringify(buildHookEmails(), null, 2)};
`;
}

// Problems with the built emails (an empty list means they're fine).
export function checkEmails(emails) {
  const problems = [];
  const need = {
    confirmation: ['{{ .Token }}'],
    recovery: ['{{ .TokenHash }}', '/reset-password?token=', 'type=recovery'],
    invite: ['{{ .TokenHash }}', '/reset-password?token=', 'type=invite'],
  };
  for (const [kind, words] of Object.entries(need)) {
    const email = emails[kind];
    if (!email?.subject || !email?.html) { problems.push(`${kind}: missing`); continue; }
    for (const w of words) if (!email.html.includes(w)) problems.push(`${kind}: no ${w}`);
    if (email.html.includes('ConfirmationURL')) problems.push(`${kind}: uses ConfirmationURL (spent by mail scanners)`);
    if (/<script/i.test(email.html)) problems.push(`${kind}: has a script`);
    if (!email.html.includes(LOGO_URL)) problems.push(`${kind}: no logo`);
    if (email.html.length > 40_000) problems.push(`${kind}: too long`);
    const opens = (email.html.match(/\{\{/g) || []).length;
    const closes = (email.html.match(/\}\}/g) || []).length;
    if (opens !== closes) problems.push(`${kind}: unbalanced {{ }}`);
    if (/\{\{(?!\s*\.(Token|TokenHash|RedirectTo|SiteURL|Email)\s*\}\})/.test(email.html)) problems.push(`${kind}: unknown template value`);
  }
  return problems;
}

// Every redirect the app uses stays allowed; nothing already there is removed.
export function mergeAllowList(value) {
  const have = String(value || '').split(',').map((s) => s.trim().replace(/\\/g, '')).filter(Boolean);
  const want = SITES.flatMap((s) => [s, `${s}/**`]);
  return [...new Set([...have, ...want])].join(',');
}

// Resend's SMTP settings for Supabase Auth.
export function smtpSettings({ key, from = '' }) {
  return {
    smtp_host: 'smtp.resend.com',
    smtp_port: '465', // Supabase wants the port as text
    smtp_user: 'resend',
    smtp_pass: key,
    smtp_admin_email: from || DEFAULT_FROM,
    smtp_sender_name: SENDER_NAME,
  };
}

// Sign-in emails the project may send in an hour once it has its own sender.
// (Supabase drops this to 2 when the sender changes; Resend's free plan allows
// 100 a day.)
export const EMAILS_PER_HOUR = 30;

// What has to change on the project's Auth settings (pass no emails to leave
// them alone; `sender` says the project sends through its own email service).
export function planAuthConfig(current, { emails = {}, sender = false } = {}) {
  const patch = {};
  for (const [kind, { subject, html }] of Object.entries(emails)) {
    const contentKey = `mailer_templates_${kind}_content`;
    const subjectKey = `mailer_subjects_${kind}`;
    if ((current[subjectKey] ?? null) !== subject) patch[subjectKey] = subject;
    if ((current[contentKey] ?? null) !== html) patch[contentKey] = html;
  }
  const allow = mergeAllowList(current.uri_allow_list);
  if (allow !== String(current.uri_allow_list || '')) patch.uri_allow_list = allow;
  if ('mailer_otp_length' in current && Number(current.mailer_otp_length) !== CODE_LENGTH) patch.mailer_otp_length = CODE_LENGTH;
  // Supabase refuses a new password shorter than this (sign-up, reset, change).
  if ('password_min_length' in current && Number(current.password_min_length) !== MIN_PASSWORD_LENGTH) {
    patch.password_min_length = MIN_PASSWORD_LENGTH;
  }
  // ...and one that has turned up in a data breach (checked against
  // HaveIBeenPwned without sending the password; needs the Pro plan).
  if ('password_hibp_enabled' in current && current.password_hibp_enabled !== true) patch.password_hibp_enabled = true;
  if (sender && 'rate_limit_email_sent' in current && !(Number(current.rate_limit_email_sent) >= EMAILS_PER_HOUR)) {
    patch.rate_limit_email_sent = EMAILS_PER_HOUR;
  }
  return patch;
}

// The sign-up code hook (base44/functions/sendAuthEmail): once two or more
// free email services are set up, Supabase hands its emails to that function,
// which tries the services in turn, instead of sending them through Resend
// alone. It is switched on only once the function is on the project.
export const HOOK_FUNCTION = 'sendAuthEmail';
export const hookUri = (ref) => `https://${ref}.supabase.co/functions/v1/${HOOK_FUNCTION}`;
const newHookSecret = () => `v1,whsec_${randomBytes(32).toString('base64')}`;

// Before Supabase is pointed at the hook: a call signed like Supabase's, for a
// notice the hook answers without sending anything. A 200 means the function
// is there and has the new secret. Tried for about a minute.
export async function hookAccepts(uri, secret, { fetchImpl = fetch, tries = 12, waitMs = 5000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const key = Buffer.from(secret.replace(/^v1,/, '').replace(/^whsec_/, ''), 'base64');
  for (let i = 0; i < tries; i++) {
    const id = `msg_check_${randomBytes(8).toString('hex')}`;
    const at = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({ user: { email: 'check@mcsweenstransport.com' }, email_data: { email_action_type: 'hook_check_notification' } });
    const signature = createHmac('sha256', key).update(`${id}.${at}.${body}`).digest('base64');
    const res = await fetchImpl(uri, { method: 'POST', headers: { 'Content-Type': 'application/json', 'webhook-id': id, 'webhook-timestamp': at, 'webhook-signature': `v1,${signature}` }, body }).catch(() => null);
    await res?.text().catch(() => '');
    if (res?.status === 200) return true;
    if (i < tries - 1) await sleep(waitMs);
  }
  return false;
}

// The free email services whose keys this run has, in the order they're tried.
export function servicesFrom({ resendKey = '', keys = {} } = {}) {
  return [
    resendKey && 'resend',
    keys.BREVO_API_KEY && 'brevo',
    keys.MAILJET_API_KEY && keys.MAILJET_SECRET_KEY && 'mailjet',
  ].filter(Boolean);
}

// Before a service is used: its key works, it shows the domain as verified
// and the sending address as active. Only reads; sends nothing. Returns
// { brevo: { ok, problems }, mailjet: { ok, problems } } for the services
// whose keys this run has.
export async function checkServices({ keys = {}, from = DEFAULT_FROM, fetchImpl = fetch } = {}) {
  const domain = String(from).split('@')[1] || 'mcsweenstransport.com';
  const out = {};
  const get = async (url, headers) => {
    try {
      const res = await fetchImpl(url, { method: 'GET', headers: { Accept: 'application/json', ...headers } });
      const text = await res.text().catch(() => '');
      let json = null;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: res.status, json };
    } catch { return { status: 0, json: null }; }
  };
  const refused = (status) => (status === 401 || status === 403 ? 'the key was refused (check it was copied whole)' : `the service didn't answer properly (${status || 'no answer'})`);
  if (keys.BREVO_API_KEY) {
    const h = { 'api-key': keys.BREVO_API_KEY };
    const problems = [];
    const domains = await get('https://api.brevo.com/v3/senders/domains', h);
    if (domains.status !== 200) problems.push(refused(domains.status));
    else {
      const d = (domains.json?.domains || []).find((x) => String(x?.domain_name || '').toLowerCase() === domain);
      if (!d) problems.push(`${domain} isn't added under Senders, Domains & Dedicated IPs -> Domains`);
      else if (d.authenticated !== true) problems.push(`${domain} isn't authenticated yet (its DNS records)`);
      const senders = await get('https://api.brevo.com/v3/senders', h);
      const sender = (senders.json?.senders || []).find((x) => String(x?.email || '').toLowerCase() === from);
      if (senders.status !== 200) problems.push(refused(senders.status));
      else if (!sender) problems.push(`${from} isn't added as a sender`);
      else if (sender.active !== true) problems.push(`the sender ${from} isn't active yet`);
    }
    out.brevo = { ok: problems.length === 0, problems };
  }
  if (keys.MAILJET_API_KEY && keys.MAILJET_SECRET_KEY) {
    const h = { Authorization: `Basic ${Buffer.from(`${keys.MAILJET_API_KEY}:${keys.MAILJET_SECRET_KEY}`).toString('base64')}` };
    const problems = [];
    const dns = await get('https://api.mailjet.com/v3/REST/dns', h);
    if (dns.status !== 200) problems.push(refused(dns.status));
    else {
      const d = (dns.json?.Data || []).find((x) => String(x?.Domain || '').toLowerCase() === domain);
      if (!d) problems.push(`${domain} isn't added as a sender domain`);
      else {
        if (d.SPFStatus !== 'OK') problems.push(`SPF isn't confirmed yet (Mailjet says: ${d.SPFStatus || 'not checked'})`);
        if (d.DKIMStatus !== 'OK') problems.push(`DKIM isn't confirmed yet (Mailjet says: ${d.DKIMStatus || 'not checked'})`);
      }
      const senders = await get('https://api.mailjet.com/v3/REST/sender?Limit=1000', h);
      const active = (senders.json?.Data || []).filter((x) => x?.Status === 'Active').map((x) => String(x?.Email || '').toLowerCase());
      if (senders.status !== 200) problems.push(refused(senders.status));
      else if (!active.includes(from) && !active.includes(`*@${domain}`)) problems.push(`${from} (or the whole domain) isn't an active sender yet`);
    }
    out.mailjet = { ok: problems.length === 0, problems };
  }
  return out;
}

export async function push({ ref, token, resendKey = '', keys = {}, from = '', fetchImpl = fetch, log = console.log, makeSecret = newHookSecret, checkHook = hookAccepts, check = checkServices }) {
  if (!/^[a-z0-9]{20}$/.test(String(ref || ''))) throw new Error('PROJECT_REF is not a Supabase project ref');
  const hidden = [token, resendKey, ...Object.values(keys)].filter(Boolean);
  const hide = (text) => hidden.reduce((t, s) => t.split(s).join('***'), String(text));
  const call = async (method, path, body) => {
    const res = await fetchImpl(`https://api.supabase.com/v1/projects/${ref}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Supabase ${method} ${path} answered ${res.status}: ${hide(text).slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };

  let current = await call('GET', '/config/auth');
  const emails = buildEmails({ expires: expiresText(current.mailer_otp_exp) });
  const problems = checkEmails(emails);
  if (problems.length) throw new Error(`The emails failed their checks: ${problems.join('; ')}`);
  // The sender goes first: Supabase refuses changed emails from a free project
  // that still sends through its built-in email.
  const changed = [];
  if (resendKey) {
    const smtp = smtpSettings({ key: resendKey, from });
    await call('PATCH', '/config/auth', smtp);
    await call('POST', '/secrets', [{ name: 'RESEND_API_KEY', value: resendKey }]);
    changed.push('smtp');
    log(`Emails now go out through Resend from ${smtp.smtp_admin_email}; the functions have the same key.`);
    current = await call('GET', '/config/auth'); // changing the sender changes other settings too
  }
  const sender = Boolean(current.smtp_host);
  const want = sender ? emails : {};
  const patch = planAuthConfig(current, { emails: want, sender });
  if (Object.keys(patch).length) await call('PATCH', '/config/auth', patch);
  changed.push(...Object.keys(patch));

  // The other free email services' keys go to the functions, which send
  // through each in turn (base44/shared/emailProviders.ts), once each one's
  // key works and it shows the domain and sender as ready.
  const checks = await check({ keys, from: (from || DEFAULT_FROM).toLowerCase(), fetchImpl });
  for (const [name, result] of Object.entries(checks)) {
    const label = name === 'brevo' ? 'Brevo' : 'Mailjet';
    if (result.ok) log(`${label}: the key works, the domain is verified and the sender is active.`);
    else log(`::warning::${label} isn't ready, so it isn't used yet: ${result.problems.join('; ')}. Fix that, then run this again.`);
  }
  const ready = { ...keys };
  if (checks.brevo && !checks.brevo.ok) ready.BREVO_API_KEY = '';
  if (checks.mailjet && !checks.mailjet.ok) { ready.MAILJET_API_KEY = ''; ready.MAILJET_SECRET_KEY = ''; }
  const services = servicesFrom({ resendKey, keys: ready });
  const more = [];
  if (services.includes('brevo')) more.push({ name: 'BREVO_API_KEY', value: keys.BREVO_API_KEY });
  if (services.includes('mailjet')) more.push({ name: 'MAILJET_API_KEY', value: keys.MAILJET_API_KEY }, { name: 'MAILJET_SECRET_KEY', value: keys.MAILJET_SECRET_KEY });
  if (more.length) {
    await call('POST', '/secrets', [...more, { name: 'AUTH_EMAIL_EXPIRES', value: expiresText(current.mailer_otp_exp) }]);
    changed.push('email services');
  }
  let hook = current.hook_send_email_enabled === true ? 'on' : 'off';
  const uri = hookUri(ref);
  if (services.length >= 2) {
    const res = await fetchImpl(`https://api.supabase.com/v1/projects/${ref}/functions/${HOOK_FUNCTION}`, { method: 'GET', headers: { Authorization: `Bearer ${token}` } });
    await res.text().catch(() => '');
    if (res.status === 404) {
      hook = 'waiting for the function';
      log(`Sign-up codes stay with Supabase's sender until the ${HOOK_FUNCTION} function is on the project (the "Supabase functions" workflow puts it there; this runs again after it).`);
    } else if (!res.ok) {
      throw new Error(`Supabase GET /functions/${HOOK_FUNCTION} answered ${res.status}`);
    } else {
      const names = new Set(((await call('GET', '/secrets')) || []).map((x) => x?.name));
      if (!names.has('SEND_EMAIL_HOOK_SECRET') || current.hook_send_email_enabled !== true || current.hook_send_email_uri !== uri) {
        // A new secret, known only to Supabase and the function; never printed.
        const secret = makeSecret();
        hidden.push(secret);
        await call('POST', '/secrets', [{ name: 'SEND_EMAIL_HOOK_SECRET', value: secret }]);
        // Supabase is pointed at the hook only once the function accepts the
        // secret, so no sign-up is turned away while it picks it up.
        if (!(await checkHook(uri, secret, { fetchImpl }))) {
          throw new Error(`The ${HOOK_FUNCTION} function didn't accept its new secret within a minute; sign-up codes stay with Supabase's sender. Run this again in a few minutes.`);
        }
        await call('PATCH', '/config/auth', { hook_send_email_enabled: true, hook_send_email_uri: uri, hook_send_email_secrets: secret });
        changed.push('send email hook');
      }
      hook = 'on';
    }
  }
  log(changed.length ? `Changed: ${changed.join(', ')}` : 'Everything was already up to date.');
  if (!sender) {
    log('::warning::The new emails wait for Resend: Supabase only lets a free project change its emails once it sends them itself. Add the RESEND_API_KEY repository secret.');
  }

  const after = await call('GET', '/config/auth');
  const left = Object.keys(planAuthConfig(after, { emails: want, sender }));
  if (hook === 'on' && (after.hook_send_email_enabled !== true || after.hook_send_email_uri !== uri)) left.push('hook_send_email_enabled', 'hook_send_email_uri');
  if (left.length) throw new Error(`Supabase did not keep: ${left.join(', ')}`);
  log(`Redirects allowed: ${String(after.uri_allow_list || '').split(',').join(' ')}`);
  log(`Site URL: ${after.site_url || '(none)'}; sign-up code: ${after.mailer_otp_length ?? '?'} digits, lasts ${expiresText(after.mailer_otp_exp).replace(/^in /, '')}`);
  log(`New passwords: at least ${after.password_min_length ?? '?'} characters; leaked passwords ${after.password_hibp_enabled ? 'refused' : 'allowed'}`);
  log(`Sending through: ${after.smtp_host ? after.smtp_host : 'Supabase\'s built-in email (team members only)'}`);
  log(`Email services set up: ${services.join(', ') || 'none'}; sign-up codes ${hook === 'on' ? 'go through them in turn (sendAuthEmail)' : `use Supabase's sender${services.length < 2 ? ' (a second service switches the hook on)' : ''}`}`);
  return {
    services: services.join(' ') || 'none',
    hook,
    checks: Object.entries(checks).map(([name, r]) => `${name}:${r.ok ? 'ok' : r.problems.length + ' problem' + (r.problems.length === 1 ? '' : 's')}`).join(' ') || 'none',
    changed,
    templates: sender ? 'live' : 'waiting for Resend',
    otp: after.mailer_otp_length ?? '?',
    smtp: after.smtp_host ? 'custom' : 'built-in',
    perHour: after.rate_limit_email_sent ?? '?',
    minPassword: after.password_min_length ?? '?',
    leaked: after.password_hibp_enabled ? 'refused' : 'allowed',
    redirects: String(after.uri_allow_list || '').split(',').filter(Boolean).length,
  };
}

// The note this run leaves in the project's API logs (see the top of the file).
export function reportUrl(ref, fields) {
  const q = new URLSearchParams({ tt_ci: 'auth-emails' });
  for (const [k, v] of Object.entries(fields)) q.set(k, String(v).slice(0, 400));
  return `https://${ref}.supabase.co/auth/v1/health?${q}`;
}

async function report(ref, fields, fetchImpl = fetch) {
  if (!/^[a-z0-9]{20}$/.test(String(ref || ''))) return;
  await fetchImpl(reportUrl(ref, fields), { method: 'GET' }).then((r) => r.body?.cancel()).catch(() => {});
}

// Sample values, for --preview only.
function sample(html) {
  return html
    .replaceAll('{{ .RedirectTo }}', SITES[0])
    .replaceAll('{{ .TokenHash }}', 'pkce_3f9c1e0b7d2a4c6e8f0a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2')
    .replaceAll('{{ .Token }}', '482913')
    .replaceAll('{{ .Email }}', 'driver@example.com');
}

async function main(argv) {
  if (argv.includes('--emit')) {
    writeFileSync(HOOK_TEMPLATES_FILE, hookTemplatesSource());
    console.log('Wrote base44/shared/authEmailTemplates.ts. Run node tools/supabase/build-functions.mjs next.');
    return;
  }
  if (argv.includes('--check')) {
    const problems = checkEmails(buildEmails());
    let current = '';
    try { current = readFileSync(HOOK_TEMPLATES_FILE, 'utf8'); } catch { /* missing */ }
    if (current !== hookTemplatesSource()) problems.push('base44/shared/authEmailTemplates.ts is out of date: run node tools/supabase/auth-emails.mjs --emit');
    if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
    console.log('The sign-in emails build and pass their checks.');
    return;
  }
  const at = argv.indexOf('--preview');
  if (at >= 0) {
    const dir = argv[at + 1] || 'email-preview';
    mkdirSync(dir, { recursive: true });
    for (const [kind, { subject, html }] of Object.entries(buildEmails())) {
      writeFileSync(join(dir, `${kind}.html`), sample(html));
      console.log(`${kind}.html  "${subject}"`);
    }
    return;
  }
  if (argv.includes('--push')) {
    const ref = process.env.PROJECT_REF;
    const token = process.env.SUPABASE_ACCESS_TOKEN || '';
    const resendKey = process.env.RESEND_API_KEY || '';
    const keys = {
      BREVO_API_KEY: process.env.BREVO_API_KEY || '',
      MAILJET_API_KEY: process.env.MAILJET_API_KEY || '',
      MAILJET_SECRET_KEY: process.env.MAILJET_SECRET_KEY || '',
    };
    if (!token) {
      console.log('::notice::Skipped: add the SUPABASE_ACCESS_TOKEN repository secret.');
      await report(ref, { result: 'skipped', why: 'no SUPABASE_ACCESS_TOKEN secret' });
      return;
    }
    try {
      const done = await push({ ref, token, resendKey, keys, from: process.env.EMAIL_FROM || '' });
      await report(ref, {
        result: done.templates === 'live' ? 'ok' : 'waiting-for-resend',
        changed: done.changed.join(' ') || 'nothing', templates: done.templates, services: done.services, hook: done.hook, checks: done.checks, otp: done.otp, smtp: done.smtp, perHour: done.perHour, minPassword: done.minPassword, leaked: done.leaked, redirects: done.redirects,
      });
    } catch (error) {
      const hide = (t) => [token, resendKey, ...Object.values(keys)].filter(Boolean).reduce((s, x) => s.split(x).join('***'), String(t));
      await report(ref, { result: 'failed', error: hide(error?.message || error) });
      throw error;
    }
    return;
  }
  console.log('Use --check, --emit, --preview <dir> or --push');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main(process.argv.slice(2)).catch((error) => { console.error(error.message || error); process.exit(1); });
}
