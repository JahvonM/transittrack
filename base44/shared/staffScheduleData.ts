// Reading the staff schedule from the database, for the staffSchedule
// function (admin page, staff "My bus times") and the driver tablet
// (driverSession). The rules are in staffSchedule.ts.

import { busRoadStops } from './routeRiders.ts';
import { placeOnRoad } from './pickupStops.ts';
import {
  DIRECTIONS, DAY_TYPES, addDays, busRunsOn, dayTypeOf, holidayOn, learnedSpeed, runAnchor, runTimes,
  scheduleToday, shiftOfRider, assignmentOf, shiftTimes, weekdayOf, cleanWarnPct, loadLevel,
} from './staffSchedule.ts';

export async function scheduleRows(db, companyId) {
  const [shifts, assignments, changes] = await Promise.all([
    db.StaffShift.filter({ company_id: companyId }, 'created_date', 200).catch(() => []),
    db.StaffShiftAssignment.filter({ company_id: companyId }, '-updated_date', 5000).catch(() => []),
    db.ScheduleHoliday.filter({ company_id: companyId }, 'date', 500).catch(() => []),
  ]);
  return {
    shifts: shifts.filter((s) => s.company_id === companyId),
    assignments: assignments.filter((a) => a.company_id === companyId),
    changes: changes.filter((c) => c.company_id === companyId),
  };
}

// A bus's stops toward work with where each is along the road, its riders,
// and the road's length; plus the route's learned speed. Null without a road.
export async function busRoad(db, bus) {
  if (!bus?.route_id) return null;
  const route = await db.Route.get(bus.route_id).catch(() => null);
  if (!route || route.company_id !== bus.company_id) return null;
  const [plan, times] = await Promise.all([
    busRoadStops(db, route, bus.id).catch(() => null),
    db.RouteTravelTimes.filter({ route_id: route.id }, '-learned_at', 1).catch(() => []),
  ]);
  if (!plan) return null;
  const last = plan.road[plan.road.length - 1];
  const roadLength = placeOnRoad(plan.road, last[1], last[0])?.along || 0;
  return { route, roadLength, stops: plan.stops, speed: learnedSpeed(times[0]) };
}

// Each shift's runs worked out for every kind of day, for the admin page.
// Stop riders are names (admins only).
export async function shiftPreviews(db, shifts, buses) {
  const roads = new Map();
  const roadOf = async (busId) => {
    if (!roads.has(busId)) roads.set(busId, busRoad(db, buses.find((b) => b.id === busId)));
    return roads.get(busId);
  };
  const out = {};
  for (const shift of shifts) {
    out[shift.id] = {};
    for (const dir of DIRECTIONS) {
      const busId = shift.runs?.[dir]?.vehicle_id;
      out[shift.id][dir] = {};
      if (!busId) continue;
      const road = await roadOf(busId);
      for (const type of DAY_TYPES) {
        const anchor = runAnchor(shift, type, dir);
        if (anchor == null) continue;
        if (!road) { out[shift.id][dir][type] = { no_road: true, depart: anchor, arrive: null, stops: [] }; continue; }
        const times = runTimes({ stops: road.stops, roadLength: road.roadLength, speed: road.speed, direction: dir, anchor, adjust: shift.runs[dir].adjust });
        const ridersAt = new Map(road.stops.map((s) => [s.key, s.riders.map((r) => r.name || 'Passenger')]));
        out[shift.id][dir][type] = { ...times, speed_kmh: Math.round(road.speed * 3.6), stops: times.stops.map((s) => ({ ...s, riders: ridersAt.get(s.key) || [] })) };
      }
    }
  }
  return out;
}

