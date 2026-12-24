// Office displays (Admin → Office displays): read-only operations screens for
// office monitors and TVs. What a display may receive is decided here, on the
// server, from its saved settings: only its companies and buses, and never
// passenger phone numbers, addresses, signatures, card or access credentials.
// Guest names only when an administrator turned them on; driver and client
// names can be turned off. Nothing a display may not show is sent to it.

import { onBoardCount } from './boardingEvents.ts';
import { clockText, dayTypeOf, holidayOn, scheduleToday, shiftTimes, validTime, weekdayOf } from './staffSchedule.ts';

export const LAYOUTS = ['fleet', 'cameras', 'dispatch', 'maintenance', 'calendar', 'bookings', 'notes', 'todo', 'staff', 'drivers', 'clock', 'report', 'pickups', 'flights'];

// The iPad remote's Next and Back step through the screens in this order
// (cameras only when cameras are chosen for the screen).
export const REMOTE_ORDER = ['fleet', 'calendar', 'pickups', 'flights', 'bookings', 'staff', 'drivers', 'clock', 'report', 'dispatch', 'maintenance', 'notes', 'todo', 'cameras'];
// One-off commands the screen carries out once: reload the page, or (in the
// McSween TV app) come back to the front.
export const REMOTE_COMMANDS = ['refresh', 'front', 'home'];
export const REMOTE_COMMAND_TTL_MS = 2 * 60_000;

export function stepLayout(d: any, dir: number) {
  const order = REMOTE_ORDER.filter((l) => LAYOUTS.includes(l) && (l !== 'cameras' || (d.camera_device_ids || []).length > 0));
  const at = order.indexOf(d.layout || 'fleet');
  if (at < 0) return order[0];
  return order[(at + (dir < 0 ? -1 : 1) + order.length) % order.length];
}

