// Bills and renewals, alert rules and alert contacts for the owner's Platform page.
// Everything an admin types is checked here before it is stored; bad input is a 400 with a message they can act on.

const bad = (m: string): never => { throw Object.assign(new Error(m), { status: 400 }); };
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: string) => DATE.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

export const BILL_CATEGORIES = ['hosting', 'database', 'email', 'phone', 'store', 'domain', 'ai', 'other'];
export const BILL_CYCLES = ['monthly', 'yearly', 'one_off', 'usage'];
export const SEVERITIES = ['low', 'medium', 'high'];
export const CHANNELS = ['dashboard', 'email', 'sms', 'call'];
export const EVENT_KEYS = ['tablets_quiet', 'errors_spike', 'service_down', 'bill_due', 'data_limit', 'custom'];

export function cleanBill(b: any) {
  const name = text(b?.name, 80);
  if (!name) bad('Give the service a name');
  const next_due = text(b?.next_due, 10);
  if (!validDate(next_due)) bad('Choose the next due date');
  const category = BILL_CATEGORIES.includes(b?.category) ? b.category : 'other';
  const cycle = BILL_CYCLES.includes(b?.cycle) ? b.cycle : 'monthly';
  let amount: number | null = null;
  if (b?.amount !== '' && b?.amount != null) {
    const n = Number(b.amount);
    if (!Number.isFinite(n) || n < 0 || n > 10_000_000) bad('Amount must be a number from 0 up');
    amount = Math.round(n * 100) / 100;
  }
  const currency = /^[A-Za-z]{3}$/.test(text(b?.currency, 3)) ? text(b.currency, 3).toUpperCase() : 'USD';
  const remind = b?.remind_days === '' || b?.remind_days == null ? 7 : Number(b.remind_days);
  if (!Number.isInteger(remind) || remind < 0 || remind > 90) bad('Remind days must be a whole number from 0 to 90');
  let payment_url = text(b?.payment_url, 300);
  if (payment_url) {
    try { const u = new URL(payment_url); if (u.protocol !== 'https:' || u.username || u.password) bad('The billing link must be a plain https address'); payment_url = u.toString(); }
    catch (e: any) { if (e?.status) throw e; bad('The billing link must be a plain https address'); }
  }
  const last = text(b?.last_paid, 10);
  if (last && !validDate(last)) bad('Last paid must be a date');
  return { name, category, amount, currency, cycle, next_due, last_paid: last, auto_pay: b?.auto_pay === true, remind_days: remind, paused: b?.paused === true, payment_url, notes: text(b?.notes, 300) };
}

const addMonths = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
};
/** What marking a bill paid does: the next due date moves on by one cycle (a one-off stops being due). */
export function afterPaid(bill: any, today: string) {
  const patch: any = { last_paid: today };
  if (bill.cycle === 'one_off') patch.paused = true;
  else {
    const step = bill.cycle === 'yearly' ? 12 : 1;
    let next = bill.next_due;
    do { next = addMonths(next, step); } while (next <= today);
    patch.next_due = next;
  }
  return patch;
}

/** Where a bill stands today: overdue, due soon (inside its reminder window), later, or paused. */
export function dueStatus(bill: any, today: string) {
  if (bill.paused) return { state: 'paused', days: null };
  const days = Math.round((Date.parse(bill.next_due + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86_400_000);
  const state = days < 0 ? 'overdue' : days <= (Number.isFinite(Number(bill.remind_days)) ? Number(bill.remind_days) : 7) ? 'due_soon' : 'later';
  return { state, days };
}

const hhmm = (v: unknown) => { const s = text(v, 5); if (!s) return ''; if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) bad('Times look like 22:30'); return s; };
export function cleanAlertSetting(b: any) {
  const row_type = b?.row_type;
  if (row_type !== 'rule' && row_type !== 'contact') bad('Choose rule or contact');
  const name = text(b?.name, 80);
  if (!name) bad('Give it a name');
  const enabled = b?.enabled !== false;
  if (row_type === 'rule') {
    if (!EVENT_KEYS.includes(b?.event_key)) bad('Choose what the rule watches');
    if (!SEVERITIES.includes(b?.severity)) bad('Choose low, medium or high');
    const channels = Array.isArray(b?.channels) ? [...new Set(b.channels.filter((c: unknown) => CHANNELS.includes(c as string)))] : [];
    if (b.severity === 'high' && !channels.length) bad('Choose at least one way to be told');
    let threshold: number | null = null;
    if (b?.threshold !== '' && b?.threshold != null) { const n = Number(b.threshold); if (!Number.isFinite(n) || n < 0 || n > 100000) bad('The number must be from 0 up'); threshold = n; }
    return { row_type, name, enabled, event_key: b.event_key, severity: b.severity, channels, threshold, quiet_start: hhmm(b?.quiet_start), quiet_end: hhmm(b?.quiet_end), email: '', phone: '', notify_for: '' };
  }
  const email = text(b?.email, 120).toLowerCase();
  if (email && !/^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,24}$/i.test(email)) bad('Check the email address');
  const phone = text(b?.phone, 20).replace(/[\s().-]/g, '');
  if (phone && !/^\+[1-9]\d{6,14}$/.test(phone)) bad('Phone numbers start with + and the country code, like +14735550100');
  if (!email && !phone) bad('Add an email or a phone number');
  const notify_for = SEVERITIES.includes(b?.notify_for) ? b.notify_for : 'high';
  return { row_type, name, enabled, event_key: '', severity: '', channels: [], threshold: null, quiet_start: '', quiet_end: '', email, phone, notify_for };
}
/** Phone numbers are shown masked in lists and the audit log: +1473•••0100. */
export const maskPhone = (p: string) => (p && p.length > 6 ? p.slice(0, 5) + '•••' + p.slice(-4) : p ? '•••' : '');
