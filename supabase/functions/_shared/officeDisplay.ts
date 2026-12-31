// Office displays (Admin → Office displays): read-only operations screens for
// office monitors and TVs. What a display may receive is decided here, on the
// server, from its saved settings: only its companies and buses, and never
// passenger phone numbers, addresses, signatures, card or access credentials.
// Guest names only when an administrator turned them on; driver and client
// names can be turned off. Nothing a display may not show is sent to it.

import { onBoardCount } from './boardingEvents.ts';
import { clockText, dayTypeOf, holidayOn, scheduleToday, shiftTimes, validTime, weekdayOf } from './staffSchedule.ts';

export const LAYOUTS = ['fleet', 'cameras', 'dispatch', 'maintenance', 'calendar', 'bookings', 'notes', 'todo', 'staff', 'drivers', 'clock', 'report', 'pickups', 'flights',
  'briefing', 'checkins', 'week', 'scoreboard', 'notices', 'expiry', 'fuel', 'timeoff', 'stock'];

// The iPad remote's Next and Back step through the screens in this order
// (cameras only when cameras are chosen for the screen).
export const REMOTE_ORDER = ['briefing', 'fleet', 'calendar', 'pickups', 'flights', 'checkins', 'bookings', 'staff', 'drivers', 'clock', 'week', 'report', 'scoreboard', 'dispatch', 'maintenance', 'expiry', 'fuel', 'stock', 'timeoff', 'notices', 'notes', 'todo', 'cameras'];
// One-off commands the screen carries out once: reload the page, or (in the
// McSween TV app) come back to the front.
export const REMOTE_COMMANDS = ['refresh', 'front', 'home', 'open_app', 'web'];
// The airport boards the McSween TV app can show full screen (the same list as
// the links in Admin → Office displays; the app holds the addresses itself).
export const TV_BOARDS = ['fr24', 'flightaware', 'flightstats-arr', 'flightstats-dep'];
// Playback and volume buttons the iPad remote can press on the TV.
export const TV_KEYS = ['play_pause', 'previous', 'next', 'rewind', 'forward', 'volume_up', 'volume_down', 'mute'];
// Alerts floated over other apps on the TV (YouTube) until this time.
export const OVERLAY_HOURS = [1, 2, 4, 8];
export const overlayActive = (d: any, now = Date.now()) => Date.parse(d?.overlay_until || '') > now;
// The few short lines the TV app floats over another app: the same alerts as the banner.
export function overlayLines(alerts: any) {
  if (!alerts) return [];
  const n = (c: number, one: string, many: string) => `${c} ${c === 1 ? one : many}`;
  const lines: { text: string; tone: string }[] = [];
  const late = Array.isArray(alerts.late) ? alerts.late : [];
  if (late.length) lines.push({ tone: 'danger', text: late.length === 1 ? `${late[0].bus || 'A bus'} is ${late[0].minutes_late} min late` : `${late.length} buses late for pickup` });
  else if (alerts.late_jobs > 0) lines.push({ tone: 'warning', text: `${n(alerts.late_jobs, 'job is', 'jobs are')} past time and not started` });
  if (alerts.buses_out_count > 0) lines.push({ tone: 'warning', text: `${n(alerts.buses_out_count, 'bus', 'buses')} out of service` });
  if (alerts.bookings_waiting > 0) lines.push({ tone: 'info', text: `${n(alerts.bookings_waiting, 'booking request', 'booking requests')} waiting` });
  if (alerts.maintenance_overdue_count > 0) lines.push({ tone: 'warning', text: `Service overdue: ${(alerts.maintenance_overdue || []).slice(0, 3).join(', ') || n(alerts.maintenance_overdue_count, 'bus', 'buses')}` });
  if (alerts.inspections_failed_count > 0) lines.push({ tone: 'danger', text: `Failed inspection: ${(alerts.inspections_failed || []).slice(0, 3).join(', ') || n(alerts.inspections_failed_count, 'bus', 'buses')}` });
  return lines.slice(0, 4).map((l) => ({ tone: l.tone, text: l.text.slice(0, 80) }));
}
export const KEY_TTL_MS = 15_000;
export const KEYS_FAST_MS = 120_000;
export const REMOTE_SLOW_MS = 4_000;
export const REMOTE_FAST_MS = 1_000;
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
  if (c.name === 'open_app' && !APP_ID.test(c.app || '')) return null;
  if (c.name === 'web' && !TV_BOARDS.includes(c.board)) return null;
  return { id: c.id, name: c.name, at: c.at, ...(c.name === 'open_app' ? { app: c.app } : {}), ...(c.name === 'web' ? { board: c.board } : {}) };
}

