// Ride ratings: the 1 to 5 a passenger gives after a ride, with an optional
// comment (PassengerCase kind 'feedback', shared/passengerCases.ts). Summed up
// for the monthly hotel report (shared/hotelReport.ts) and for Fleet analysis
// (functions passengerCases 'ratings').
//
// A rating names its bus and when the rider boarded; the driver is whoever
// had a shift open on that bus then (DriverShift).

export const isRating = (c: any) => c?.kind === 'feedback' && Number.isInteger(c.rating) && c.rating >= 1 && c.rating <= 5;
// When the ride was: the boarding, else when the rating was sent.
export const ratingTime = (c: any) => Date.parse(c?.ride_boarded_at || c?.created_date || '') || 0;

// The driver of a bus at a time, from its shifts: the one open then, else the
// last one that started earlier that day.
export function driverAt(shifts: any[], vehicleId: string, at: number) {
  if (!vehicleId || !at) return '';
  const mine = shifts.filter((s) => s?.vehicle_id === vehicleId && s.started_at).map((s) => ({ s, from: Date.parse(s.started_at), to: s.ended_at ? Date.parse(s.ended_at) : Infinity }));
  const open = mine.find((x) => x.from <= at && at <= x.to);
  if (open) return open.s.driver_name || '';
  const before = mine.filter((x) => x.from <= at && at - x.from < 16 * 3600_000).sort((a, b) => b.from - a.from)[0];
  return before?.s.driver_name || '';
}

const rrAverage = (list: number[]) => (list.length ? Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 10) / 10 : null);
function rrGrouped(rows: any[], keyOf: (r: any) => string) {
  const by = new Map<string, number[]>();
  for (const r of rows) { const k = keyOf(r); if (!k) continue; if (!by.has(k)) by.set(k, []); by.get(k)!.push(r.rating); }
  return [...by.entries()].map(([name, list]) => ({ name, count: list.length, average: rrAverage(list) as number }))
    .sort((a, b) => a.average - b.average || b.count - a.count || a.name.localeCompare(b.name));
}

/**
 * cases: PassengerCase rows (any kind; only ratings count); shifts: DriverShift rows.
 * -> { count, average, stars: [n1..n5], buses, drivers, comments }
 *    buses and drivers lowest average first, so the ones to look at lead;
 *    comments newest first, without the rider's name.
 */
export function ratingSummary(cases: any[] = [], shifts: any[] = [], { comments = 10 } = {}) {
  const rows = cases.filter(isRating).map((c) => ({ ...c, at: ratingTime(c), driver: driverAt(shifts, c.vehicle_id, ratingTime(c)) }));
  const stars = [1, 2, 3, 4, 5].map((n) => rows.filter((r) => r.rating === n).length);
  return {
    count: rows.length,
    average: rrAverage(rows.map((r) => r.rating)),
    stars,
    buses: rrGrouped(rows, (r) => r.vehicle_name || ''),
    drivers: rrGrouped(rows, (r) => r.driver || ''),
    comments: rows.filter((r) => String(r.details || '').trim()).sort((a, b) => b.at - a.at).slice(0, comments)
      .map((r) => ({ rating: r.rating, text: String(r.details).trim().slice(0, 300), bus: r.vehicle_name || '', driver: r.driver || '', at: new Date(r.at || Date.now()).toISOString() })),
  };
}