// Today's runs for the driver tablet. Each run lists the refs (directory card
// id, else account id: the tablet's staff ids) of the riders on that shift
// today; riders on no shift today aren't listed and the tablet keeps them.
export async function busSchedule(db, bus, now = Date.now()) {
  const { shifts, assignments, changes } = await scheduleRows(db, bus.company_id);
  const mine = shifts.filter((s) => s.active !== false && DIRECTIONS.some((d) => s.runs?.[d]?.vehicle_id === bus.id));
  const date = scheduleToday(now);
  if (!mine.length) return { date, day_type: dayTypeOf(date, changes), runs: [] };
  const road = await busRoad(db, bus);
  const runs = busRunsOn({ shifts: mine, date, changes, busId: bus.id, roadStops: road, speed: road?.speed });
  const riders = road ? road.stops.flatMap((s) => s.riders) : [];
  return {
    date, day_type: dayTypeOf(date, changes), holiday: holidayOn(date, changes)?.name || '',
    runs: runs.map((r) => ({
      ...r, stops: r.stops.map((s) => ({ key: s.key, name: s.name, minute: s.minute })),
      refs: [...new Set(riders.filter((x) => r.shift_ids.includes(shiftOfRider(x, date, assignments))).map((x) => x.contact_id || x.user_id).filter(Boolean))],
    })),
  };
}

// Riders' next days (staff "My bus times", and change alerts).
// `riders`: [{ user_id, contact_id }] -> one list of days per rider, in order.
// Rows and bus roads are read once for everyone.
export async function riderDays(db, companyId, riders, { days: count = 7, now = Date.now(), rows = null } = {}) {
  const { shifts, assignments, changes } = rows || await scheduleRows(db, companyId);
  const byId = new Map(shifts.map((s) => [s.id, s]));
  const buses = new Map();
  const busOf = async (id) => {
    if (!id) return null;
    if (!buses.has(id)) buses.set(id, db.Vehicle.get(id).then(async (bus) => (bus?.company_id === companyId ? { bus, road: await busRoad(db, bus) } : null)).catch(() => null));
    return buses.get(id);
  };
  const today = scheduleToday(now);
  const out = [];
  for (const rider of riders) {
    const keys = new Set([rider.user_id && 'user:' + rider.user_id, rider.contact_id && 'contact:' + rider.contact_id].filter(Boolean));
    const myStop = (road) => road?.stops.find((s) => s.riders.some((r) => keys.has('user:' + r.user_id) || keys.has('contact:' + r.contact_id)));
    const list = [];
    for (let i = 0; i < count; i++) {
      const date = addDays(today, i);
      const type = dayTypeOf(date, changes);
      const shift = byId.get(shiftOfRider(rider, date, assignments));
      const special = assignmentOf(rider, assignments)?.dates?.[date] || '';
      const day = { date, weekday: weekdayOf(date), day_type: type, holiday: holidayOn(date, changes)?.name || '', special: special ? (special === 'off' ? 'off' : 'changed') : '', shift: null as any, pickup: null as any, dropoff: null as any };
      const window = shift && shift.active !== false ? shiftTimes(shift, type) : null;
      if (window) {
        day.shift = { name: shift.name, pickup: window.pickup, dropoff: window.dropoff };
        for (const dir of DIRECTIONS) {
          const found = await busOf(shift.runs?.[dir]?.vehicle_id);
          if (!found) continue;
          const anchor = runAnchor(shift, type, dir);
          if (anchor == null) continue;
          const stop = myStop(found.road);
          const times = found.road ? runTimes({ stops: found.road.stops, roadLength: found.road.roadLength, speed: found.road.speed, direction: dir, anchor, adjust: shift.runs[dir].adjust }) : null;
          const at = stop ? times?.stops.find((s) => s.key === stop.key) : null;
          const run = { bus_name: found.bus.name || 'Bus', stop_name: stop?.name || '', minute: at ? at.minute : null };
          if (dir === 'to_work') day.pickup = { ...run, leaves: anchor, arrive: times?.arrive ?? null };
          else day.dropoff = { ...run, leaves: anchor };
        }
      }
      list.push(day);
    }
    out.push(list);
  }
  return out;
}

// A rider's next 7 days. `rider`: { user_id, contact_id }.
export async function riderWeek(db, companyId, rider, now = Date.now()) {
  return (await riderDays(db, companyId, [rider], { now }))[0];
}

// ---------- telling staff about changes ----------

// What a staff member sees for one day, as a short string: two days with the
// same signature look the same to them.
export const daySignature = (d) => !d.shift ? 'off'
  : [d.shift.name, d.shift.pickup ?? '', d.shift.dropoff ?? '', d.pickup?.bus_name || '', d.pickup?.minute ?? d.pickup?.leaves ?? '', d.dropoff?.bus_name || '', d.dropoff?.leaves ?? ''].join('|');
