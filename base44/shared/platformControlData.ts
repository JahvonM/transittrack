// Read-side helpers for the owner's IT dashboard (platformControl). Counts and plain text only: no email
// addresses of the people who hit an error, and long text is cut.
const cut = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').slice(0, n) : '');

/** Open errors grouped by message: how many, how many people, where, when, and the ids to mark fixed. */
export function groupErrors(errors: any[], now = Date.now()) {
  const groups = new Map<string, any>();
  for (const e of errors || []) {
    if (!e || e.status === 'resolved') continue;
    const key = cut(e.message, 200).trim() || 'Unknown error';
    let g = groups.get(key);
    if (!g) groups.set(key, g = { message: key, area: cut(e.area, 60), count: 0, people: new Set<string>(), first: e.created_date, last: e.created_date, ids: [] as string[], url: cut(e.url, 200), stack: cut(e.stack, 1200) });
    g.count++;
    if (e.user_email) g.people.add(String(e.user_email).toLowerCase());
    if (Date.parse(e.created_date) > Date.parse(g.last)) { g.last = e.created_date; g.url = cut(e.url, 200) || g.url; }
    if (Date.parse(e.created_date) < Date.parse(g.first)) g.first = e.created_date;
    if (g.ids.length < 100) g.ids.push(e.id);
  }
  return [...groups.values()].map((g) => ({ message: g.message, area: g.area, count: g.count, people: g.people.size, first: g.first, last: g.last,
    last_hour: (errors || []).filter((e) => e && e.status !== 'resolved' && cut(e.message, 200).trim() === g.message && now - Date.parse(e.created_date) <= 3600e3).length,
    url: g.url, stack: g.stack, ids: g.ids })).sort((a, b) => Date.parse(b.last) - Date.parse(a.last)).slice(0, 60);
}

/** Camera, audio and app bytes this month per vehicle, against the allowance (default 20 GB). */
export function monthUsage(rows: any[], allowanceGb: number, now = new Date()) {
  const month = now.toISOString().slice(0, 7);
  const by = new Map<string, { vehicle_id: string; bytes: number }>();
  for (const r of rows || []) {
    if (!r || typeof r.day !== 'string' || !r.day.startsWith(month)) continue;
    const bytes = (Number(r.camera_bytes) || 0) + (Number(r.audio_bytes) || 0) + (Number(r.app_bytes) || 0);
    const cur = by.get(r.vehicle_id) || { vehicle_id: r.vehicle_id, bytes: 0 };
    cur.bytes += bytes; by.set(r.vehicle_id, cur);
  }
  const cap = Number.isFinite(allowanceGb) && allowanceGb > 0 ? allowanceGb : 20;
  return { month, allowance_gb: cap, vehicles: [...by.values()].map((v) => ({ vehicle_id: v.vehicle_id, used_gb: Math.round(v.bytes / 1e7) / 100, pct: Math.round((v.bytes / (cap * 1e9)) * 100) })).sort((a, b) => b.pct - a.pct).slice(0, 40) };
}

const HEALTH_KEYS = ['network_type', 'battery_temperature', 'free_storage_mb', 'cellular_bars', 'cellular_carrier', 'cellular_state', 'model', 'android_version', 'internet_validated', 'recovery_state', 'kiosk_error'];
/** A short, safe subset of what a tablet reports about itself. */
export function tabletHealth(device: any) {
  const out: Record<string, unknown> = {};
  for (const src of [device?.helper_health, device?.app_health, device?.native_tracking_health]) {
    if (!src || typeof src !== 'object') continue;
    for (const k of HEALTH_KEYS) if (out[k] === undefined && ['string', 'number', 'boolean'].includes(typeof src[k])) out[k] = typeof src[k] === 'string' ? src[k].slice(0, 80) : src[k];
  }
  return out;
}

/** Who an alert may be emailed: main admins and the IT support mailbox only. No one asked for means the acting owner. */
export function alertRecipients(asked: unknown, adminEmails: string[], itSupport: string, owner: string) {
  const allowed = new Set([...adminEmails, itSupport].map((e) => String(e).trim().toLowerCase()).filter(Boolean));
  const wanted = Array.isArray(asked) && asked.length ? asked.map((e) => String(e).trim().toLowerCase()) : [String(owner).trim().toLowerCase()];
  return [...new Set(wanted.filter((e) => allowed.has(e)))].slice(0, 5);
}
export function cleanAlertText(subject: unknown, text: unknown) {
  const clean = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f<>]/g, ' ').trim().slice(0, n) : '');
  return { subject: clean(subject, 120).replace(/[\r\n]+/g, ' '), text: clean(text, 4000) };
}