// The pending one-off command, if it is recent enough to still carry out.
export function remoteCommand(d: any, now = Date.now()) {
  const c = d?.remote_command;
  if (!c || typeof c.id !== 'string' || !REMOTE_COMMANDS.includes(c.name)) return null;
  const at = Date.parse(c.at);
  if (!(at > now - REMOTE_COMMAND_TTL_MS) || at > now + 60_000) return null;
  return { id: c.id, name: c.name, at: c.at };
}
// Layouts the timetable can switch to (never the camera layout).
export const SCHEDULABLE = LAYOUTS.filter((l) => l !== 'cameras');
export const MAX_TIMETABLE = 8;
// The timetable: from this time of day (screen's clock), show this layout.
export function cleanTimetable(input: any) {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const rows = input.filter((r) => r && validTime(r.from) && SCHEDULABLE.includes(r.layout) && !seen.has(r.from) && seen.add(r.from))
    .map((r) => ({ from: r.from, layout: r.layout }));
  return rows.sort((a, b) => a.from.localeCompare(b.from)).slice(0, MAX_TIMETABLE);
}
// Any screen but the cameras can take turns (picked on the iPad remote).
export const ROTATABLE = SCHEDULABLE;
export const THEMES = ['dark', 'light'];
export const TEXT_SIZES = ['normal', 'large', 'xlarge'];
export const DENSITIES = ['comfortable', 'compact'];
// A monitor on the admin's own computer: renewed by the desktop app every
// 20 minutes while an administrator is signed in there.
export const WINDOW_TTL_MS = 2 * 60 * 60_000;
// A paired screen: until revoked, re-paired, or 30 days after pairing.
export const PAIRED_TTL_MS = 30 * 24 * 60 * 60_000;
export const PAIRING_TTL_MS = 10 * 60_000;
export const MAX_CAMERAS = 4;
export const FEED_MS = 15_000;
// Grenada is UTC-4 all year (America/Grenada has no daylight saving).
const LOCAL_OFFSET_MS = -4 * 60 * 60_000;
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// Office hours: outside them the screen shows nothing (like Screen off) and
// comes back by itself. Days are 0 = Sunday … 6 = Saturday, times the
// office's clock (Grenada). "Turn screen on" outside the hours keeps it on
// until the hours would next turn it on anyway (hours_skip_until).
export const OFFICE_HOURS_DEFAULT = { on: false, days: [1, 2, 3, 4, 5, 6], start: '06:00', end: '19:00' };
export function cleanOfficeHours(input: any) {
  const days = Array.isArray(input?.days) ? [...new Set(input.days.filter((x: unknown) => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 6))].sort() as number[] : OFFICE_HOURS_DEFAULT.days;
  const start = validTime(input?.start) ? input.start : OFFICE_HOURS_DEFAULT.start;
  const end = validTime(input?.end) ? input.end : OFFICE_HOURS_DEFAULT.end;
  return { on: input?.on === true && days.length > 0 && start !== end, days, start, end };
}
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
// Whether the office hours have the screen on at this moment.
export function inOfficeHours(hours: any, now = Date.now()) {
  const h = cleanOfficeHours(hours);
  if (!h.on) return true;
  const local = now + LOCAL_OFFSET_MS;
  const mins = Math.floor((local % 86_400_000) / 60_000), day = new Date(local).getUTCDay();
  const start = minutesOf(h.start), end = minutesOf(h.end);
  if (start < end) return h.days.includes(day) && mins >= start && mins < end;
  // Overnight hours (say 18:00–02:00): after midnight belongs to the day before.
  return (h.days.includes(day) && mins >= start) || (h.days.includes((day + 6) % 7) && mins < end);
}
// When the office hours next turn the screen on, looking up to 8 days ahead.
export function nextWake(hours: any, now = Date.now()) {
  const h = cleanOfficeHours(hours);
  if (!h.on) return null;
  let t = Math.ceil(now / 60_000) * 60_000;
  const step = 15 * 60_000, limit = now + 8 * 86_400_000;
  // Find the first minute that is in hours: coarse steps, then minute by minute.
  while (t < limit && !inOfficeHours(h, t)) t += step;
  if (t >= limit) return null;
  let back = t - step + 60_000;
  if (back <= now) back = Math.ceil(now / 60_000) * 60_000;
  for (let m = back; m <= t; m += 60_000) if (inOfficeHours(h, m)) return m;
  return t;
}
// Outside office hours (and not turned on by hand): { until } when it wakes.
export function asleep(d: any, now = Date.now()) {
  if (inOfficeHours(d?.office_hours, now)) return null;
  if (Date.parse(d?.hours_skip_until) > now) return null;
  const wake = nextWake(d?.office_hours, now);
  return { until: wake ? new Date(wake).toISOString() : null };
}

// A message from the iPad, big across the TV for a few minutes.
export const MESSAGE_MAX = 160;
export const MESSAGE_MINUTES = [5, 15, 30, 60, 120];
export function cleanMessage(input: any, now = Date.now()) {
  const t = String(input?.text ?? '').replace(/[\u0000-\u001F\u007F<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MESSAGE_MAX);
  if (!t) fail(400, 'Type or say the message first.');
  const minutes = MESSAGE_MINUTES.includes(Number(input?.minutes)) ? Number(input.minutes) : 15;
  return { id: crypto.randomUUID(), text: t, until: new Date(now + minutes * 60_000).toISOString() };
}
export function activeMessage(d: any, now = Date.now()) {
  const m = d?.message;
  if (!m || typeof m.text !== 'string' || !m.text || !(Date.parse(m.until) > now)) return null;
  return { id: String(m.id || ''), text: text(m.text, MESSAGE_MAX), until: m.until };
}

export function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

// The live channel a screen listens on for "check now" (Supabase Realtime,
// public broadcast). It carries no data, only a nudge to fetch the feed at
// once instead of waiting up to 15 s; the name comes from the screen's
// credential (so it changes when the screen is paired again) and is sent only
// to that screen.
export async function pokeChannel(credentialHash: unknown) {
  if (typeof credentialHash !== 'string' || !credentialHash) return null;
  return 'office-tv-' + (await sha256Hex('office-tv-poke:' + credentialHash)).slice(0, 40);
}

export async function sha256Hex(value: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(value))));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
export function randomToken(bytes = 32) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
}
// Same-length comparison that doesn't stop at the first difference.
export function sameHash(a: string, b: string) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
// Six characters people can read off a TV across a room (no 0/O, 1/I/L).
export function pairingCode() {
  const max = 256 - (256 % CODE_ALPHABET.length);
  let out = '';
  while (out.length < 6) {
    const b = crypto.getRandomValues(new Uint8Array(1))[0];
    if (b < max) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  }
  return out;
}
export const normalizeCode = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);

