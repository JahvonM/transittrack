import { reserveAttempt } from '../../shared/atomicOps.ts';
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { emailWithPolicy } from '../../shared/notificationPolicy.ts';
import { IT_SUPPORT_EMAIL } from '../../shared/contactEmails.ts';
import { isMainAdmin } from '../../shared/mainAdmin.ts';

const HOUR_MS = 60 * 60 * 1000;
// This endpoint is callable without a login, so cap what it can do per hour
// no matter how many distinct messages arrive.
const MAX_EMAILS_PER_HOUR = 5;
const MAX_RECORDS_PER_HOUR = 200;
const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
// This endpoint is anonymous, so everything it echoes into an alert email is
// untrusted text: strip control characters and angle brackets, and present the
// error as an indented, clearly-labelled quote so it can't impersonate the
// alert or smuggle in extra fields/links of its own.
const sanitize = (v, n) => clip(v, n).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/[<>]/g, '').trim();
const quote = (v, n) => clip(v, n).split(/\r?\n/).map((line) => `    | ${sanitize(line, n)}`).join('\n');
// Microsoft's link checker (Outlook "Safe Links") opens links from emails in
// its own browser; its code leaves this message behind. Not a person, not ours.
const LINK_CHECKER_NOISE = /^Object Not Found Matching Id:\d+, MethodName:\w+, ParamCount:\d+$/;
// What the person saw, by where the app caught the error.
const WHAT_THEY_SAW = {
  boundary: 'The person saw a "Something went wrong" screen with a reload button.',
  style: "A style file didn't load in their browser (blocked, or a bad connection), so the screen opened without some of its look. It kept working.",
};
const AREAS = ['Admin', 'Passenger app', 'Driver tablet', 'Boarding tablet', 'Driver phone app', 'Company manager', 'Mechanic'];
const STEP_TYPES = ['page', 'tap', 'server', 'network', 'error'];
// What the app says happened before the error: at most 25 short steps.
function cleanBreadcrumbs(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(-25).filter((b) => b && typeof b === 'object').map((b) => ({
    t: Number.isFinite(Date.parse(b.t)) ? new Date(Date.parse(b.t)).toISOString() : '',
    type: STEP_TYPES.includes(b.type) ? b.type : 'other',
    text: sanitize(b.text, 160),
  }));
}
function cleanContext(value) {
  const c = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return {
    version: sanitize(c.version, 60), screen: /^\d{2,5}x\d{2,5}$/.test(String(c.screen || '')) ? c.screen : '',
    online: c.online === true, installed: c.installed === true, language: sanitize(c.language, 20),
  };
}

// Records a crash reported by the app (signed-in users, kiosks and driver
// tablets alike, so it can't rely on the caller's own permissions) and emails
// admins the first time a given error message shows up in an hour, so a bad
// deploy produces one alert rather than one per user.
export default async function (req) {
  try {
    const body = await req.json().catch(() => ({}));
    const message = clip(body.message, 500);
    if (!message) return Response.json({ error: 'message required' }, { status: 400 });
    if (LINK_CHECKER_NOISE.test(message)) return Response.json({ ok: true, ignored: true });

    const base44 = createClientFromRequest(req);
    let user = null;
    try { user = await base44.auth.me(); } catch { /* kiosk / signed out */ }

    const db = base44.asServiceRole.entities;
    // Already configured shared database budget; failures produce no emails or writes.
    if (!(await reserveAttempt(base44,'crash-records:v2',MAX_RECORDS_PER_HOUR,HOUR_MS)))
      return Response.json({ok:true,throttled:true});
    const since = new Date(Date.now() - HOUR_MS).toISOString();
    const latest = await db.ClientError.list('-created_date', MAX_RECORDS_PER_HOUR);
    if (latest.length >= MAX_RECORDS_PER_HOUR && latest[latest.length - 1].created_date >= since) {
      return Response.json({ ok: true, throttled: true });
    }
    const emailedThisHour = latest.filter((r) => r.emailed && r.created_date >= since).length;
    const recent = await db.ClientError.filter({ message }, '-created_date', 1);
    const alreadyAlerted = (recent.length > 0 && recent[0].created_date >= since) || emailedThisHour >= MAX_EMAILS_PER_HOUR;

    const record = await db.ClientError.create({
      message,
      stack: clip(body.stack, 4000),
      // Keep the page, and only the names of its ?parameters: links can carry codes.
      url: (() => { const [path, query = ''] = clip(body.url, 300).split('?'); const keys = [...new URLSearchParams(query).keys()]; return path + (keys.length ? '?' + keys.join('&') : ''); })(),
      user_agent: clip(body.user_agent, 300),
      source: clip(body.source, 20),
      device_id: clip(body.device_id, 40),
      user_email: user?.email || '',
      user_role: user?.role || '',
      emailed: false,
      area: AREAS.includes(body.context?.area) ? body.context.area : '',
      context: cleanContext(body.context),
      breadcrumbs: cleanBreadcrumbs(body.breadcrumbs),
      status: 'new',
    });

    if (!alreadyAlerted && await reserveAttempt(base44,'crash-message:v2:'+message,1,HOUR_MS)) {
      // Main admins see App errors, so they get the email, and so does the IT support mailbox (the owner asked for it).
      const mainAdmins = (await base44.asServiceRole.entities.User.list()).filter((u) => isMainAdmin(u) && u.email);
      const admins = [...mainAdmins, { email: IT_SUPPORT_EMAIL }];
      const subjectLine = sanitize(message, 80) || 'unknown error';
      const crashed = record.source === 'boundary';
      const saw = WHAT_THEY_SAW[record.source] || 'The screen kept working; this happened in the background.';
      const text = `${crashed ? 'A screen in McSween Transport just crashed.' : 'McSween Transport reported an error.'}\n\nReported error (untrusted, quoted verbatim):\n${quote(message, 500)}\n\nPage: ${sanitize(record.url, 300) || 'unknown'}\nUser: ${record.user_email || 'not signed in'}${record.user_role ? ` (${record.user_role})` : ''}\nDevice: ${sanitize(record.user_agent, 300) || 'unknown'}\n\n${saw} Repeats of this same error in the next hour won't send another email. See what happened, step by step, in Admin → All tools → App errors.\n\n— McSween Transport`;
      const subject = `McSween Transport ${crashed ? 'crash alert' : 'error report'}: ${subjectLine}`;
      const delivery = await emailWithPolicy(base44, 'crash_alert', admins,
        async (a) => {
          // Charge each actual recipient BEFORE the provider call. Unknown delivery is never retried here.
          if(!(await reserveAttempt(base44,'crash-emails:v2',MAX_EMAILS_PER_HOUR,HOUR_MS))) return {skipped:true};
          return base44.asServiceRole.integrations.Core.SendEmail({ to: a.email, subject, body: text });
        }, { title: subject });
      if(delivery.sent>0) await db.ClientError.update(record.id,{emailed:true});
    }

    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ error: 'Something went wrong. Please try again.' }, { status: error.status === 503 ? 503 : 500 });
  }
}