export const NOTICE_DAYS = 14;

// The days that changed since the person was last told. `told`: their
// assignment's notified_days ({ date: signature }); null means never told,
// and then every day they work counts. A date they were never told about
// (it has just come into the window) doesn't count: it is their usual week.
export function changedDays(days, told) {
  if (!told) return days.filter((d) => d.shift);
  return days.filter((d) => d.date in told && told[d.date] !== daySignature(d));
}

// "Tue 15 Dec: Evening, pickup 2:24 PM" for the alert's text.
const SHORT_DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
export function changeLine(d, clock) {
  const when = SHORT_DAY.format(new Date(d.date + 'T12:00:00Z'));
  if (!d.shift) return `${when}: no shift`;
  const pickup = d.pickup?.minute != null ? `, pickup ${clock(d.pickup.minute)}` : '';
  return `${when}: ${d.shift.name}${pickup}`;
}

// ---------- printable timetable ----------

// A bus's runs for 7 days from `from`, with each stop's planned time and the
// names of who gets on (or off) there that day. Admins only.
export async function busWeek(db, bus, from) {
  const { shifts, assignments, changes } = await scheduleRows(db, bus.company_id);
  const mine = shifts.filter((s) => s.active !== false && DIRECTIONS.some((d) => s.runs?.[d]?.vehicle_id === bus.id));
  const road = mine.length ? await busRoad(db, bus) : null;
  const ridersAt = new Map((road?.stops || []).map((s) => [s.key, s.riders]));
  const days = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(from, i);
    const runs = mine.length ? busRunsOn({ shifts: mine, date, changes, busId: bus.id, roadStops: road, speed: road?.speed }) : [];
    days.push({
      date, day_type: dayTypeOf(date, changes), holiday: holidayOn(date, changes)?.name || '',
      runs: runs.map((r) => ({
        id: r.id, shift_name: r.shift_name, direction: r.direction, depart: r.depart, arrive: r.arrive,
        stops: r.stops.map((s) => ({
          name: s.name, minute: s.minute,
          riders: (ridersAt.get(s.key) || []).filter((x) => r.shift_ids.includes(shiftOfRider(x, date, assignments))).map((x) => x.name || 'Passenger'),
        })),
      })),
    });
  }
  return { bus: { id: bus.id, name: bus.name || 'Bus' }, route_name: road?.route?.name || '', no_road: mine.length > 0 && !road, from, days };
}

// ---------- stop times from real trips ----------