const text = (v: unknown, max = 60) => String(v ?? '').replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, max);
const ids = (v: unknown) => Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x)))] : [];
const oneOf = (v: unknown, list: string[], fallback: string) => (typeof v === 'string' && list.includes(v) ? v : fallback);

// Settings from Admin → Office displays, checked against what exists.
export function cleanSettings(input: any, { companies = [], vehicles = [], creating = false }: any) {
  const name = text(input?.name);
  if (!name) fail(400, 'Give the display a name, such as Office TV');
  const companyIds = ids(input?.company_ids).filter((id) => companies.some((c: any) => c.id === id));
  if (!companyIds.length) fail(400, 'Choose at least one company to show');
  const vehicleIds = ids(input?.vehicle_ids).filter((id) => vehicles.some((v: any) => v.id === id && companyIds.includes(v.company_id)));
  const rotateLayouts = ids(input?.rotate_layouts).filter((l) => ROTATABLE.includes(l));
  const rotate = input?.rotate === true && rotateLayouts.length >= 2;
  const seconds = Math.round(Number(input?.rotate_seconds));
  const out: any = {
    name,
    company_ids: companyIds,
    vehicle_ids: vehicleIds,
    layout: oneOf(input?.layout, LAYOUTS, 'fleet'),
    rotate,
    rotate_layouts: rotateLayouts,
    rotate_seconds: Number.isFinite(seconds) ? Math.min(600, Math.max(20, seconds)) : 60,
    theme: oneOf(input?.theme, THEMES, 'dark'),
    text_size: oneOf(input?.text_size, TEXT_SIZES, 'large'),
    density: oneOf(input?.density, DENSITIES, 'comfortable'),
    show_driver_names: input?.show_driver_names !== false,
    show_client_names: input?.show_client_names !== false,
    show_guest_names: input?.show_guest_names === true,
    show_alerts: input?.show_alerts !== false,
    show_weather: input?.show_weather !== false,
    auto_schedule: cleanTimetable(input?.auto_schedule),
    auto_on: input?.auto_on !== false,
    camera_device_ids: ids(input?.camera_device_ids).slice(0, MAX_CAMERAS),
    office_hours: cleanOfficeHours(input?.office_hours),
  };
  if (creating) out.kind = oneOf(input?.kind, ['window', 'paired'], 'window');
  return out;
}

// For Admin → Office displays. Never the credential.
export function publicDisplay(d: any, now = Date.now()) {
  return {
    id: d.id, name: d.name, kind: d.kind, status: d.status || 'active',
    company_ids: d.company_ids || [], vehicle_ids: d.vehicle_ids || [], layout: d.layout || 'fleet',
    rotate: !!d.rotate, rotate_layouts: d.rotate_layouts || [], rotate_seconds: d.rotate_seconds || 60,
    theme: d.theme || 'dark', text_size: d.text_size || 'large', density: d.density || 'comfortable',
    show_driver_names: d.show_driver_names !== false, show_client_names: d.show_client_names !== false, show_guest_names: d.show_guest_names === true, show_alerts: d.show_alerts !== false, show_weather: d.show_weather !== false,
    auto_schedule: cleanTimetable(d.auto_schedule), auto_on: d.auto_on !== false,
    blanked: !!d.blanked, camera_device_ids: d.camera_device_ids || [],
    connected: !!d.credential_hash && Date.parse(d.credential_expires_at) > now,
    access_until: d.credential_hash ? d.credential_expires_at || null : null,
    paired_at: d.paired_at || null, last_seen_at: d.last_seen_at || null,
    office_hours: cleanOfficeHours(d.office_hours), asleep: asleep(d, now),
    message: activeMessage(d, now),
    wall_remote: d.remote_credential_hash && Date.parse(d.remote_credential_expires_at) > now
      ? { paired_at: d.remote_paired_at || null, last_seen_at: d.remote_last_seen_at || null } : null,
  };
}