// A button pressed on the iPad: kept (with the earlier ones, newest 12) so
// quick presses are not lost, and the TV app checks every second for a while.
export function queueKey(d: any, key: string, now = Date.now()) {
  const keep = (Array.isArray(d?.remote_keys) ? d.remote_keys : []).filter((x: any) => Number.isFinite(x?.n) && TV_KEYS.includes(x?.k) && now - (x.t || 0) < KEY_TTL_MS);
  const n = Math.max(now, ...keep.map((x: any) => x.n + 1));
  return { remote_keys: [...keep, { n, k: key, t: now }].slice(-12), remote_fast_until: new Date(now + KEYS_FAST_MS).toISOString() };
}

// What the TV app has not done yet: presses newer than the last it carried out.
export function remoteKeys(d: any, after: unknown, now = Date.now()) {
  const done = Number.isFinite(Number(after)) ? Number(after) : 0;
  return (Array.isArray(d?.remote_keys) ? d.remote_keys : [])
    .filter((x: any) => Number.isFinite(x?.n) && x.n > done && TV_KEYS.includes(x?.k) && now - (x.t || 0) < KEY_TTL_MS)
    .sort((a: any, b: any) => a.n - b.n).map((x: any) => ({ n: x.n, k: x.k }));
}

export const remoteWaitMs = (d: any, now = Date.now()) => (Date.parse(d?.remote_fast_until || '') > now ? REMOTE_FAST_MS : REMOTE_SLOW_MS);

// The apps installed on a TV running the McSween TV app, as it reports them
// (package and name only), so the iPad can open them on the TV.
export const APP_ID = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;
export const MAX_TV_APPS = 80;
export function cleanTvApps(input: any) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  const out: any[] = [];
  for (const a of input) {
    const pkg = typeof a?.package === 'string' ? a.package.slice(0, 120) : '';
    if (!APP_ID.test(pkg) || seen.has(pkg)) continue;
    seen.add(pkg);
    out.push({ package: pkg, label: String(a?.label ?? '').replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 40) || pkg });
    if (out.length >= MAX_TV_APPS) break;
  }
  return out.sort((x, y) => x.label.localeCompare(y.label));
}

