// Staff shift schedule (Admin → Staff schedule; staff "My bus times"; the
// driver tablet's runs). Plain rules shared by the server and the app.
//
// A shift (StaffShift) has bus times per kind of day: 'weekday' (Monday to
// Saturday) and 'holiday' (Sundays and Grenada's public holidays, plus a
// company's own changes in ScheduleHoliday). On each kind of day it has a
// pickup run ('to_work') that leaves the first stop at `pickup`, and a drop-off
// run ('to_home') that leaves work at `dropoff`; either can be left out (a
// Sunday can have more pickups than drop-offs). The admin picks each run's bus.
// Shifts whose runs leave at the same time on the same bus share one run. Stop times are worked out from where each
// stop is along the bus's road and the route's learned speed; the admin can
// move any stop's time by a few minutes (`adjust`, per stop key).
//
// Staff are put on shifts per day of the week (StaffShiftAssignment.days).

export const DAY_TYPES = ['weekday', 'holiday'] as const;
export const DIRECTIONS = ['to_work', 'to_home'] as const;
export const SCHEDULE_TIME_ZONE = 'America/Grenada';
export const MAX_ADJUST_MIN = 60;
// Time a bus waits at each stop, and its speed when the route has no learned
// times yet (Grenada roads, minibus).
export const DWELL_S = 30;
export const FALLBACK_SPEED_MPS = 25 / 3.6;
const ROAD_FACTOR = 1.3;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, '0');

export const validTime = (s: unknown): s is string => typeof s === 'string' && HHMM.test(s);
export const toMinutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
export function fromMinutes(m: number) {
  const v = ((Math.round(m) % 1440) + 1440) % 1440;
  return pad(Math.floor(v / 60)) + ':' + pad(v % 60);
}
// "7:05 AM", for people.
export function clockText(m: number) {
  const v = ((Math.round(m) % 1440) + 1440) % 1440;
  const h = Math.floor(v / 60), min = v % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(min)} ${h < 12 ? 'AM' : 'PM'}`;
}

// ---------- dates and holidays ----------

const isoDate = (d: Date) => d.toISOString().slice(0, 10);
export function addDays(date: string, n: number) {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return isoDate(d);
}
export const weekdayOf = (date: string) => new Date(date + 'T12:00:00Z').getUTCDay();
// Today's date in Grenada.
export const scheduleToday = (now = Date.now()) => new Date(now).toLocaleDateString('en-CA', { timeZone: SCHEDULE_TIME_ZONE });
// Minutes since midnight, Grenada time.
export function minutesNow(now = Date.now()) {
  const [h, m] = new Date(now).toLocaleTimeString('en-GB', { timeZone: SCHEDULE_TIME_ZONE, hour12: false, hour: '2-digit', minute: '2-digit' }).split(':').map(Number);
  return (h % 24) * 60 + m;
}

// Easter Sunday (Gregorian), "Anonymous" algorithm.
export function easterSunday(year: number) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${pad(month)}-${pad(day)}`;
}
// The nth (1-based) given weekday of a month, e.g. the first Monday of August.
function nthWeekday(year: number, month: number, weekday: number, n: number) {
  const first = `${year}-${pad(month)}-01`;
  const offset = (weekday - weekdayOf(first) + 7) % 7;
  return addDays(first, offset + (n - 1) * 7);
}

