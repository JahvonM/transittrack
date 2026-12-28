// All email uses Resend. Its own plan enforces its sending limit; the app only
// keeps a usage count for Admin → Notifications and never blocks a send.
//
// base44-compat.ts does the sending (it holds the network and the keys); this
// file only says what each service wants, so it can be tested on its own.

export type EmailMessage = { to: string; subject: string; body: string; fromName: string; fromEmail: string };
export type Provider = { id: 'resend' | 'brevo' | 'mailjet'; label: string; perDay: number | null; safeLimit: number | null; keys: string[] };
type Env = { get(name: string): string | undefined };

export const EMAIL_PROVIDERS: Provider[] = [
  { id: 'resend', label: 'Resend', perDay: null, safeLimit: null, keys: ['RESEND_API_KEY'] },
];

const has = (env: Env, name: string) => Boolean(String(env.get(name) ?? '').trim());

// The services whose keys are set, in order.
export function configuredProviders(env: Env): Provider[] {
  return EMAIL_PROVIDERS.filter((p) => p.keys.every((k) => has(env, k)));
}

// The app's emails are written as HTML; a few older ones are plain text, which
// HTML would run together on one line.
export function isHtml(body: string) {
  return /<(?:!doctype|html|body|p|div|table|br|a|h[1-6]|ul|ol|strong|span)\b/i.test(body);
}

// ---------------------------------------------------------------------------
// The McSween look for the app's own alerts. Emails that come as a whole HTML
// page (sign-in codes, booking replies, account emails) already have their
// design and go out unchanged. Plain-text alerts (new accounts, maintenance,
// inspections, error reports, the weekly report, test emails) and bare HTML
// pieces (passenger requests) are set in a branded page here, with the plain
// text kept alongside for mail apps that show text only.

const NAVY = '#01204f';
const GOLD = '#eab12c';
const BRONZE = '#8a5d06';
const INK = '#1b2430';
const MUTED = '#5e6b78';
const RED = '#b42318';
const APP = 'https://app.mcsweenstransport.com';
const LOGO = 'https://mcsweenstransport.com/email/signature-logo.png';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

