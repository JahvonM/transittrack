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

// A refusal that means Resend has reached a sending limit.
export function outForToday(status: number, text: string): boolean {
  if (status === 402) return true;
  return /quota|out of credits?|not enough credits?|daily (?:sending )?limit|sending limit (?:has been )?reached/i.test(text);
}

// Today's day in UTC, when the free plans' counts start again.
export function utcDay(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}