// What the display itself is told about its own settings.
export function displaySettings(d: any) {
  const p = publicDisplay(d);
  return {
    id: p.id, name: p.name, kind: p.kind, layout: p.layout, rotate: p.rotate, rotate_layouts: p.rotate_layouts, rotate_seconds: p.rotate_seconds,
    theme: p.theme, text_size: p.text_size, density: p.density, blanked: p.blanked,
    show_driver_names: p.show_driver_names, show_client_names: p.show_client_names, show_guest_names: p.show_guest_names, show_alerts: p.show_alerts, show_weather: p.show_weather, auto_schedule: p.auto_schedule, auto_on: p.auto_on,
    remote_command: remoteCommand(d),
    message: p.message,
  };
}

export function layoutsInUse(d: any) {
  const set = new Set([d.layout || 'fleet']);
  if (d.rotate) for (const l of d.rotate_layouts || []) if (ROTATABLE.includes(l)) set.add(l);
  if (d.auto_on !== false) for (const r of cleanTimetable(d.auto_schedule)) set.add(r.layout);
  return set;
}

// The display's companies, and its buses if it was limited to some.
export function inScope(d: any, companyId: unknown, vehicleId?: unknown) {
  if (!(d.company_ids || []).includes(companyId)) return false;
  const only = d.vehicle_ids || [];
  return !only.length || !vehicleId || only.includes(vehicleId);
}
const busOnly = (d: any, vehicleId: unknown) => { const only = d.vehicle_ids || []; return !only.length || only.includes(vehicleId); };

export function localDayStart(now = Date.now()) {
  const local = now + LOCAL_OFFSET_MS;
  return local - (local % 86_400_000) - LOCAL_OFFSET_MS;
}
const ms = (iso: unknown) => (typeof iso === 'string' ? Date.parse(iso) : NaN);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function feedVehicles(d: any, vehicles: any[]) {
  return vehicles.filter((v) => inScope(d, v.company_id) && busOnly(d, v.id)).map((v) => ({
    id: v.id, name: v.name || 'Bus', fleet_number: v.fleet_number || '', plate_number: v.plate_number || '', company_id: v.company_id,
    type: v.type || 'bus', status: v.status || 'offline', in_service: v.in_service !== false,
    current_lat: num(v.current_lat), current_lng: num(v.current_lng), heading: num(v.heading), speed: num(v.speed),
    last_location_update: v.last_location_update || null, tracking_active: !!v.tracking_active,
    driver_name: d.show_driver_names !== false ? v.driver_name || '' : '',
  })).sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
}

// Tablets as connectivity only: when each last checked in, battery. Shaped
// like KioskDevice so the fleet workspace's own rules (src/lib/fleetWorkspace.js)
// read them the same way.
export function feedTablets(d: any, kiosks: any[]) {
  return kiosks.filter((k) => inScope(d, k.company_id) && k.vehicle_id && busOnly(d, k.vehicle_id) && k.paired && k.status === 'active' && !k.personal)
    .map((k) => ({
      id: k.id, vehicle_id: k.vehicle_id, kiosk_type: k.kiosk_type, label: text(k.label, 40), paired: true, status: 'active', last_seen: k.last_seen || null,
      helper_health: { battery: num(k.helper_health?.battery), charging: k.helper_health?.charging === true },
    }));
}

// The McSween kiosk app's direct viewing, on a driver tablet (the road-facing
// camera). Boarding tablets' QR cameras are never offered. Same rule as
// cameraTablets in src/lib/fleetWorkspace.js.
export const cameraCapable = (k: any) => !!k && k.kiosk_type === 'driver' && !k.personal && k.paired && k.status === 'active'
  && k.helper_health?.support_available === true && k.helper_health?.support_transport === 'webrtc';

