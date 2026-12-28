// A hotel's month of staff transport (Admin → Staff schedule → Monthly
// report, and the email on the 1st): rides and riders, each bus and each run
// against the timetable, no-shows, and SOS and problems. Worked out here from
// the records, so the page and the email say the same.
//
// "Left on time" comes from the card taps: a run to work left its first stop
// when its first rider tapped, a run home left work after its last rider
// tapped. A run nobody tapped on has no time.

import { addDays, busRunsOn, clockText, SCHEDULE_TIME_ZONE } from './staffSchedule.ts';
import { ratingSummary, ratingTime } from './rideRatings.ts';

export const ON_TIME_MIN = 10;   // up to this many minutes late counts as on time
const BEFORE_MIN = 30;           // taps this long before a run's time can belong to it
const AFTER_MIN = 75;            // ...and this long after
const PROBLEM_TYPES = ['emergency', 'breakdown', 'accident', 'delay'];

export const validMonth = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export const monthDays = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
};
// The month's first and last instants, as the timetable's clock sees them.
export function monthRange(month: string) {
  const days = monthDays(month);
  return { from: localStart(days[0]), to: localStart(addDays(days[days.length - 1], 1)) };
}
// Midnight in Grenada (UTC-4, no daylight saving) as an ISO time.
const localStart = (date: string) => new Date(Date.parse(date + 'T04:00:00Z')).toISOString();
const local = (iso: string) => {
  const d = new Date(iso);
  const date = d.toLocaleDateString('en-CA', { timeZone: SCHEDULE_TIME_ZONE });
  const [h, m] = d.toLocaleTimeString('en-GB', { timeZone: SCHEDULE_TIME_ZONE, hour: '2-digit', minute: '2-digit', hour12: false }).split(':').map(Number);
  return { date, minute: (h % 24) * 60 + m };
};
const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : null);

/**
 * { month, buses: [{ id, name }], shifts, changes, taps, exceptions, incidents, cases, driverShifts }
 * -> { month, totals, buses, runs, days, no_shows, problems, ratings }
 */
