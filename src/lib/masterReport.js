// Admin → Reports → Master report: the numbers for a period, and the bars for
// its charts. Everything here is plain arithmetic on the records loaded.

// The Eastern Caribbean dollar is pegged at EC$2.70 to US$1, so money in US
// dollars is counted at that rate to put every job in one chart.
export const XCD_PER_USD = 2.7;

export const RANGES = [
  { id: "7d", label: "7 days", days: 7, step: "day" },
  { id: "30d", label: "30 days", days: 30, step: "day" },
  { id: "90d", label: "90 days", days: 91, step: "week" },
  { id: "12m", label: "12 months", months: 12, step: "month" },
];

const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const round = (n) => Math.round(n * 100) / 100;

// The period: from its first day (local midnight) to now, and how its bars
// are cut (a day, a week from Monday, a month each).
export function rangeOf(id, now = new Date()) {
  const r = RANGES.find((x) => x.id === id) || RANGES[1];
  let start;
  if (r.months) start = new Date(now.getFullYear(), now.getMonth() - (r.months - 1), 1);
  else if (r.step === "week") {
    const monday = addDays(midnight(now), -((now.getDay() + 6) % 7));
    start = addDays(monday, -7 * (Math.ceil(r.days / 7) - 1));
  } else start = addDays(midnight(now), -(r.days - 1));
  return { ...r, start, end: now };
}

export function buckets(range) {
  const out = [];
  const { start, end, step } = range;
  let b = start;
  while (b <= end) {
    const next = step === "month" ? new Date(b.getFullYear(), b.getMonth() + 1, 1) : addDays(b, step === "week" ? 7 : 1);
    let label;
    if (step === "month") label = b.toLocaleDateString([], { month: "short", ...(b.getFullYear() !== end.getFullYear() ? { year: "2-digit" } : {}) });
    else if (step === "week" || range.days > 7) label = b.toLocaleDateString([], { day: "numeric", month: "short" });
    else label = b.toLocaleDateString([], { weekday: "short", day: "numeric" });
    out.push({ start: b.getTime(), end: next.getTime(), label });
    b = next;
  }
  return out;
}

const when = (value) => { const t = Date.parse(value || ""); return Number.isFinite(t) ? t : null; };
export const inRange = (value, range) => { const t = when(value); return t !== null && t >= range.start.getTime() && t <= range.end.getTime(); };

// How many (or how much) in each bar of the period.
export function perBucket(rows, at, bks, value = () => 1) {
  const sums = bks.map(() => 0);
  for (const row of rows) {
    const t = when(at(row));
    if (t === null) continue;
    const i = bks.findIndex((b) => t >= b.start && t < b.end);
    if (i >= 0) sums[i] += value(row);
  }
  return bks.map((b, i) => ({ label: b.label, value: round(sums[i]) }));
}

// The biggest few by name, the rest together as "Others"; nameless ones are
// "Not given".
export function topBy(rows, name, value = () => 1, limit = 8) {
  const sums = new Map();
  for (const row of rows) {
    const key = String(name(row) || "").trim() || "Not given";
    sums.set(key, (sums.get(key) || 0) + value(row));
  }
  const sorted = [...sums.entries()].map(([n, v]) => ({ name: n, value: round(v) })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  if (sorted.length <= limit) return sorted;
  const others = sorted.slice(limit - 1).reduce((sum, x) => sum + x.value, 0);
  return [...sorted.slice(0, limit - 1), { name: "Others", value: round(others) }];
}

// A job's price in EC$ (US$ at the fixed rate); 0 when it has none.
export function jobMoney(trip) {
  const n = Number(trip?.price);
  if (trip?.price === null || trip?.price === undefined || trip?.price === "" || !Number.isFinite(n)) return 0;
  return trip.currency === "USD" ? n * XCD_PER_USD : n;
}

export const ecd = (n) => `EC$${Number(n || 0).toLocaleString("en", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