// How many are on each bus, counted here with the boarding tablets' own rule
// (boardingEvents.ts: a ride with no exit stops counting after 6 hours). Only
// the numbers go to the screen, never who. The screen shows a number only
// where a boarding tablet is reporting, as Admin → Fleet workspace does.
export const BOARDING_LOOKBACK_MS = 7 * 3600_000;
export function feedOnBoard(d: any, checkIns: any[], now = Date.now()) {
  const from = now - BOARDING_LOOKBACK_MS;
  const byBus: Record<string, Record<string, any[]>> = {};
  for (const r of checkIns) {
    if (!inScope(d, r.company_id) || !r.vehicle_id || !busOnly(d, r.vehicle_id) || !(ms(r.boarded_at || r.created_date) >= from)) continue;
    const key = r.person_key || r.card_tag || r.staff_name;
    if (!key) continue;
    ((byBus[r.vehicle_id] ||= {})[key] ||= []).push({ status: r.status, at: r.boarded_at || r.created_date });
  }
  return Object.fromEntries(Object.entries(byBus).map(([bus, people]) => [bus, onBoardCount(people, now)]));
}

export function feedShifts(d: any, shifts: any[]) {
  return shifts.filter((s) => !s.ended_at && inScope(d, s.company_id) && s.vehicle_id && busOnly(d, s.vehicle_id))
    .map((s) => ({ vehicle_id: s.vehicle_id, started_at: s.started_at || null, driver_name: d.show_driver_names !== false ? s.driver_name || '' : '' }));
}

const JOB_LABEL: Record<string, string> = { airport_pickup: 'Airport pickup', airport_dropoff: 'Airport drop-off', hotel_tour: 'Tour', staff_run: 'Staff run', transfer: 'Transfer' };

// Jobs for today, plus any still under way: what, when, which bus, where
// from and to, and how far along (pickup and drop-off confirmed).
export function feedJobs(d: any, trips: any[], now = Date.now()) {
  const from = localDayStart(now), to = from + 86_400_000;
  return trips.filter((t) => inScope(d, t.company_id) && busOnly(d, t.vehicle_id || null) && t.status !== 'cancelled'
    && (['on_the_way', 'arrived'].includes(t.status) || (ms(t.scheduled_time) >= from && ms(t.scheduled_time) < to)))
    .map((t) => ({
      id: t.id, kind: JOB_LABEL[t.job_type] || (t.route_name ? 'Route' : 'Trip'), route_name: t.job_type ? '' : text(t.route_name, 60), status: t.status || 'scheduled', scheduled_time: t.scheduled_time || null,
      started_at: t.started_at || null, arrived_at: t.arrived_at || null, completed_at: t.completed_at || null,
      vehicle_id: t.vehicle_id || '', vehicle_name: t.vehicle_name || '', driver_name: d.show_driver_names !== false ? t.driver_name || '' : '',
      pickup_name: t.pickup_name || '', dropoff_name: t.dropoff_name || '', guests: num(t.guests), flight_number: text(t.flight_number, 20), flight_time: t.flight_time || null,
      pickup_confirmed: !!t.pickup_signed_at, dropoff_confirmed: !!t.dropoff_signed_at,
      client_name: d.show_client_names !== false ? t.client_name || '' : '',
      guest_name: d.show_guest_names === true ? t.passenger_name || '' : '',
      // A fact, not a forecast: its time has passed and it hasn't started.
      past_time_not_started: t.status === 'scheduled' && ms(t.scheduled_time) < now,
    }))
    .sort((a, b) => String(a.scheduled_time || '').localeCompare(String(b.scheduled_time || '')));
}

export const NOTE_MAX = 300;
export const NOTES_MAX_PER_KIND = 100;
export const NOTE_KINDS = ['note', 'todo'];
// A note or to-do as the screen and the iPad see it.
export function feedNotes(rows: any[]) {
  return rows.filter((n) => NOTE_KINDS.includes(n.kind)).map((n) => ({
    id: n.id, kind: n.kind, text: text(n.text, NOTE_MAX), done: n.kind === 'todo' && !!n.done,
    created_by_name: text(n.created_by_name, 60), created_date: n.created_date || null,
  }));
}

