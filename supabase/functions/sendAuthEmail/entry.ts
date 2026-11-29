import { createClientFromRequest } from '../_shared/base44-compat.ts';
import { secrets } from '../_shared/base44-compat.ts';
import { AUTH_EMAILS, AUTH_EMAIL_EXPIRES, AUTH_EMAIL_SITES } from '../_shared/authEmailTemplates.ts';
import { emailWithPolicy } from '../_shared/notificationPolicy.ts';

// Supabase Auth's Send Email Hook. Instead of sending its emails (the sign-up
// code, password reset and invitation) itself, Supabase hands each one to this
// function, which sends it like every other email the app sends: through the
// free email services in turn (base44/shared/emailProviders.ts), so a code
// still goes out when one service has run out for the day. On 25 November
// 2026 sixteen people couldn't sign up because the only service had.
//
// Only Supabase may call it: each call is signed with the hook's secret
// (Standard Webhooks: webhook-id, webhook-timestamp, webhook-signature) and
// anything else is turned away. The secret is SEND_EMAIL_HOOK_SECRET
// ("v1,whsec_<base64>", several allowed with | between them while one is
// replaced). tools/supabase/auth-emails.mjs --push switches the hook on.
//
// The emails are the ones in tools/supabase/auth-emails.mjs (generated into
// base44/shared/authEmailTemplates.ts), so they read the same as before. Each
// one shows in Admin -> Notifications -> Sign-in emails, which can't be
// switched off.

const MAX_BODY = 64 * 1024;
const MAX_AGE_SECONDS = 5 * 60;
// Supabase waits only a few seconds for the hook; every service tried has to
// fit in this.
const SEND_WITHIN_MS = 3500;

// Which email each kind of request gets.
const KIND: Record<string, string> = {
  signup: 'confirmation', recovery: 'recovery', invite: 'invite',
  magiclink: 'code', reauthentication: 'code',
};

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

// The error Supabase passes on to the app. "Error sending" is what the app's
// sign-up screen recognises (src/api/backend.supabase.js, emailError).
function refuse(status: number, message: string) {
  return Response.json({ error: { http_code: status, message } }, { status });
}

function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// True when Supabase signed this call with one of the hook's secrets.
export async function signedBySupabase(headers: Headers, body: string, secretList: string, nowMs = Date.now()) {
  const id = headers.get('webhook-id') || '';
  const stamp = headers.get('webhook-timestamp') || '';
  const given = (headers.get('webhook-signature') || '').split(' ').filter((s) => s.startsWith('v1,')).map((s) => s.slice(3));
  const seconds = Number(stamp);
  if (!id || !given.length || !/^\d{1,12}$/.test(stamp) || Math.abs(nowMs / 1000 - seconds) > MAX_AGE_SECONDS) return false;
  const signed = new TextEncoder().encode(`${id}.${stamp}.${body}`);
  for (const secret of String(secretList || '').split('|').map((s) => s.trim()).filter(Boolean)) {
    let raw: Uint8Array;
    try { raw = Uint8Array.from(atob(secret.replace(/^v1,/, '').replace(/^whsec_/, '')), (c) => c.charCodeAt(0)); } catch { continue; }
    if (raw.length < 16) continue;
    const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, signed));
    const expected = btoa(String.fromCharCode(...mac));
    if (given.some((g) => sameText(g, expected))) return true;
  }
  return false;
}

// One of the app's own sites, for the reset and invite links: the site the
// person asked from when it is one of ours, otherwise the app.
export function siteFor(redirectTo: unknown) {
  try {
    const origin = new URL(String(redirectTo || '')).origin;
    if (AUTH_EMAIL_SITES.includes(origin)) return origin;
  } catch { /* not a link */ }
  return AUTH_EMAIL_SITES[AUTH_EMAIL_SITES.length - 1];
}

// The email for this request, or null when it isn't one the app sends.
export function authEmail(action: string, data: { token?: string; token_hash?: string; redirect_to?: string }, expires: string) {
  const kind = KIND[action];
  const template = kind ? AUTH_EMAILS[kind] : null;
  if (!template) return null;
  const token = String(data.token || '');
  const hash = String(data.token_hash || '');
  if ((kind === 'confirmation' || kind === 'code') && !/^\d{4,10}$/.test(token)) return null;
  if ((kind === 'recovery' || kind === 'invite') && !/^[A-Za-z0-9_-]{8,200}$/.test(hash)) return null;
  const fill = (text: string) => text
    .replaceAll('{{ .Token }}', esc(token))
    .replaceAll('{{ .TokenHash }}', esc(encodeURIComponent(hash)))
    .replaceAll('{{ .RedirectTo }}', esc(siteFor(data.redirect_to)))
    .replaceAll(AUTH_EMAIL_EXPIRES, esc(expires));
  return { subject: fill(template.subject), html: fill(template.html) };
}

export default async function(req: Request) {
  if (req.method !== 'POST') return refuse(405, 'Not allowed');
  const body = await req.text();
  if (body.length > MAX_BODY) return refuse(413, 'Too large');
  if (!(await signedBySupabase(req.headers, body, String(secrets.get('SEND_EMAIL_HOOK_SECRET') || '')))) return refuse(401, 'Not allowed');
  let payload: { user?: { email?: string }; email_data?: { email_action_type?: string; token?: string; token_hash?: string; redirect_to?: string } };
  try { payload = JSON.parse(body); } catch { return refuse(400, 'Not a hook request'); }
  const to = String(payload?.user?.email || '').trim();
  const data = payload?.email_data || {};
  const action = String(data.email_action_type || '');
  // Supabase's own notices (password or email changed, and so on): the app
  // sends its own password-changed email, so these are left out.
  if (/_notification$/.test(action)) return Response.json({});
  if (!/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(to) || to.length > 254) return refuse(400, 'No email address to send to');
  if (action.startsWith('email_change')) return refuse(400, "Changing an account's email address isn't available");
  const email = authEmail(action, data, String(secrets.get('AUTH_EMAIL_EXPIRES') || 'in 1 hour'));
  if (!email) return refuse(400, `Unknown email: ${action.slice(0, 40)}`);
  const base44 = createClientFromRequest(req);
  const result = await emailWithPolicy(base44, 'sign_in_email', [{ email: to }],
    () => base44.asServiceRole.integrations.Core.SendEmail({ to, subject: email.subject, body: email.html, from_name: 'McSween Transport', timeout_ms: SEND_WITHIN_MS }),
    { title: email.subject }).catch(() => ({ sent: 0 }));
  if (!result.sent) return refuse(500, 'Error sending email: no email service could send it just now');
  return Response.json({});
}