// A YouTube video or playlist on the office screen: the link pasted or said
// on the iPad becomes a video id (or playlist id), nothing else is kept.
const YT_ID = /^[A-Za-z0-9_-]{11}$/, YT_LIST = /^[A-Za-z0-9_-]{10,64}$/;
export function youtubeFrom(raw: unknown) {
  const s = String(raw ?? '').trim();
  if (YT_ID.test(s)) return { id: s, list: null };
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  if (!['youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host)) return null;
  let id = host === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v') || '';
  if (!id) { const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})/); if (m) id = m[1]; }
  const list = u.searchParams.get('list') || '';
  if (!YT_ID.test(id) && !YT_LIST.test(list)) return null;
  return { id: YT_ID.test(id) ? id : null, list: YT_LIST.test(list) ? list : null };
}
export const VIDEO_HOURS = [1, 2, 4, 8];
export const VIDEO_MODES = ['full', 'sound', 'corner', 'backdrop'];
export function cleanVideo(input: any, now = Date.now()) {
  const v = youtubeFrom(input?.url);
  if (!v) fail(400, 'Paste a YouTube link (a video or a playlist).');
  const hours = VIDEO_HOURS.includes(Number(input?.hours)) ? Number(input.hours) : 2;
  return { id: crypto.randomUUID(), video_id: v.id, list: v.list, sound: input?.sound !== false, mode: VIDEO_MODES.includes(input?.mode) ? input.mode : 'full', until: new Date(now + hours * 3600_000).toISOString() };
}
export function activeVideo(d: any, now = Date.now()) {
  const v = d?.video;
  if (!v || !(Date.parse(v.until) > now) || (!YT_ID.test(v.video_id || '') && !YT_LIST.test(v.list || ''))) return null;
  return { id: String(v.id || ''), video_id: YT_ID.test(v.video_id || '') ? v.video_id : null, list: YT_LIST.test(v.list || '') ? v.list : null, sound: v.sound !== false, mode: VIDEO_MODES.includes(v.mode) ? v.mode : 'full', until: v.until };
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
// kind 'welcome': a visitor welcome ("Welcome, Coyaba Resort team") instead.
export function cleanMessage(input: any, now = Date.now()) {
  const t = String(input?.text ?? '').replace(/[\u0000-\u001F\u007F<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MESSAGE_MAX);
  const welcome = input?.kind === 'welcome';
  if (!t) fail(400, welcome ? 'Type who to welcome first.' : 'Type or say the message first.');
  const minutes = MESSAGE_MINUTES.includes(Number(input?.minutes)) ? Number(input.minutes) : welcome ? 60 : 15;
  return { id: crypto.randomUUID(), kind: welcome ? 'welcome' : 'message', text: t, until: new Date(now + minutes * 60_000).toISOString() };
}
export function activeMessage(d: any, now = Date.now()) {
  const m = d?.message;
  if (!m || typeof m.text !== 'string' || !m.text || !(Date.parse(m.until) > now)) return null;
  return { id: String(m.id || ''), kind: m.kind === 'welcome' ? 'welcome' : 'message', text: text(m.text, MESSAGE_MAX), until: m.until };
}

// Morning briefing: the first minutes after opening (office hours' start
// time, on the days the office is open) show the day at a glance.
export const BRIEFING_MINUTES = [0, 15, 30, 60];
export function briefingNow(d: any, now = Date.now()) {
  const minutes = BRIEFING_MINUTES.includes(d?.briefing_minutes) ? d.briefing_minutes : 0;
  if (!minutes || d?.blanked) return null;
  const h = cleanOfficeHours({ ...(d.office_hours || {}), on: true });
  const local = now + LOCAL_OFFSET_MS;
  if (d.office_hours?.on && !h.days.includes(new Date(local).getUTCDay())) return null;
  const mins = Math.floor((local % 86_400_000) / 60_000), start = minutesOf(h.start);
  if (mins < start || mins >= start + minutes) return null;
  return { until: new Date(localDayStart(now) + (start + minutes) * 60_000).toISOString() };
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
    briefing_minutes: BRIEFING_MINUTES.includes(Number(input?.briefing_minutes)) ? Number(input.briefing_minutes) : 0,
    speak: input?.speak === true,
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
    briefing_minutes: BRIEFING_MINUTES.includes(d.briefing_minutes) ? d.briefing_minutes : 0, speak: d.speak === true,
    message: activeMessage(d, now), video: activeVideo(d, now), overlay_until: overlayActive(d, now) ? d.overlay_until : null, tv_apps: cleanTvApps(d.tv_apps),
    wall_remote: d.remote_credential_hash && Date.parse(d.remote_credential_expires_at) > now
      ? { paired_at: d.remote_paired_at || null, last_seen_at: d.remote_last_seen_at || null } : null,
  };
}

// What the display itself is told about its own settings.
export function displaySettings(d: any, now = Date.now()) {
  const p = publicDisplay(d, now);
  // The morning briefing takes over for its minutes after opening.
  const brief = briefingNow(d, now);
  return {
    id: p.id, name: p.name, kind: p.kind, layout: brief ? 'briefing' : p.layout, rotate: brief ? false : p.rotate, rotate_layouts: p.rotate_layouts, rotate_seconds: p.rotate_seconds,
    theme: p.theme, text_size: p.text_size, density: p.density, blanked: p.blanked,
    show_driver_names: p.show_driver_names, show_client_names: p.show_client_names, show_guest_names: p.show_guest_names, show_alerts: p.show_alerts, show_weather: p.show_weather, auto_schedule: p.auto_schedule, auto_on: brief ? false : p.auto_on,
    remote_command: remoteCommand(d),
    message: p.message, video: p.video, overlay_until: p.overlay_until, speak: p.speak, briefing: brief,
  };
}

export function layoutsInUse(d: any, now = Date.now()) {
  const set = new Set([d.layout || 'fleet']);
  if (briefingNow(d, now)) set.add('briefing');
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
export const NOTE_KINDS = ['note', 'todo', 'event'];
// A note or to-do as the screen and the iPad see it.
export function feedNotes(rows: any[]) {
  return rows.filter((n) => NOTE_KINDS.includes(n.kind)).map((n) => ({
    id: n.id, kind: n.kind, text: text(n.text, NOTE_MAX), done: n.kind === 'todo' && !!n.done,
    created_by_name: text(n.created_by_name, 60), created_date: n.created_date || null,
    ...(n.kind === 'event' ? { date: /^\d{4}-\d{2}-\d{2}$/.test(n.date || '') ? n.date : null, repeat_yearly: !!n.repeat_yearly } : {}),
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
    // Buses 10+ minutes late for a pickup: the TV flashes (and can say) them.
    late: lateJobs(d, jobs, now),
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

// ---------------------------------------------------------------- office tools
const DAY_MS = 86_400_000;
const lower = (v: unknown) => String(v ?? '').trim().toLowerCase();
const localDate = (t: number) => new Date(t + LOCAL_OFFSET_MS).toISOString().slice(0, 10);
const nameOk = (d: any) => d.show_driver_names !== false;
const DONE = ['completed', 'cancelled'];

// Late buses: jobs 10 minutes or more past their time and not started. Bus,
// time and what the job is; the driver's name only if names are shown.
export const LATE_AFTER_MS = 10 * 60_000;
export function lateJobs(d: any, jobs: any[] = [], now = Date.now()) {
  return jobs.filter((j) => j.status === 'scheduled' && ms(j.scheduled_time) <= now - LATE_AFTER_MS)
    .map((j) => ({
      id: j.id, at: j.scheduled_time, minutes_late: Math.floor((now - ms(j.scheduled_time)) / 60_000),
      title: text(j.client_name || j.route_name || j.kind, 60) || 'Job', from: text(j.pickup_name, 60),
      bus: text(j.vehicle_name, 30), driver: nameOk(d) ? text(j.driver_name, 60) : '',
    }))
    .sort((a, b) => b.minutes_late - a.minutes_late).slice(0, 8);
}

// Driver check-ins: who started a shift today (on the bus tablet or their
// phone), who has jobs but hasn't started, who has finished. A driver with a
// job within 30 minutes and no shift started counts as late.
export const CHECKIN_EARLY_MS = 30 * 60_000;
export function feedCheckins(d: any, { drivers = [], shifts = [], trips = [], vehicles = [] }: any, now = Date.now()) {
  const day = localDayStart(now);
  const inDay = (iso: unknown) => ms(iso) >= day && ms(iso) < day + DAY_MS;
  const mine = drivers.filter((x: any) => inScope(d, x.company_id));
  const shiftsToday = shifts.filter((s: any) => inScope(d, s.company_id) && (inDay(s.started_at) || !s.ended_at));
  const jobsToday = trips.filter((t: any) => inScope(d, t.company_id) && busOnly(d, t.vehicle_id || null) && !DONE.includes(t.status) && inDay(t.scheduled_time));
  const rows: any[] = [];
  for (const dr of mine) {
    const email = lower(dr.email);
    const own = shiftsToday.filter((s: any) => (dr.id && s.driver_id === dr.id) || (email && lower(s.driver_email) === email))
      .sort((a: any, b: any) => String(b.started_at).localeCompare(String(a.started_at)));
    const open = own.find((s: any) => !s.ended_at);
    const jobs = jobsToday.filter((t: any) => email && lower(t.driver_email) === email).sort((a: any, b: any) => String(a.scheduled_time).localeCompare(String(b.scheduled_time)));
    const next = jobs.find((t: any) => ms(t.scheduled_time) >= now - LATE_AFTER_MS) || jobs[0];
    let status = 'off';
    if (open) status = 'in';
    else if (own.length) status = 'finished';
    else if (next) status = ms(next.scheduled_time) - now <= CHECKIN_EARLY_MS ? 'late' : 'expected';
    if (status === 'off') continue;
    rows.push({
      id: dr.id, name: nameOk(d) ? text(dr.full_name, 60) || 'Driver' : 'Driver', status,
      since: open?.started_at || own[0]?.ended_at || null, bus: text(open?.vehicle_name || next?.vehicle_name, 30),
      next_job_at: next?.scheduled_time || null, jobs: jobs.length,
    });
  }
  const order: Record<string, number> = { late: 0, expected: 1, in: 2, finished: 3 };
  rows.sort((a, b) => order[a.status] - order[b.status] || String(a.next_job_at || a.since).localeCompare(String(b.next_job_at || b.since)));
  const busy = new Set(shiftsToday.filter((s: any) => !s.ended_at).map((s: any) => s.vehicle_id));
  const free = vehicles.filter((v: any) => inScope(d, v.company_id) && busOnly(d, v.id) && v.in_service !== false && !busy.has(v.id)).map((v: any) => text(v.name, 30));
  return {
    drivers: rows.slice(0, 40),
    counts: { in: rows.filter((r) => r.status === 'in').length, late: rows.filter((r) => r.status === 'late').length, expected: rows.filter((r) => r.status === 'expected').length, finished: rows.filter((r) => r.status === 'finished').length },
    buses_without_driver: free.slice(0, 12), buses_without_driver_count: free.length,
  };
}

// Dates: birthdays, anniversaries and notices added on the iPad (office
// notes with a date; yearly ones come round again), and public holidays.
export function upcomingDates({ events = [], holidays = [] }: any, now = Date.now(), days = 30) {
  const today = localDate(now), last = localDate(now + days * DAY_MS);
  const year = Number(today.slice(0, 4));
  const out: any[] = [];
  for (const e of events) {
    if (e.kind !== 'event' || !/^\d{4}-\d{2}-\d{2}$/.test(e.date || '')) continue;
    let date = e.date;
    if (e.repeat_yearly) {
      date = `${year}-${e.date.slice(5)}`;
      if (date < today) date = `${year + 1}-${e.date.slice(5)}`;
    }
    if (date >= today && date <= last) out.push({ id: e.id, date, text: text(e.text, NOTE_MAX), kind: 'event', yearly: !!e.repeat_yearly });
  }
  for (const h of holidays) {
    const date = String(h.date || '').slice(0, 10);
    if (date >= today && date <= last) out.push({ id: 'holiday:' + h.id, date, text: text(h.name, 80) || 'Holiday', kind: 'holiday', yearly: false });
  }
  const seen = new Set();
  return out.filter((x) => { const k = x.date + x.text; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.date.localeCompare(b.date) || a.text.localeCompare(b.text)).slice(0, 30);
}

// Driver documents (licence, permits) expired or expiring within 30 days, and
// bus services and inspections due. Driver names only if names are shown.
export const EXPIRY_DAYS = 30;
const DOC_LABEL: Record<string, string> = { licence: 'Driving licence', license: 'Driving licence', permit: 'Permit', badge: 'Badge', medical: 'Medical', insurance: 'Insurance', police: 'Police record' };
// Approved day-off and swap requests (from the driver phone app) that are on
// today or start within the next 7 days. Names follow the "Driver names"
// switch; the reason a driver gave and the administrator's note never leave
// the server.
export const TIMEOFF_DAYS = 7;
export function feedTimeOff(d: any, rows: any[], now = Date.now()) {
  const today = localDate(now), horizon = localDate(now + TIMEOFF_DAYS * DAY_MS);
  const date = (v: any) => (/^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10) : '');
  const list = rows.filter((r: any) => r?.status === 'approved' && inScope(d, r.company_id) && ['day_off', 'swap'].includes(r.kind))
    .map((r: any) => {
      const from = date(r.start_date), until = date(r.end_date) || from;
      return {
        id: r.id, kind: r.kind, from, until,
        who: nameOk(d) ? text(r.driver_name, 60) || 'A driver' : 'A driver',
        with: r.kind === 'swap' && nameOk(d) ? text(r.swap_with_name, 60) : '',
      };
    })
    .filter((r: any) => r.from && r.until >= today && r.from <= horizon)
    .sort((a: any, b: any) => a.from.localeCompare(b.from) || a.who.localeCompare(b.who));
  const now_ = list.filter((r: any) => r.from <= today).slice(0, 40);
  const later = list.filter((r: any) => r.from > today).slice(0, 40);
  return { today: now_, upcoming: later, days: TIMEOFF_DAYS };
}

export function feedExpiry(d: any, { docs = [], schedules = [], inspections = [] }: any, now = Date.now()) {
  const today = localDate(now), soon = localDate(now + EXPIRY_DAYS * DAY_MS);
  const documents = docs.filter((x: any) => inScope(d, x.company_id) && /^\d{4}-\d{2}-\d{2}/.test(x.expiry_date || '') && String(x.expiry_date).slice(0, 10) <= soon)
    .map((x: any) => {
      const date = String(x.expiry_date).slice(0, 10);
      return {
        id: x.id, who: nameOk(d) ? text(x.driver_name, 60) || 'A driver' : 'A driver', what: DOC_LABEL[lower(x.kind)] || text(x.kind, 40) || 'Document',
        date, expired: date < today, days: Math.round((Date.parse(date + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / DAY_MS),
      };
    })
    .sort((a: any, b: any) => a.date.localeCompare(b.date)).slice(0, 30);
  const m = feedMaintenance(d, { schedules, inspections }, now);
  return {
    documents, documents_expired: documents.filter((x: any) => x.expired).length,
    services: m.due.slice(0, 20), services_overdue: m.due.filter((x: any) => x.status === 'overdue').length,
  };
}

// The week ahead: each of the next 7 days with its jobs, dates and holidays.
export function feedWeek(d: any, { trips = [], dates = [], docs = [], schedules = [] }: any, now = Date.now()) {
  const day0 = localDayStart(now);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const from = day0 + i * DAY_MS, to = from + DAY_MS, date = localDate(from);
    const jobs = trips.filter((t: any) => inScope(d, t.company_id) && busOnly(d, t.vehicle_id || null) && t.status !== 'cancelled' && ms(t.scheduled_time) >= from && ms(t.scheduled_time) < to)
      .sort((a: any, b: any) => String(a.scheduled_time).localeCompare(String(b.scheduled_time)));
    days.push({
      date, jobs: jobs.length, guests: jobs.reduce((n: number, t: any) => n + (num(t.guests) || 0), 0),
      first: jobs.slice(0, 4).map((t: any) => ({ id: t.id, at: t.scheduled_time, title: text(t.client_name || t.route_name || JOB_LABEL[t.job_type] || 'Job', 50), bus: text(t.vehicle_name, 30) })),
      buses: new Set(jobs.map((t: any) => t.vehicle_id).filter(Boolean)).size,
      dates: dates.filter((x: any) => x.date === date).map((x: any) => ({ text: x.text, kind: x.kind })),
    });
  }
  const e = feedExpiry(d, { docs, schedules }, now);
  const weekEnd = localDate(day0 + 7 * DAY_MS);
  return { days, documents: e.documents.filter((x: any) => x.date < weekEnd).slice(0, 8), services: e.services.slice(0, 8) };
}

// This month so far: jobs done, guests carried, how many pickups were on time
// (arrived at the pickup by 5 minutes after the time), busiest buses and,
// when names are shown, the drivers with the most jobs done.
export const ON_TIME_GRACE_MS = 5 * 60_000;
export function feedScoreboard(d: any, trips: any[] = [], now = Date.now()) {
  const local = new Date(now + LOCAL_OFFSET_MS);
  const monthStart = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - LOCAL_OFFSET_MS;
  const mine = trips.filter((t: any) => inScope(d, t.company_id) && busOnly(d, t.vehicle_id || null) && ms(t.scheduled_time) >= monthStart && ms(t.scheduled_time) < now + DAY_MS);
  const done = mine.filter((t: any) => t.status === 'completed');
  const timed = done.filter((t: any) => Number.isFinite(ms(t.pickup_arrived_at || t.arrived_at || t.started_at)) && Number.isFinite(ms(t.scheduled_time)));
  const onTime = timed.filter((t: any) => ms(t.pickup_arrived_at || t.arrived_at || t.started_at) <= ms(t.scheduled_time) + ON_TIME_GRACE_MS).length;
  const tally = (key: (t: any) => string) => {
    const m = new Map<string, number>();
    for (const t of done) { const k = key(t); if (k) m.set(k, (m.get(k) || 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([name, jobs]) => ({ name, jobs }));
  };
  return {
    month: new Date(monthStart + DAY_MS).toISOString().slice(0, 7),
    jobs_done: done.length, jobs_cancelled: mine.filter((t: any) => t.status === 'cancelled').length,
    guests: done.reduce((n: number, t: any) => n + (num(t.guests) || 0), 0),
    on_time_pct: timed.length ? Math.round((onTime / timed.length) * 100) : null, on_time_of: timed.length,
    top_drivers: nameOk(d) ? tally((t) => text(t.driver_name, 60)) : [],
    top_buses: tally((t) => text(t.vehicle_name, 30)),
  };
}

// Workshop stock running low: parts that have a minimum set and are at or
// under it, the empty ones first. Quantities, bin and supplier only; prices
// are never sent. Parts with no company belong to the whole operator.
export const STOCK_ROWS = 40;
export function feedStock(d: any, parts: any[] = []) {
  const tracked = parts.filter((p: any) => (!p.company_id || inScope(d, p.company_id)) && num(p.min_stock) !== null);
  const rows = tracked.map((p: any) => {
    const qty = num(p.quantity_in_stock) ?? 0, min = num(p.min_stock) as number;
    return { id: p.id, name: text(p.part_name, 80) || 'Part', qty, min, bin: text(p.bin_location, 40), supplier: text(p.supplier, 60), out: qty <= 0, low: qty <= min };
  }).filter((r: any) => r.low);
  rows.sort((a: any, b: any) => (Number(b.out) - Number(a.out)) || ((a.qty / Math.max(a.min, 1)) - (b.qty / Math.max(b.min, 1))) || a.name.localeCompare(b.name));
  return { items: rows.slice(0, STOCK_ROWS), low: rows.length, out: rows.filter((r: any) => r.out).length, tracked: tracked.length };
}

// Marking a part used from the wall iPad: how many, which bus (optional) and
// what for. It can't take more than is on the shelf. Returns the record to
// save and the stock left.
export function cleanPartUse(input: any, part: any, buses: any[], now = Date.now()) {
  const qty = Number(input?.qty);
  if (!(Number.isInteger(qty) && qty >= 1 && qty <= 999)) fail(400, 'Enter how many were used (a whole number).');
  const have = num(part?.quantity_in_stock) ?? 0;
  if (qty > have) fail(409, have > 0 ? `Only ${have} in stock. Fix the count in the workshop first.` : 'None in stock. Fix the count in the workshop first.');
  const busId = typeof input?.vehicle_id === 'string' ? input.vehicle_id : '';
  const bus = busId ? buses.find((x: any) => x.id === busId) : null;
  if (busId && !bus) fail(400, 'Choose one of your buses, or leave the bus empty.');
  return {
    left: have - qty,
    entry: {
      part_id: part.id, part_name: text(part.part_name, 80) || 'Part', qty, company_id: part.company_id || bus?.company_id || '',
      vehicle_id: bus?.id || '', vehicle_name: bus ? text(bus.name, 60) : '', note: text(input?.note, 120), used_at: new Date(now).toISOString(),
    },
  };
}

// Fuel: litres, cost and distance per bus over the last 30 days, from the
// fuel logged on the wall iPad (with the odometer at each fill). A bus using
// 20% more than the fleet's average per 100 km is flagged.
export const FUEL_DAYS = 30;
export function feedFuel(d: any, { entries = [], vehicles = [] }: any, now = Date.now()) {
  const since = now - FUEL_DAYS * DAY_MS;
  const rows = entries.filter((e: any) => inScope(d, e.company_id) && busOnly(d, e.vehicle_id) && ms(e.filled_at) >= since && ms(e.filled_at) <= now + 60_000);
  const buses = vehicles.filter((v: any) => inScope(d, v.company_id) && busOnly(d, v.id)).map((v: any) => {
    const own = rows.filter((e: any) => e.vehicle_id === v.id).sort((a: any, b: any) => String(a.filled_at).localeCompare(String(b.filled_at)));
    const litres = own.reduce((n: number, e: any) => n + (num(e.litres) || 0), 0);
    const cost = own.reduce((n: number, e: any) => n + (num(e.cost) || 0), 0);
    const odos = own.map((e: any) => num(e.odometer)).filter((x: any) => x !== null) as number[];
    const km = odos.length >= 2 ? Math.max(...odos) - Math.min(...odos) : null;
    // Fuel used over that distance: every fill after the first.
    const used = own.slice(1).reduce((n: number, e: any) => n + (num(e.litres) || 0), 0);
    return {
      id: v.id, name: text(v.name, 30) || 'Bus', fills: own.length, litres: Math.round(litres * 10) / 10, cost: Math.round(cost * 100) / 100,
      km: km !== null && km > 0 ? Math.round(km) : null, per_100km: km && km >= 50 && used > 0 ? Math.round((used / km) * 1000) / 10 : null,
      odometer: num(v.current_odometer), last_fill_at: own.at(-1)?.filled_at || null,
    };
  });
  const rated = buses.filter((b: any) => b.per_100km !== null);
  const avg = rated.length ? Math.round((rated.reduce((n: number, b: any) => n + b.per_100km, 0) / rated.length) * 10) / 10 : null;
  for (const b of buses as any[]) b.high = avg !== null && rated.length >= 2 && b.per_100km !== null && b.per_100km > avg * 1.2;
  return {
    buses: buses.sort((a: any, b: any) => (b.litres - a.litres) || a.name.localeCompare(b.name, undefined, { numeric: true })),
    total_litres: Math.round(buses.reduce((n: number, b: any) => n + b.litres, 0) * 10) / 10,
    total_cost: Math.round(buses.reduce((n: number, b: any) => n + b.cost, 0) * 100) / 100,
    average_per_100km: avg, days: FUEL_DAYS,
  };
}
export function cleanFuel(input: any, vehicles: any[], now = Date.now()) {
  const v = vehicles.find((x: any) => x.id === input?.vehicle_id);
  if (!v) fail(400, 'Choose the bus.');
  const litres = Number(input?.litres), cost = input?.cost === '' || input?.cost == null ? null : Number(input.cost), odometer = input?.odometer === '' || input?.odometer == null ? null : Number(input.odometer);
  if (!(litres > 0 && litres <= 1000)) fail(400, 'Enter the litres, up to 1000.');
  if (cost !== null && !(cost >= 0 && cost <= 100_000)) fail(400, 'Check the cost.');
  if (odometer !== null && !(odometer >= 0 && odometer <= 5_000_000)) fail(400, 'Check the odometer reading.');
  return {
    vehicle_id: v.id, vehicle_name: text(v.name, 60), company_id: v.company_id, litres: Math.round(litres * 100) / 100,
    cost: cost === null ? null : Math.round(cost * 100) / 100, currency: 'XCD', odometer: odometer === null ? null : Math.round(odometer), filled_at: new Date(now).toISOString(),
  };
}

// The morning briefing: the day at a glance.
export function feedBriefing({ jobs = [], checkins = null, alerts = null, dates = [], expiry = null, todos = 0 }: any, now = Date.now()) {
  const left = jobs.filter((j: any) => !DONE.includes(j.status));
  const first = left.filter((j: any) => ms(j.scheduled_time) >= now - LATE_AFTER_MS).sort((a: any, b: any) => String(a.scheduled_time).localeCompare(String(b.scheduled_time)))[0];
  return {
    jobs_today: jobs.filter((j: any) => j.status !== 'cancelled').length, jobs_left: left.length,
    guests_today: jobs.reduce((n: number, j: any) => n + (num(j.guests) || 0), 0),
    first_pickup: first ? { at: first.scheduled_time, title: text(first.client_name || first.route_name || first.kind, 60), bus: text(first.vehicle_name, 30) } : null,
    buses_working: new Set(left.map((j: any) => j.vehicle_id).filter(Boolean)).size,
    drivers: checkins?.counts || null,
    today: dates.filter((x: any) => x.date === localDate(now)).map((x: any) => ({ text: x.text, kind: x.kind })),
    documents_soon: expiry ? expiry.documents.filter((x: any) => x.days <= 7).length : 0,
    services_overdue: expiry ? expiry.services_overdue : 0,
    open_todos: todos,
    alerts,
  };
}

// The morning briefing email (functions morningBriefing): the same figures as
// the TV's Briefing screen, as plain text the email page lays out (bullets,
// "Label: value" details, capital section titles; emailProviders.ts).
const grenadaClock = (iso: unknown) => {
  const t = ms(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleTimeString('en-US', { timeZone: 'America/Grenada', hour: 'numeric', minute: '2-digit' }).toLowerCase() : '';
};
export const BRIEFING_EMAIL_JOBS = 12;
export function briefingEmail(b: any, jobs: any[] = [], now = Date.now()) {
  const day = new Date(now).toLocaleDateString('en-GB', { timeZone: 'America/Grenada', weekday: 'long', day: 'numeric', month: 'long' });
  const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const lines: string[] = ['Good morning,', '', "Here's today at a glance.", ''];
  lines.push(`Jobs today: ${b.jobs_today}${b.guests_today ? ` (${s(b.guests_today, 'guest')})` : ''}`);
  if (b.first_pickup) lines.push(`First pickup: ${[grenadaClock(b.first_pickup.at), b.first_pickup.title, b.first_pickup.bus].filter(Boolean).join(' · ')}`);
  lines.push(`Buses working: ${b.buses_working}`);
  const dr = b.drivers;
  if (dr) {
    const due = (dr.expected || 0) + (dr.late || 0) + (dr.in || 0);
    lines.push(`Drivers due: ${due}${dr.in ? ` (${dr.in} in already)` : ''}`);
  }
  const a = b.alerts || {};
  const attention = [
    a.late?.length ? `${s(a.late.length, 'bus', 'buses')} late for a pickup` : '',
    a.late_jobs ? `${s(a.late_jobs, 'job')} past its time and not started` : '',
    a.buses_out_count ? `${(a.buses_out || []).join(', ')}${a.buses_out_count > (a.buses_out || []).length ? ' and more' : ''} out of service` : '',
    b.services_overdue ? `${s(b.services_overdue, 'service')} overdue` : '',
    a.inspections_failed_count ? `Failed inspection: ${(a.inspections_failed || []).join(', ')}` : '',
    b.documents_soon ? `${s(b.documents_soon, 'driver document')} expiring this week` : '',
    a.bookings_waiting ? `${s(a.bookings_waiting, 'booking request')} waiting for an answer` : '',
    b.open_todos ? `${s(b.open_todos, 'open to-do')} on the office list` : '',
    ...(b.full_runs || []).slice(0, 6).map((r: string) => `Full bus: ${text(r, 120)}`),
  ].filter(Boolean);
  lines.push('', 'NEEDS ATTENTION');
  if (attention.length) lines.push(...attention.map((t) => `• ${t}`));
  else lines.push('Nothing waiting. A quiet start.');
  if ((b.today || []).length) lines.push('', 'TODAY', ...b.today.map((x: any) => `• ${text(x.text, 80)}`));
  const upcoming = jobs.filter((j: any) => !DONE.includes(j.status)).slice(0, BRIEFING_EMAIL_JOBS);
  if (upcoming.length) {
    lines.push('', 'TODAY\'S JOBS');
    for (const j of upcoming) {
      const what = text(j.client_name || j.route_name || j.kind, 60);
      const where = [j.pickup_name, j.dropoff_name].map((x: any) => text(x, 50)).filter(Boolean).join(' to ');
      const who = [j.vehicle_name || 'No bus yet', j.driver_name].map((x: any) => text(x, 40)).filter(Boolean).join(', ');
      lines.push(`• ${[grenadaClock(j.scheduled_time), what].filter(Boolean).join(' ')}${where ? `: ${where}` : ''} (${who}${j.guests ? `, ${s(j.guests, 'guest')}` : ''})`);
    }
    const more = jobs.filter((j: any) => !DONE.includes(j.status)).length - upcoming.length;
    if (more > 0) lines.push(`   – and ${s(more, 'more job')}`);
  }
  lines.push('', 'See everything in Admin → Jobs, or on the office TV.');
  return { subject: `Morning briefing · ${day}`, text: lines.join('\n') };
}