export function hotelMonth({ month, buses = [], shifts = [], changes = [], taps = [], exceptions = [], incidents = [], cases = [], driverShifts = [] }: any) {
  const days = monthDays(month);
  const inMonth = new Set(days);
  const boarded = taps.filter((t: any) => t?.boarded_at && (t.status || 'boarded') === 'boarded').map((t: any) => ({ ...t, ...local(t.boarded_at) })).filter((t: any) => inMonth.has(t.date));
  const byBusDay = new Map<string, any[]>();
  for (const t of boarded) {
    const k = t.vehicle_id + '|' + t.date;
    if (!byBusDay.has(k)) byBusDay.set(k, []);
    byBusDay.get(k)!.push(t);
  }

  const runs = new Map<string, any>();
  const busRows = new Map<string, any>();
  for (const bus of buses) busRows.set(bus.id, { id: bus.id, name: bus.name || 'Bus', rides: 0, riders: new Set(), planned: 0, timed: 0, on_time: 0, late_total: 0 });
  for (const t of boarded) {
    const row = busRows.get(t.vehicle_id) || busRows.set(t.vehicle_id, { id: t.vehicle_id, name: t.vehicle_name || 'Bus', rides: 0, riders: new Set(), planned: 0, timed: 0, on_time: 0, late_total: 0 }).get(t.vehicle_id);
    row.rides++;
    row.riders.add(t.person_key || t.card_tag || t.staff_name);
  }

  for (const bus of buses) {
    const row = busRows.get(bus.id);
    for (const date of days) {
      const planned = busRunsOn({ shifts, date, changes, busId: bus.id });
      const dayTaps = byBusDay.get(bus.id + '|' + date) || [];
      for (const run of planned) {
        if (run.depart == null) continue;
        const key = bus.id + '|' + run.id;
        const r = runs.get(key) || runs.set(key, { bus_id: bus.id, bus_name: row.name, direction: run.direction, time: clockText(run.depart), depart: run.depart, shift_name: run.shift_name, planned: 0, ran: 0, rides: 0, timed: 0, on_time: 0, late_total: 0 }).get(key);
        r.planned++; row.planned++;
        const mine = dayTaps.filter((t) => t.minute >= run.depart - BEFORE_MIN && t.minute <= run.depart + AFTER_MIN);
        if (!mine.length) continue;
        r.ran++; r.rides += mine.length;
        const minutes = mine.map((t) => t.minute);
        const left = run.direction === 'to_work' ? Math.min(...minutes) : Math.max(...minutes);
        const late = Math.max(0, left - run.depart);
        r.timed++; row.timed++;
        r.late_total += late; row.late_total += late;
        if (late <= ON_TIME_MIN) { r.on_time++; row.on_time++; }
      }
    }
  }

  const noShows = exceptions.filter((e: any) => e?.kind === 'no_show' && !e.undone_at && e.at && inMonth.has(local(e.at).date));
  const byPerson = new Map<string, any>();
  for (const e of noShows) {
    const k = e.person_ref || e.person_name;
    const p = byPerson.get(k) || byPerson.set(k, { name: e.person_name || 'Someone', count: 0 }).get(k);
    p.count++;
  }
  const problems = incidents
    .filter((i: any) => PROBLEM_TYPES.includes(i?.type) && i.occurred_at && !i.hidden_at && inMonth.has(local(i.occurred_at).date))
    .sort((a: any, b: any) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at))
    .map((i: any) => ({ at: i.occurred_at, date: local(i.occurred_at).date, type: i.type, bus: i.vehicle_name || '', details: String(i.details || '').slice(0, 200), status: i.status || '' }));

  // Ride ratings from the month's riders (shared/rideRatings.ts).
  const ratings = ratingSummary(cases.filter((c: any) => { const at = ratingTime(c); return at && inMonth.has(local(new Date(at).toISOString()).date); }), driverShifts, { comments: 8 });
  const riders = new Set(boarded.map((t: any) => t.person_key || t.card_tag || t.staff_name));
  const timed = [...busRows.values()].reduce((n, b) => n + b.timed, 0);
  const onTime = [...busRows.values()].reduce((n, b) => n + b.on_time, 0);
  const dayRides = days.map((date) => ({ date, rides: boarded.filter((t: any) => t.date === date).length }));
  return {
    month,
    totals: {
      rides: boarded.length,
      riders: riders.size,
      service_days: dayRides.filter((d) => d.rides).length,
      runs_planned: [...runs.values()].reduce((n, r) => n + r.planned, 0),
      runs_timed: timed,
      on_time_pct: pct(onTime, timed),
      no_shows: noShows.length,
      problems: problems.length,
      sos: problems.filter((p: any) => p.type === 'emergency').length,
      rating_avg: ratings.average,
      rating_count: ratings.count,
    },
    buses: [...busRows.values()].filter((b) => b.rides || b.planned).map((b) => ({ id: b.id, name: b.name, rides: b.rides, riders: b.riders.size, runs_planned: b.planned, runs_timed: b.timed, on_time_pct: pct(b.on_time, b.timed), avg_late_min: b.timed ? Math.round(b.late_total / b.timed) : null })).sort((a, b) => b.rides - a.rides),
    runs: [...runs.values()].map((r) => ({ bus_id: r.bus_id, bus_name: r.bus_name, direction: r.direction, time: r.time, shift_name: r.shift_name, planned: r.planned, ran: r.ran, avg_riders: r.ran ? Math.round((r.rides / r.ran) * 10) / 10 : 0, on_time_pct: pct(r.on_time, r.timed), avg_late_min: r.timed ? Math.round(r.late_total / r.timed) : null, depart: r.depart })).sort((a, b) => a.bus_name.localeCompare(b.bus_name) || a.depart - b.depart).map(({ depart, ...r }) => r),
    days: dayRides,
    no_shows: [...byPerson.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 15),
    problems,
    ratings,
  };
}

// The month before a date ('YYYY-MM'), for the report sent on the 1st.
export function previousMonth(today: string) {
  const [y, m] = today.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