// Only links to our own sites become clickable: alerts can quote text from
// outside (an error report's page address), which stays plain text.
const OWN_LINK = /^https:\/\/(?:[a-z0-9-]+\.)*mcsweenstransport\.com(?:[/?#]|$)/i;
const linkify = (text: string) => esc(text).replace(/https?:\/\/[^\s<>"']+[^\s<>"'.,;:)]/g, (u) => OWN_LINK.test(u.replace(/&amp;/g, '&')) ? `<a href="${u}" style="color:${NAVY};font-weight:bold">${u}</a>` : u);
// A machine time (2026-12-27T23:10:04.000Z) reads as Grenada time.
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z$/;
function friendlyValue(v: string) {
  if (!ISO_TIME.test(v.trim())) return linkify(v);
  try {
    return esc(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Grenada', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(v.trim())));
  } catch { return esc(v); }
}

const isFullPage = (body: string) => /^\s*(?:<!doctype|<html)\b/i.test(body);
const SIGN_OFF = /^[—–-]\s*McSween Transport\s*$/i;
const BULLET = /^\s*(?:[•\-*]|\d+[.)])\s+(.*)$/;
const SUB_BULLET = /^\s{2,}[–\-]\s+(.*)$/;
const QUOTE = /^\s*\|\s?(.*)$/;
const DETAIL = /^([A-Z][A-Za-z0-9 ()/&'-]{0,28}):\s+(\S.*)$/;
// A short line in capitals is a section title ("TRIPS & PASSENGERS").
const isTitle = (line: string) => line.length <= 40 && /[A-Z]/.test(line) && line === line.toUpperCase() && !/[.!?:]$/.test(line);
const sentenceCase = (line: string) => line.charAt(0) + line.slice(1).toLowerCase();

// Alerts that want attention get a red edge; everything else the gold one.
export function emailTone(subject: string): 'alert' | 'normal' {
  return /crash|error|alert|overdue|failed|urgent|sos|emergency|not working/i.test(subject) ? 'alert' : 'normal';
}

// "McSween Transport crash alert: x" reads "Crash alert: x" under our logo.
export function emailHeadline(subject: string) {
  const s = String(subject || '').replace(/^\s*McSween Transport\s*[:·—–-]?\s*/i, '').trim() || String(subject || '').trim() || 'McSween Transport';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// Plain text as email HTML: paragraphs, bullet lists, "Label: value" lines as a
// table of details, capital section titles, and quoted lines in a box.
export function textToHtml(text: string) {
  const blocks = String(text || '').replace(/\r\n?/g, '\n').split(/\n\s*\n/);
  const out: string[] = [];
  const p = (inner: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${INK}">${inner}</p>`;
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() && !SIGN_OFF.test(l.trim()));
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (QUOTE.test(line)) {
        const q: string[] = [];
        while (i < lines.length && QUOTE.test(lines[i])) q.push(esc((lines[i++].match(QUOTE) as RegExpMatchArray)[1]));
        out.push(`<div style="margin:0 0 14px;padding:12px 14px;background:#f4f6f8;border-left:3px solid #c5ccd4;border-radius:6px;font-family:Menlo,Consolas,monospace;font-size:13px;line-height:1.5;color:${INK};white-space:pre-wrap;word-break:break-word">${q.join('<br>')}</div>`);
        continue;
      }
      if (BULLET.test(line) && !SUB_BULLET.test(line)) {
        const items: string[] = [];
        while (i < lines.length && (BULLET.test(lines[i]) || SUB_BULLET.test(lines[i]))) {
          const sub = lines[i].match(SUB_BULLET);
          if (sub && items.length) items[items.length - 1] += `<div style="margin:4px 0 0;color:${MUTED};font-size:14px">${linkify(sub[1])}</div>`;
          else items.push(linkify((lines[i].match(BULLET) as RegExpMatchArray)[1]));
          i++;
        }
        out.push(`<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;width:100%">${items.map((it) => `<tr><td valign="top" style="width:18px;padding:7px 0 0"><div style="width:7px;height:7px;background:${GOLD};border-radius:2px"></div></td><td style="padding:2px 0 6px;font-size:15px;line-height:1.55;color:${INK}">${it}</td></tr>`).join('')}</table>`);
        continue;
      }
      if (DETAIL.test(line)) {
        const rows: string[] = [];
        while (i < lines.length && DETAIL.test(lines[i])) {
          const [, k, v] = lines[i++].match(DETAIL) as RegExpMatchArray;
          rows.push(`<tr><td valign="top" style="padding:9px 16px 9px 0;border-top:1px solid #e6e9ee;font-size:13px;color:${MUTED};white-space:nowrap">${esc(k)}</td><td style="padding:9px 0;border-top:1px solid #e6e9ee;font-size:15px;color:${INK};word-break:break-word">${friendlyValue(v)}</td></tr>`);
        }
        out.push(`<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;width:100%;border-bottom:1px solid #e6e9ee">${rows.join('')}</table>`);
        continue;
      }
      if (isTitle(line.trim())) {
        out.push(`<p style="margin:22px 0 8px;font-size:13px;font-weight:bold;color:${BRONZE}">${esc(sentenceCase(line.trim()))}</p>`);
        i++;
        continue;
      }
      const para: string[] = [];
      while (i < lines.length && !QUOTE.test(lines[i]) && !BULLET.test(lines[i]) && !DETAIL.test(lines[i]) && !isTitle(lines[i].trim())) para.push(linkify(lines[i++].trim()));
      if (para.length) out.push(p(para.join('<br>')));
    }
  }
  return out.join('\n');
}

const plainText = (html: string) => html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(?:p|div|tr|li|h[1-6])>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  .replace(/\n{3,}/g, '\n\n').trim();

function grenadaStamp(now: number) {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Grenada', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(now));
  } catch { return ''; }
}

// The branded page around an alert's content.
export function brandedEmail(subject: string, contentHtml: string, preview: string, now = Date.now()) {
  const tone = emailTone(subject);
  const edge = tone === 'alert' ? RED : GOLD;
  const wantsAdmin = /Admin\s*(?:→|->|&rarr;)|(?:→|->|&rarr;)\s*Admin\b/.test(contentHtml);
  const button = wantsAdmin
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 4px"><tr><td style="background:${NAVY};border-radius:10px"><a href="${APP}/admin" style="display:inline-block;padding:13px 22px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none">Open Admin</a></td></tr></table>`
    : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#eef1f5;font-family:Helvetica,Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preview.slice(0, 140))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#eef1f5"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #dde2e8">
<tr><td style="padding:18px 24px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="middle"><a href="https://mcsweenstransport.com"><img src="${LOGO}" width="120" height="58" alt="Mc Sween's Transport and Reside Co." style="display:block;width:120px;height:58px;border:0"></a></td>
<td valign="middle" align="right" style="font-size:12px;color:${MUTED}">${esc(grenadaStamp(now))}</td>
</tr></table></td></tr>
<tr><td style="height:4px;line-height:4px;font-size:0;background:${edge}">&nbsp;</td></tr>
<tr><td style="padding:24px 24px 8px">
<h1 style="margin:0 0 18px;font-size:22px;line-height:1.3;color:${NAVY}">${esc(emailHeadline(subject))}</h1>
${contentHtml}
${button}
</td></tr>
<tr><td style="padding:16px 24px 22px">
<p style="margin:0;padding-top:14px;border-top:1px solid #e6e9ee;font-size:12px;line-height:1.5;color:${MUTED}">Sent by the McSween Transport app · <a href="${APP}" style="color:${MUTED}">app.mcsweenstransport.com</a><br>Mc Sween's Transport and Reside Co., Grenada. Admins choose which emails they get in Admin → Notifications.</p>
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

// What actually goes out: a whole page as it is; anything else in the McSween
// page, with a text version for text-only mail apps.
export function dressEmail(subject: string, body: string, now = Date.now()): { html: string | null; text: string | null } {
  const raw = String(body || '');
  if (isFullPage(raw)) return { html: raw, text: null };
  if (isHtml(raw)) {
    const text = plainText(raw);
    return { html: brandedEmail(subject, raw, text, now), text };
  }
  const firstLine = raw.split(/\n/).map((l) => l.trim()).find((l) => l && !/^(?:hi|hello)\b/i.test(l)) || '';
  return { html: brandedEmail(subject, textToHtml(raw), firstLine, now), text: raw };
}

function base64(text: string) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}

// The request that sends `msg` through `provider`.
export function providerRequest(provider: Provider, env: Env, msg: EmailMessage): { url: string; init: RequestInit } {
  const key = (name: string) => String(env.get(name) ?? '').trim();
  const { html, text } = dressEmail(msg.subject, msg.body);
  const json = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (provider.id === 'resend') {
    return {
      url: 'https://api.resend.com/emails',
      init: {
        method: 'POST',
        headers: { ...json, Authorization: `Bearer ${key('RESEND_API_KEY')}` },
        body: JSON.stringify({ from: `${msg.fromName} <${msg.fromEmail}>`, to: msg.to, subject: msg.subject, ...(html ? { html } : {}), ...(text ? { text } : {}) }),
      },
    };
  }
  if (provider.id === 'brevo') {
    return {
      url: 'https://api.brevo.com/v3/smtp/email',
      init: {
        method: 'POST',
        headers: { ...json, 'api-key': key('BREVO_API_KEY') },
        body: JSON.stringify({ sender: { name: msg.fromName, email: msg.fromEmail }, to: [{ email: msg.to }], subject: msg.subject, ...(html ? { htmlContent: html } : {}), ...(text ? { textContent: text } : {}) }),
      },
    };
  }
  return {
    url: 'https://api.mailjet.com/v3.1/send',
    init: {
      method: 'POST',
      headers: { ...json, Authorization: `Basic ${base64(`${key('MAILJET_API_KEY')}:${key('MAILJET_SECRET_KEY')}`)}` },
      body: JSON.stringify({ Messages: [{ From: { Email: msg.fromEmail, Name: msg.fromName }, To: [{ Email: msg.to }], Subject: msg.subject, ...(html ? { HTMLPart: html } : {}), ...(text ? { TextPart: text } : {}) }] }),
    },
  };
}

// Did the service take the email? Mailjet answers 200 for the request and says
// per email whether it was taken.
export function accepted(provider: Provider, status: number, text: string): boolean {
  if (status < 200 || status >= 300) return false;
  if (provider.id !== 'mailjet') return true;
  try {
    const messages = JSON.parse(text)?.Messages;
    return Array.isArray(messages) && messages.length > 0 && messages.every((m) => String(m?.Status).toLowerCase() === 'success');
  } catch { return false; }
}

// A refusal that means Resend has reached a sending limit.
export function outForToday(status: number, text: string): boolean {
  if (status === 402) return true;
  return /quota|out of credits?|not enough credits?|daily (?:sending )?limit|sending limit (?:has been )?reached/i.test(text);
}

// Today's day in UTC, when the free plans' counts start again.
export function utcDay(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}