// Grenada's public holidays for a year. A fixed-date holiday on a Sunday is
// kept on the next free day (Christmas on a Sunday: Boxing Day Monday,
// Christmas kept Tuesday).
export function grenadaHolidays(year: number) {
  const easter = easterSunday(year);
  const fixed = [
    [`${year}-01-01`, "New Year's Day"], [`${year}-02-07`, 'Independence Day'], [`${year}-05-01`, 'Labour Day'],
    [`${year}-10-25`, 'Thanksgiving Day'], [`${year}-12-25`, 'Christmas Day'], [`${year}-12-26`, 'Boxing Day'],
  ];
  const moving = [
    [addDays(easter, -2), 'Good Friday'], [addDays(easter, 1), 'Easter Monday'], [addDays(easter, 50), 'Whit Monday'],
    [addDays(easter, 60), 'Corpus Christi'], [nthWeekday(year, 8, 1, 1), 'Emancipation Day'],
    [nthWeekday(year, 8, 1, 2), 'Carnival Monday'], [addDays(nthWeekday(year, 8, 1, 2), 1), 'Carnival Tuesday'],
  ];
  const out = [...fixed, ...moving].map(([date, name]) => ({ date, name }));
  const taken = new Set(out.map((h) => h.date));
  for (const [date, name] of fixed) {
    if (weekdayOf(date) !== 0) continue;
    let kept = addDays(date, 1);
    while (taken.has(kept)) kept = addDays(kept, 1);
    taken.add(kept);
    out.push({ date: kept, name: name + ' (observed)' });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// Holidays for a year after a company's changes: built-in ones it runs as
// normal days are left out; its own extra days are added.
export function holidaysFor(year: number, changes: any[] = []) {
  const removed = new Set(changes.filter((c) => c?.kind === 'removed').map((c) => c.date));
  const list = grenadaHolidays(year).filter((h) => !removed.has(h.date)).map((h) => ({ ...h, built_in: true }));
  for (const c of changes) if (c?.kind === 'extra' && String(c.date).startsWith(year + '-')) list.push({ date: c.date, name: c.name || 'Company holiday', built_in: false });
  return list.sort((a, b) => a.date.localeCompare(b.date));
}
export function holidayOn(date: string, changes: any[] = []) {
  return holidaysFor(Number(date.slice(0, 4)), changes).find((h) => h.date === date) || null;
}
export function dayTypeOf(date: string, changes: any[] = []) {
  if (holidayOn(date, changes)) return 'holiday';
  return weekdayOf(date) === 0 ? 'holiday' : 'weekday';
}

// ---------- checking what the admin sends ----------

const cleanText = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
function cleanMinutes(v: unknown, fallback: number, max: number) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : fallback;
}

// A shift as saved, or { error }.
export function cleanShift(input: any) {
  const name = cleanText(input?.name, 60);
  if (!name) return { error: 'Give the shift a name, e.g. Early.' };
  const times: Record<string, { pickup: string; dropoff: string } | null> = {};
  for (const type of DAY_TYPES) {
    const t = input?.times?.[type];
    const pickup = t?.pickup || '', dropoff = t?.dropoff || '';
    if ((pickup && !validTime(pickup)) || (dropoff && !validTime(dropoff))) return { error: 'Enter bus times as times, e.g. 04:45.' };
    times[type] = pickup || dropoff ? { pickup, dropoff } : null;
  }
  if (!DAY_TYPES.some((t) => times[t])) return { error: 'Give the shift a pickup or drop-off time for at least one kind of day.' };
  const runs: Record<string, any> = {};
  for (const dir of DIRECTIONS) {
    const r = input?.runs?.[dir] || {};
    const adjust: Record<string, number> = {};
    for (const [key, v] of Object.entries(r.adjust || {}).slice(0, 200)) {
      const n = Number(v);
      if (typeof key === 'string' && key.length <= 80 && Number.isInteger(n) && n !== 0 && Math.abs(n) <= MAX_ADJUST_MIN) adjust[key] = n;
    }
    runs[dir] = { vehicle_id: cleanText(r.vehicle_id, 100), vehicle_name: cleanText(r.vehicle_name, 100), adjust };
  }
  return { shift: {
    name, active: input?.active !== false, times, runs,
    workplace_id: cleanText(input?.workplace_id, 100), workplace_name: cleanText(input?.workplace_name, 120),
  } };
}

// A person's week: { '0'..'6': shift id or '' } with only known shift ids.
export function cleanDays(input: any, shiftIds: Set<string>) {
  const days: Record<string, string> = {};
  for (let d = 0; d < 7; d++) {
    const v = input?.[d] ?? input?.[String(d)];
    days[String(d)] = typeof v === 'string' && shiftIds.has(v) ? v : '';
  }
  return days;
}
// One person's changes for single dates (overtime, a swapped shift, a day off):
// { 'YYYY-MM-DD': StaffShift id | 'off' }. Past dates and dates over a year
// ahead are dropped; at most 100 kept, soonest first.
export const MAX_SPECIAL_DATES = 100;
export function cleanDates(input: any, shiftIds: Set<string>, today: string) {
  const last = addDays(today, 366);
  const out: Record<string, string> = {};
  const keys = Object.keys(input && typeof input === 'object' ? input : {}).filter((d) => validDate(d) && d >= today && d <= last).sort();
  for (const d of keys) {
    const v = input[d];
    if (v === 'off' || (typeof v === 'string' && shiftIds.has(v))) out[d] = v;
    if (Object.keys(out).length >= MAX_SPECIAL_DATES) break;
  }
  return out;
}
export const validDate = (s: unknown): s is string => typeof s === 'string' && DATE.test(s) && !Number.isNaN(Date.parse(s + 'T12:00:00Z'));

// ---------- stop times ----------

const toRad = (d: number) => (d * Math.PI) / 180;
function straightMetres(aLat: number, aLng: number, bLat: number, bLng: number) {
  const x = toRad(bLng - aLng) * Math.cos(toRad((aLat + bLat) / 2)), y = toRad(bLat - aLat);
  return Math.hypot(x, y) * 6371000;
}

// The route's learned speed (m/s) from its stop-to-stop times
// (RouteTravelTimes.legs keyed 'lat,lng>lat,lng'), else a cautious default.
export function learnedSpeed(travelTimes: any) {
  let metres = 0, seconds = 0;
  for (const [key, entry] of Object.entries(travelTimes?.legs || {})) {
    const median = Number((entry as any)?.all?.median);
    const pts = key.split('>').map((p) => p.split(',').map(Number));
    if (!(median > 0) || pts.length !== 2 || pts.some((p) => p.length !== 2 || !p.every(Number.isFinite))) continue;
    metres += straightMetres(pts[0][0], pts[0][1], pts[1][0], pts[1][1]) * ROAD_FACTOR;
    seconds += median;
  }
  const speed = seconds > 60 && metres > 200 ? metres / seconds : FALLBACK_SPEED_MPS;
  return Math.min(20, Math.max(3, speed));
}

// The shift's bus times (minutes, or null) on a kind of day, or null when it
// doesn't run that day.
export function shiftTimes(shift: any, dayType: string) {
  const t = shift?.times?.[dayType];
  const pickup = validTime(t?.pickup) ? toMinutes(t.pickup) : null;
  const dropoff = validTime(t?.dropoff) ? toMinutes(t.dropoff) : null;
  return pickup == null && dropoff == null ? null : { pickup, dropoff };
}

/**
 * Stop times for one run.
 *   stops: the bus's stops toward work, in road order, each { key, name, along }
 *   roadLength: metres from the road's start to work (its end)
 *   to_work: leaves the first stop at `anchor` and drives toward work
 *   to_home: leaves work at `anchor` and drives the road backwards
 * -> { depart, arrive, stops: [{ key, name, minute, auto, adjust }] } (minutes)
 */
export function runTimes({ stops, roadLength, speed, direction, anchor, adjust = {} }: any) {
  const v = speed > 0 ? speed : FALLBACK_SPEED_MPS;
  const ordered = (stops || []).filter((s: any) => Number.isFinite(Number(s?.along))).slice().sort((a: any, b: any) => a.along - b.along);
  const end = Math.max(Number(roadLength) || 0, ...ordered.map((s: any) => Number(s.along)));
  const out: any[] = [];
  let reachesWork = anchor;
  if (direction === 'to_work') {
    let t = anchor, at = ordered[0]?.along ?? 0;
    for (const s of ordered) {
      t += (s.along - at) / v / 60;
      at = s.along;
      out.push({ key: s.key, name: s.name || 'Stop', auto: Math.round(t) });
      t += DWELL_S / 60;
    }
    reachesWork = Math.round(t + (end - at) / v / 60);
  } else {
    let t = anchor, at = end;
    for (let i = ordered.length - 1; i >= 0; i--) {
      const s = ordered[i];
      t += (at - s.along) / v / 60;
      at = s.along;
      out.push({ key: s.key, name: s.name || 'Stop', auto: Math.round(t) });
      t += DWELL_S / 60;
    }
  }
  for (const s of out) {
    const a = Number(adjust?.[s.key]) || 0;
    s.adjust = a;
    s.minute = s.auto + a;
  }
  const first = out[0]?.minute, last = out[out.length - 1]?.minute;
  return direction === 'to_work'
    ? { depart: first ?? anchor, arrive: reachesWork, stops: out }
    : { depart: anchor, arrive: last ?? anchor, stops: out };
}

// The anchor of a run: leaving the first stop (to_work) or leaving work
// (to_home); null when the shift has no such run that kind of day.
export function runAnchor(shift: any, dayType: string, direction: string) {
  const t = shiftTimes(shift, dayType);
  if (!t) return null;
  return direction === 'to_work' ? t.pickup : t.dropoff;
}

// The keys a rider can be listed under on an assignment.
export const riderKeys = (r: any) => [r?.user_id && 'user:' + r.user_id, r?.contact_id && 'contact:' + r.contact_id].filter(Boolean);

// The shift a rider works on a date, from the assignments (or '').
export function assignmentOf(rider: any, assignments: any[] = []) {
  const keys = new Set(riderKeys(rider));
  return assignments.find((a) => keys.has(a.person_key) || (a.user_id && a.user_id === rider?.user_id) || (a.contact_id && a.contact_id === rider?.contact_id)) || null;
}
// A single-date change wins over the person's usual week.
export function shiftOfRider(rider: any, date: string, assignments: any[] = []) {
  const row = assignmentOf(rider, assignments);
  const special = row?.dates?.[date];
  if (special === 'off') return '';
  if (special) return special;
  return row?.days?.[String(weekdayOf(date))] || '';
}

/**
 * A bus's runs on a date, earliest first.
 *   stopsFor(direction): the bus's road stops toward work + roadLength, or null
 * -> [{ id, shift_id, shift_name, direction, depart, arrive, stops }]
 */
export function busRunsOn({ shifts = [], date, changes = [], busId, roadStops, speed }: any) {
  const dayType = dayTypeOf(date, changes);
  const byTime = new Map();
  for (const shift of shifts) {
    if (shift?.active === false) continue;
    for (const dir of DIRECTIONS) {
      if (shift?.runs?.[dir]?.vehicle_id !== busId) continue;
      const anchor = runAnchor(shift, dayType, dir);
      if (anchor == null) continue;
      // One run per bus, direction and time: shifts that leave together share it
      // (the first shift's stop changes apply).
      const id = dir + ':' + fromMinutes(anchor);
      const same = byTime.get(id);
      if (same) { same.shift_ids.push(shift.id); same.shift_names.push(shift.name); continue; }
      const times = roadStops ? runTimes({ stops: roadStops.stops, roadLength: roadStops.roadLength, speed, direction: dir, anchor, adjust: shift.runs[dir].adjust }) : { depart: anchor, arrive: null, stops: [] };
      byTime.set(id, { id, shift_id: shift.id, shift_ids: [shift.id], shift_names: [shift.name], direction: dir, depart: times.depart, arrive: times.arrive, stops: times.stops });
    }
  }
  return [...byTime.values()]
    .map((r) => ({ ...r, shift_name: r.shift_names.length === 1 ? r.shift_names[0] : r.shift_names.join(' / ') }))
    .sort((a, b) => (a.depart ?? a.arrive ?? 0) - (b.depart ?? b.arrive ?? 0));
}

// Which of a bus's runs the tablet should be on now: the one in progress, else
// the next one today (up to 90 minutes ahead), else none.
export const RUN_LEAD_MIN = 90;
export const RUN_ALERT_MIN = 10;
export function currentRun(runs: any[] = [], minute: number) {
  const live = runs.find((r) => r.depart != null && r.arrive != null && minute >= r.depart - 5 && minute <= r.arrive + 15);
  if (live) return live;
  return runs.find((r) => r.depart != null && r.depart >= minute && r.depart - minute <= RUN_LEAD_MIN) || null;
}

// ---------- bus loads ----------

// How full a run is: staff booked on it (their shift that day, their stop on
// the bus's road) against the bus's seats. "Nearly" from the company's
// warning level (90% unless changed). Only the office is warned; nobody is
// stopped from booking.
export const NEARLY_FULL_PCT = 90;
export function cleanWarnPct(value: any) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= 50 && n <= 100 ? n : NEARLY_FULL_PCT;
}
export function loadLevel(booked: number, seats: any, pct: any = NEARLY_FULL_PCT) {
  const s = Number(seats);
  if (!(s > 0)) return booked > 0 ? 'no_seats' : 'ok';
  if (booked > s) return 'over';
  if (booked === s) return 'full';
  if (booked >= Math.ceil((s * cleanWarnPct(pct)) / 100)) return 'nearly';
  return 'ok';
}