// The banner across the top of every layout: late jobs, buses out of service
// and booking requests waiting. Counts and bus names only.
export function feedAlerts(d: any, { vehicles = [], jobs = [], bookings = [], schedules = [], inspections = [] }: any, now = Date.now()) {
  if (d.show_alerts === false) return null;
  const out = vehicles.filter((v: any) => v.in_service === false).map((v: any) => text(v.name, 30)).filter(Boolean);
  // Maintenance overdue and inspections failed in the last week, per bus.
  const m = feedMaintenance(d, { schedules, inspections }, now);
  const overdue = [...new Set(m.due.filter((s: any) => s.status === 'overdue').map((s: any) => text(s.vehicle_name, 30) || 'A bus'))];
  const failed = [...new Set(m.failed_inspections.map((i: any) => text(i.vehicle_name, 30) || 'A bus'))];
  return {
    late_jobs: jobs.filter((j: any) => j.past_time_not_started).length,
    buses_out: out.slice(0, 6), buses_out_count: out.length,
    bookings_waiting: bookings.length,
    newest_booking_ms: bookings.length ? Math.min(...bookings.map((b: any) => b.waiting_ms)) : null,
    maintenance_overdue: overdue.slice(0, 6), maintenance_overdue_count: overdue.length,
    inspections_failed: failed.slice(0, 6), inspections_failed_count: failed.length,
  };
}

// Who works today, shift by shift, from the staff schedule (Admin → Staff
// schedule). Counts always; names only when guest names are on.
export function feedStaff(d: any, perCompany: any[], vehicles: any[], now = Date.now()) {
  const today = scheduleToday(now), dow = String(weekdayOf(today));
  const busName = new Map(vehicles.map((v: any) => [v.id, text(v.name, 30)]));
  const shifts: any[] = [];
  let holiday = '';
  for (const c of perCompany) {
    if (!inScope(d, c.company_id)) continue;
    const dayType = dayTypeOf(today, c.changes || []);
    holiday = holiday || holidayOn(today, c.changes || [])?.name || '';
    for (const sh of c.shifts || []) {
      if (sh.active === false) continue;
      const t = shiftTimes(sh, dayType);
      if (!t) continue;
      const people = (c.assignments || []).filter((a: any) => {
        const special = a.dates?.[today];
        return (special === 'off' ? '' : special || a.days?.[dow] || '') === sh.id;
      });
      const buses = [...new Set([sh.runs?.to_work?.vehicle_id, sh.runs?.to_home?.vehicle_id].filter(Boolean).map((id: string) => busName.get(id)).filter(Boolean))];
      shifts.push({
        id: sh.id, name: text(sh.name, 60), company_name: text(c.company_name, 60), workplace_name: text(sh.workplace_name, 60),
        pickup: t.pickup == null ? '' : clockText(t.pickup), dropoff: t.dropoff == null ? '' : clockText(t.dropoff),
        sort: t.pickup ?? t.dropoff ?? 0, pickup_min: t.pickup ?? null, buses, count: people.length,
        people: d.show_guest_names === true ? people.map((a: any) => text(a.person_name, 60)).filter(Boolean).slice(0, 40) : [],
      });
    }
  }
  shifts.sort((a, b) => a.sort - b.sort);
  return { date: today, holiday: text(holiday, 60), shifts: shifts.slice(0, 30).map(({ sort, ...rest }) => rest) };
}

// Booking requests still waiting for an answer (Bookings layout). Contact
// details never leave the server; a name only shows when guest names are on.
export function feedBookings(d: any, rows: any[], now = Date.now()) {
  return rows.filter((r) => inScope(d, r.company_id) && (r.status || 'new') === 'new')
    .map((r) => ({
      id: r.id, kind: JOB_LABEL[r.service] || 'Ride', requested_time: r.requested_time || null,
      pickup_name: text(r.pickup, 80), dropoff_name: text(r.dropoff, 80), guests: num(r.guests), flight_number: text(r.flight_number, 20),
      company_name: text(r.company_name, 60), name: d.show_guest_names === true ? text(r.name, 60) : '',
      waiting_ms: Math.max(0, now - (ms(r.created_date) || now)),
    }))
    .sort((a, b) => String(a.requested_time || '9').localeCompare(String(b.requested_time || '9')))
    .slice(0, 40);
}

