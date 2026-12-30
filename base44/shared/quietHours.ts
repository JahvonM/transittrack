// Quiet hours: a staff member picks a time of night (and the days it applies)
// when chat messages, replies to their requests and "bus times changed" alerts
// don't buzz their phone. Ride alerts (bus approaching, running late, pickup
// moved, going home) and SOS always go. Alerts in quiet hours are not sent
// later: what they say is already waiting in the app.
//
// Times are Grenada time (America/Grenada, UTC-4 all year). A span that ends
// before it starts runs past midnight (22:00 to 06:00), and counts as the day
// it started on.

export const QUIET_DEFAULT = { on: false, from: '22:00', to: '06:00', days: [0, 1, 2, 3, 4, 5, 6] };
const QH_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const QH_OFFSET_MS = -4 * 60 * 60 * 1000;

export function cleanQuietHours(value) {
  const v = value && typeof value === 'object' ? value : {};
  const time = (t, fallback) => (typeof t === 'string' && QH_TIME.test(t) ? t : fallback);
  const days = Array.isArray(v.days)
    ? [...new Set(v.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
    : QUIET_DEFAULT.days;
  return { on: v.on === true, from: time(v.from, QUIET_DEFAULT.from), to: time(v.to, QUIET_DEFAULT.to), days };
}

const qhMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export function inQuietHours(value, now = Date.now()) {
  const q = cleanQuietHours(value);
  if (!q.on || !q.days.length) return false;
  const local = new Date(now + QH_OFFSET_MS);
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes();
  const day = local.getUTCDay();
  const from = qhMinutes(q.from), to = qhMinutes(q.to);
  if (from === to) return false;
  if (from < to) return q.days.includes(day) && minute >= from && minute < to;
  if (minute >= from) return q.days.includes(day);
  if (minute < to) return q.days.includes((day + 6) % 7);
  return false;
}
