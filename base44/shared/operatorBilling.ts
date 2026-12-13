// Transport operator billing (docs/operators.md). McSween Transport records
// each operator's plan, price and the last day it has paid for; payments
// themselves are taken outside the app. Days are plain YYYY-MM-DD dates in
// Grenada time.

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const isDay = (value: unknown): value is string => typeof value === 'string' && DAY.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z'));

// Today in Grenada (UTC-4 all year).
export function grenadaToday(now = Date.now()): string {
  return new Date(now - 4 * 3600_000).toISOString().slice(0, 10);
}

// The same day of the month, `months` later; the month's last day when it is
// shorter (31 January + 1 month is 28 or 29 February).
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

// Recording `months` paid: counted on from the paid-until day while it is still
// ahead, otherwise from today.
export function paidUntilAfter(current: unknown, months: number, today: string): string {
  const from = isDay(current) && current > today ? current : today;
  return addMonths(from, months);
}

// none: never recorded · paid · due_soon: within `soonDays` · overdue: past.
export function billingState(paidUntil: unknown, today: string, soonDays = 7): 'none' | 'paid' | 'due_soon' | 'overdue' {
  if (!isDay(paidUntil)) return 'none';
  if (paidUntil < today) return 'overdue';
  const soon = new Date(Date.parse(today + 'T00:00:00Z') + soonDays * 86_400_000).toISOString().slice(0, 10);
  return paidUntil <= soon ? 'due_soon' : 'paid';
}

// The first day of this month, for "trips this month".
export const monthStart = (today: string) => today.slice(0, 8) + '01';
