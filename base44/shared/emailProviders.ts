// The free email services the app sends through, in the order it tries them.
//
// Every email (the app's own and, through the sendAuthEmail hook, Supabase's
// sign-up codes and password links) goes to the first service that is set up
// and has room today. A service is skipped once it has sent its `safeLimit`
// for the day (the app keeps its own count, tt_email_take), and when it
// refuses or is down the same email goes to the next one. The count is kept by
// the app because Mailjet doesn't refuse emails over its daily limit: it holds
// them until the next day, which would make a sign-up code useless.
//
// Free plans (November 2026): Resend 100 a day, Brevo 300 a day, Mailjet 200
// a day. Counts start again at midnight UTC (8 pm in Grenada). `safeLimit`
// stops a little short of each plan's limit, so a few sends the count missed
// can't tip a service over.
//
// base44-compat.ts does the sending (it holds the network and the keys); this
// file only says what each service wants, so it can be tested on its own.

export type EmailMessage = { to: string; subject: string; body: string; fromName: string; fromEmail: string };
export type Provider = { id: 'resend' | 'brevo' | 'mailjet'; label: string; perDay: number; safeLimit: number; keys: string[] };
type Env = { get(name: string): string | undefined };

export const EMAIL_PROVIDERS: Provider[] = [
  { id: 'resend', label: 'Resend', perDay: 100, safeLimit: 95, keys: ['RESEND_API_KEY'] },
  { id: 'brevo', label: 'Brevo', perDay: 300, safeLimit: 290, keys: ['BREVO_API_KEY'] },
  { id: 'mailjet', label: 'Mailjet', perDay: 200, safeLimit: 190, keys: ['MAILJET_API_KEY', 'MAILJET_SECRET_KEY'] },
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

function base64(text: string) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}

// The request that sends `msg` through `provider`.
export function providerRequest(provider: Provider, env: Env, msg: EmailMessage): { url: string; init: RequestInit } {
  const key = (name: string) => String(env.get(name) ?? '').trim();
  const html = isHtml(msg.body);
  const json = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (provider.id === 'resend') {
    return {
      url: 'https://api.resend.com/emails',
      init: {
        method: 'POST',
        headers: { ...json, Authorization: `Bearer ${key('RESEND_API_KEY')}` },
        body: JSON.stringify({ from: `${msg.fromName} <${msg.fromEmail}>`, to: msg.to, subject: msg.subject, ...(html ? { html: msg.body } : { text: msg.body }) }),
      },
    };
  }
  if (provider.id === 'brevo') {
    return {
      url: 'https://api.brevo.com/v3/smtp/email',
      init: {
        method: 'POST',
        headers: { ...json, 'api-key': key('BREVO_API_KEY') },
        body: JSON.stringify({ sender: { name: msg.fromName, email: msg.fromEmail }, to: [{ email: msg.to }], subject: msg.subject, ...(html ? { htmlContent: msg.body } : { textContent: msg.body }) }),
      },
    };
  }
  return {
    url: 'https://api.mailjet.com/v3.1/send',
    init: {
      method: 'POST',
      headers: { ...json, Authorization: `Basic ${base64(`${key('MAILJET_API_KEY')}:${key('MAILJET_SECRET_KEY')}`)}` },
      body: JSON.stringify({ Messages: [{ From: { Email: msg.fromEmail, Name: msg.fromName }, To: [{ Email: msg.to }], Subject: msg.subject, ...(html ? { HTMLPart: msg.body } : { TextPart: msg.body }) }] }),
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

// A refusal that means "no more today" (rather than a problem with this one
// email): the service is then skipped until the count starts again. A 429 on
// its own is only "too fast" (Resend allows a few a second): the email moves
// on to the next service, but this one stays in use.
export function outForToday(status: number, text: string): boolean {
  if (status === 402) return true;
  return /quota|out of credits?|not enough credits?|daily (?:sending )?limit|sending limit (?:has been )?reached/i.test(text);
}

// Today's day in UTC, when the free plans' counts start again.
export function utcDay(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}
