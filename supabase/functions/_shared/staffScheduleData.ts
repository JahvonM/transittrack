// Reading the staff schedule from the database, for the staffSchedule
// function (admin page, staff "My bus times") and the driver tablet
// (driverSession). The rules are in staffSchedule.ts.

import { busRoadStops } from './routeRiders.ts';
import { placeOnRoad } from './pickupStops.ts';
import {
  DIRECTIONS, DAY_TYPES, addDays, busRunsOn, dayTypeOf, holidayOn, learnedSpeed, runAnchor, runTimes,
  scheduleToday, shiftOfRider, assignmentOf, shiftWindow, weekdayOf,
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
        if (!road) { out[shift.id][dir][type] = { no_road: true, depart: dir === 'to_home' ? anchor : null, arrive: dir === 'to_work' ? anchor : null, stops: [] }; continue; }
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
      refs: [...new Set(riders.filter((x) => shiftOfRider(x, date, assignments) === r.shift_id).map((x) => x.contact_id || x.user_id).filter(Boolean))],
    })),
  };
}

// A rider's next 7 days (staff "My bus times"). `rider`: { user_id, contact_id }.
export async function riderWeek(db, companyId, rider, now = Date.now()) {
  const { shifts, assignments, changes } = await scheduleRows(db, companyId);
  const byId = new Map(shifts.map((s) => [s.id, s]));
  const buses = new Map();
  const busOf = async (id) => {
    if (!id) return null;
    if (!buses.has(id)) buses.set(id, db.Vehicle.get(id).then(async (bus) => (bus?.company_id === companyId ? { bus, road: await busRoad(db, bus) } : null)).catch(() => null));
    return buses.get(id);
  };
  const keys = new Set([rider.user_id && 'user:' + rider.user_id, rider.contact_id && 'contact:' + rider.contact_id].filter(Boolean));
  const myStop = (road) => road?.stops.find((s) => s.riders.some((r) => keys.has('user:' + r.user_id) || keys.has('contact:' + r.contact_id)));
  const today = scheduleToday(now);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(today, i);
    const type = dayTypeOf(date, changes);
    const shift = byId.get(shiftOfRider(rider, date, assignments));
    const special = assignmentOf(rider, assignments)?.dates?.[date] || '';
    const day = { date, weekday: weekdayOf(date), day_type: type, holiday: holidayOn(date, changes)?.name || '', special: special ? (special === 'off' ? 'off' : 'changed') : '', shift: null as any, pickup: null as any, dropoff: null as any };
    const window = shift && shift.active !== false ? shiftWindow(shift, type) : null;
    if (window) {
      day.shift = { name: shift.name, start: window.start, end: window.end };
      for (const dir of DIRECTIONS) {
        const found = await busOf(shift.runs?.[dir]?.vehicle_id);
        if (!found) continue;
        const anchor = runAnchor(shift, type, dir);
        const stop = myStop(found.road);
        const times = found.road ? runTimes({ stops: found.road.stops, roadLength: found.road.roadLength, speed: found.road.speed, direction: dir, anchor, adjust: shift.runs[dir].adjust }) : null;
        const at = stop ? times?.stops.find((s) => s.key === stop.key) : null;
        const run = { bus_name: found.bus.name || 'Bus', stop_name: stop?.name || '', minute: at ? at.minute : null };
        if (dir === 'to_work') day.pickup = { ...run, arrive: anchor };
        else day.dropoff = { ...run, leaves: anchor };
      }
    }
    days.push(day);
  }
  return days;
}