export const SUGGEST_LOOKBACK_DAYS = 28;
export const SUGGEST_MIN_TRIPS = 3;
const GRENADA_OFFSET_MIN = -4 * 60; // America/Grenada, no daylight saving
const tapDate = (ms) => new Date(ms + GRENADA_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
const tapMinute = (ms) => { const d = new Date(ms + GRENADA_OFFSET_MIN * 60_000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const median = (xs) => { const a = [...xs].sort((x, y) => x - y); const m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2); };

/**
 * When the bus really reached each stop on a shift's run, from riders' taps
 * over the last 4 weeks: boarding taps for the pickup run, exit taps for the
 * drop-off run. Only days the rider was on this shift, of this kind of day,
 * and taps within 45 minutes of the planned time count.
 *   taps: StaffCheckIn rows ({ person_key, status, boarded_at, vehicle_id })
 * -> [{ key, name, planned, auto, usual, trips, adjust }] adjust = what makes
 *    the stop's time the usual one (null when fewer than 3 trips).
 */
export function suggestStopTimes({ shift, direction, dayType, road, taps, assignments, changes, now = Date.now() }) {
  const busId = shift?.runs?.[direction]?.vehicle_id;
  const anchor = runAnchor(shift, dayType, direction);
  if (!busId || anchor == null || !road) return [];
  const times = runTimes({ stops: road.stops, roadLength: road.roadLength, speed: road.speed, direction, anchor, adjust: shift.runs[direction].adjust });
  const plannedAt = new Map(times.stops.map((s) => [s.key, s]));
  const status = direction === 'to_work' ? 'boarded' : 'off_board';
  const since = now - SUGGEST_LOOKBACK_DAYS * 86400_000;
  const stopOf = new Map();
  for (const stop of road.stops) for (const r of stop.riders) {
    if (r.user_id) stopOf.set('user:' + r.user_id, { stop, rider: r });
    if (r.contact_id) stopOf.set('contact:' + r.contact_id, { stop, rider: r });
  }
  const seen = new Map(); // stop key -> minutes (one per rider per day)
  const once = new Set();
  for (const t of taps) {
    if (t.vehicle_id !== busId || t.status !== status) continue;
    const ms = Date.parse(t.boarded_at || '');
    if (!Number.isFinite(ms) || ms < since || ms > now) continue;
    const found = stopOf.get(t.person_key);
    if (!found) continue;
    const date = tapDate(ms);
    if (dayTypeOf(date, changes) !== dayType) continue;
    if (shiftOfRider(found.rider, date, assignments) !== shift.id) continue;
    const planned = plannedAt.get(found.stop.key);
    if (!planned) continue;
    const minute = tapMinute(ms);
    if (Math.abs(minute - planned.minute) > 45) continue;
    const tag = found.stop.key + '|' + t.person_key + '|' + date;
    if (once.has(tag)) continue;
    once.add(tag);
    if (!seen.has(found.stop.key)) seen.set(found.stop.key, []);
    seen.get(found.stop.key).push(minute);
  }
  return times.stops.map((s) => {
    const mins = seen.get(s.key) || [];
    const usual = mins.length ? median(mins) : null;
    const enough = mins.length >= SUGGEST_MIN_TRIPS;
    return { key: s.key, name: s.name, planned: s.minute, auto: s.auto, usual, trips: mins.length, adjust: enough ? Math.max(-60, Math.min(60, usual - s.auto)) : null };
  });
}

// ---------- bus loads ----------

export const LOAD_DAYS = 14;

// Runs that are full or nearly full over the next `days` days, for one
// company: each with its date, bus, time, who is booked and the seats. Buses
// with runs but no seat count are listed apart (`no_seats`). Buses without a
// road have no stops, so no one can be counted on them: they are left out.
export async function busLoads(db, company, { from = scheduleToday(), days = LOAD_DAYS, rows = null } = {}) {
  const companyId = company.id;
  const pct = cleanWarnPct(company.load_warn_pct);
  const { shifts, assignments, changes } = rows || await scheduleRows(db, companyId);
  const active = shifts.filter((s) => s.active !== false);
  const busIds = [...new Set(active.flatMap((s) => DIRECTIONS.map((d) => s.runs?.[d]?.vehicle_id)).filter(Boolean))].slice(0, 30);
  const runs = [], noSeats = [];
  for (const busId of busIds) {
    const bus = await db.Vehicle.get(busId).catch(() => null);
    if (!bus || bus.company_id !== companyId) continue;
    const mine = active.filter((s) => DIRECTIONS.some((d) => s.runs?.[d]?.vehicle_id === bus.id));
    const road = await busRoad(db, bus);
    if (!road) continue;
    const riders = road.stops.flatMap((s) => s.riders);
    const seats = Number(bus.capacity) > 0 ? Number(bus.capacity) : null;
    let unseated = false;
    for (let i = 0; i < days; i++) {
      const date = addDays(from, i);
      for (const r of busRunsOn({ shifts: mine, date, changes, busId: bus.id, roadStops: road, speed: road.speed })) {
        const booked = new Set(riders.filter((x) => r.shift_ids.includes(shiftOfRider(x, date, assignments))).map((x) => x.contact_id || x.user_id || x.name)).size;
        const level = loadLevel(booked, seats, pct);
        if (level === 'no_seats') { unseated = true; continue; }
        if (level === 'ok') continue;
        runs.push({ date, bus_id: bus.id, bus_name: bus.name || 'Bus', run_id: r.id, direction: r.direction, depart: r.depart, shift_name: r.shift_name, shift_ids: r.shift_ids, booked, seats, level });
      }
    }
    if (unseated) noSeats.push({ bus_id: bus.id, bus_name: bus.name || 'Bus' });
  }
  runs.sort((a, b) => a.date.localeCompare(b.date) || (a.depart ?? 0) - (b.depart ?? 0) || a.bus_name.localeCompare(b.bus_name));
  return { from, days, warn_pct: pct, runs, no_seats: noSeats };
}