const EXCEPTION_LABEL: Record<string, string> = { no_show: 'Not at pickup', got_on: 'Got on (recorded by driver)', got_off: 'Got off (recorded by driver)' };
export function feedExceptions(d: any, rows: any[], now = Date.now()) {
  const from = localDayStart(now);
  return rows.filter((r) => !r.undone_at && inScope(d, r.company_id) && busOnly(d, r.vehicle_id) && ms(r.at) >= from)
    .map((r) => ({ kind: r.kind, label: EXCEPTION_LABEL[r.kind] || 'Exception', vehicle_id: r.vehicle_id, vehicle_name: r.vehicle_name || '', at: r.at,
      person: d.show_guest_names === true ? r.person_name || '' : '' }))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

const SEVERITY: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
export function feedMaintenance(d: any, { faults = [], schedules = [], inspections = [], vehicles = [] }: any, now = Date.now()) {
  const scoped = (r: any) => inScope(d, r.company_id) && busOnly(d, r.vehicle_id);
  return {
    faults: faults.filter((f) => scoped(f) && ['open', 'in_progress'].includes(f.status || 'open'))
      .map((f) => ({ id: f.id, vehicle_id: f.vehicle_id, vehicle_name: f.vehicle_name || '', title: text(f.title, 120) || 'Fault', severity: f.severity || 'medium', status: f.status || 'open', repair_required: !!f.repair_required, reported_at: f.created_date || null }))
      .sort((a, b) => (SEVERITY[a.severity] ?? 9) - (SEVERITY[b.severity] ?? 9) || String(a.reported_at).localeCompare(String(b.reported_at))),
    due: schedules.filter((s) => scoped(s) && ['due', 'overdue'].includes(s.status))
      .map((s) => ({ id: s.id, vehicle_id: s.vehicle_id, vehicle_name: s.vehicle_name || '', service_type: text(s.service_type, 80) || 'Service', status: s.status, last_service_date: s.last_service_date || null }))
      .sort((a, b) => (a.status === 'overdue' ? 0 : 1) - (b.status === 'overdue' ? 0 : 1)),
    failed_inspections: inspections.filter((i) => scoped(i) && i.status === 'failed' && ms(i.date || i.created_date) >= now - 7 * 86_400_000)
      .map((i) => ({ id: i.id, vehicle_id: i.vehicle_id, vehicle_name: i.vehicle_name || '', date: i.date || i.created_date, needs_service: !!i.needs_service })),
    unavailable: feedVehicles(d, vehicles).filter((v) => !v.in_service).map((v) => ({ id: v.id, name: v.name })),
  };
}

// Today's pickups board: what's coming up next, soonest first. Jobs (time,
// bus, driver, status, where from) and the staff schedule's shift pickups
// (time, shift, buses, how many people). From 30 minutes ago to 12 hours
// ahead; finished jobs drop off.
export function feedPickups(d: any, jobs: any[] = [], staff: any = null, now = Date.now()) {
  const rows: any[] = [];
  for (const j of jobs) {
    const at = ms(j.scheduled_time);
    if (!Number.isFinite(at) || ['completed', 'cancelled'].includes(j.status)) continue;
    if (!['on_the_way', 'arrived'].includes(j.status) && (at < now - 30 * 60_000 || at > now + 12 * 3600_000)) continue;
    rows.push({
      id: 'job:' + j.id, kind: 'job', at: j.scheduled_time, title: text(j.client_name || j.route_name || j.kind, 60) || 'Job',
      detail: text(j.pickup_name, 60), bus: text(j.vehicle_name, 30), driver: text(j.driver_name, 60), status: j.status || 'scheduled',
      guests: j.guests ?? null, late: !!j.past_time_not_started,
    });
  }
  const day = localDayStart(now);
  for (const sh of staff?.shifts || []) {
    if (!Number.isFinite(sh.pickup_min)) continue;
    const at = day + sh.pickup_min * 60_000;
    if (at < now - 30 * 60_000 || at > now + 12 * 3600_000) continue;
    rows.push({
      id: 'shift:' + sh.id, kind: 'shift', at: new Date(at).toISOString(), title: text(sh.name, 60) || 'Shift',
      detail: text(sh.workplace_name || sh.company_name, 60), bus: (sh.buses || []).map((b: string) => text(b, 30)).join(', '),
      driver: '', status: at <= now ? 'due' : 'scheduled', guests: Number.isFinite(sh.count) ? sh.count : null, late: false,
    });
  }
  return rows.sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(0, 40);
}
