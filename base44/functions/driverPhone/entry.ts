import { shiftPaperWarnings } from '../../shared/documentReminders.ts';
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { companyOperator, inOperatorOffice } from '../../shared/operators.ts';
import { secrets } from 'base44:runtime';
import { busRoadStops } from '../../shared/routeRiders.ts';
import { driverKey, driverVehicles, normEmail } from '../../shared/driverPhone.ts';
import { sendPushToTokens } from '../../shared/fcm.ts';
import { applyLocationUpdate } from '../../shared/vehicleLocation.ts';
import { pushWithPolicy } from '../../shared/notificationPolicy.ts';
import { passengerPushTokens } from '../../shared/chatPush.ts';
import { reserveAttempt } from '../../shared/atomicOps.ts';
import { RIDE_MARK_KINDS, recordRideMark, rideOf } from '../../shared/rideMarks.ts';
import { patternSkips } from '../../shared/ridePattern.ts';
import { busSchedule } from '../../shared/staffScheduleData.ts';
import { JOB_STEPS, jobForBus, jobStepTime, tabletTrip } from '../../shared/jobSignature.ts';
import { notifyJobProgress } from '../../shared/jobNotifications.ts';
import { cleanExpense, expenseLabel, expenseSummary } from '../../shared/driverExpenses.ts';

// The driver phone app. Drivers sign in with the username account an
// administrator made for them (driverAccounts); every request checks that
// account's link to their Driver record. Nothing here trusts the signed-in
// person's role, and every bus, message and document is checked against the
// driver's own company and assigned buses.
//
// The phone never sends its location: tracking stays on the bus tablet.

// 'staff' is the bus's passenger chat, shared with the bus tablet.
const PHONE_CHANNELS = ['dispatch', 'company', 'staff'];
const REPORT_TYPES = ['breakdown', 'accident', 'delay', 'other'];
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const TIME_ZONE = 'America/Grenada';
const localDay = (date) => new Date(date).toLocaleDateString('en-CA', { timeZone: TIME_ZONE });
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (d) => typeof d === 'string' && ISO_DAY.test(d) && localDayOf(d) === d;
const localDayOf = (d) => { const t = Date.parse(d + 'T12:00:00Z'); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : ''; };
const dayDiff = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400_000);
function requestSummary(r) {
  return {
    id: r.id, kind: r.kind, start_date: r.start_date, end_date: r.end_date || r.start_date, swap_with_name: sanitize(r.swap_with_name),
    note: sanitize(r.note), status: r.status || 'pending', decision_note: sanitize(r.decision_note), decided_at: r.decided_at || null,
    created_date: r.created_date || null,
  };
}

// The walk-around check before getting in. Fixed list, so every phone check
// reads the same in Inspection history; problems become mechanic faults.
const WALKAROUND = [
  { id: 'tyres', section: 'Outside', item: 'Tyres and wheels', critical: 'High' },
  { id: 'lights', section: 'Outside', item: 'Lights and indicators', critical: 'High' },
  { id: 'mirrors', section: 'Outside', item: 'Mirrors', critical: 'Medium' },
  { id: 'windscreen', section: 'Outside', item: 'Windscreen and wipers', critical: 'Medium' },
  { id: 'body', section: 'Outside', item: 'Bodywork (no new damage)', critical: 'Low' },
  { id: 'leaks', section: 'Outside', item: 'No leaks under the bus', critical: 'High' },
  { id: 'doors', section: 'Inside', item: 'Doors and emergency exits', critical: 'High' },
  { id: 'interior', section: 'Inside', item: 'Seats, belts and floor', critical: 'Medium' },
  { id: 'safety_kit', section: 'Inside', item: 'First aid kit and fire extinguisher', critical: 'Medium' },
];
const SEVERITY = { Low: 'low', Medium: 'medium', High: 'high', Critical: 'critical' };
const MAX_WALKAROUND_PHOTOS = 6;

// "Start with the driver app" codes, as the tablet shows them (see
// driverSession phone_unlock_code). Typed codes may include spaces or dashes.
const UNLOCK_CODE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;
function unlockCodeFrom(value) {
  const raw = String(value || '').trim();
  const fromLink = /[?&]code=([^&#\s]+)/i.exec(raw);
  return decodeURIComponent(fromLink ? fromLink[1] : raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
}
async function claimFailuresExhausted(base44, userId) {
  const rows = await base44.asServiceRole.entities.VerificationAttempt.filter({ scope: 'phone-claim:' + userId }, '-created_date', 10);
  return rows.filter((r) => Date.parse(r.attempted_at) > Date.now() - 15 * 60_000).length >= 10;
}
const noteClaimFailure = (base44, userId) => base44.asServiceRole.entities.VerificationAttempt.create({ scope: 'phone-claim:' + userId, attempted_at: new Date().toISOString() });

// When a shift starts or ends nobody is riding any more: close out anyone
// the boarding tablet still counts as aboard (same as the bus tablet does).
async function offboardEveryone(base44, { companyId, companyName, vehicleId, vehicleName, at }) {
  const db = base44.asServiceRole.entities;
  const rows = [];
  for (let skip = 0; ; skip += 500) {
    const batch = await db.StaffCheckIn.filter({ company_id: companyId, vehicle_id: vehicleId }, '-created_date', 500, skip);
    rows.push(...batch);
    if (batch.length < 500) break;
  }
  const latest = new Map();
  for (const row of rows) {
    const key = row.card_tag || row.staff_name;
    if (!key) continue;
    const prev = latest.get(key);
    if (!prev || Date.parse(row.created_date) > Date.parse(prev.created_date)) latest.set(key, row);
  }
  const aboard = [...latest.values()].filter((r) => r.status === 'boarded');
  if (!aboard.length) return;
  await db.StaffCheckIn.bulkCreate(aboard.map((r) => ({
    staff_name: r.staff_name, staff_picture_url: r.staff_picture_url || '', card_tag: r.card_tag,
    status: 'off_board', boarded_at: new Date(at).toISOString(), check_in_method: 'manual',
    company_id: companyId, company_name: companyName, vehicle_id: vehicleId, vehicle_name: r.vehicle_name || vehicleName || '',
  })));
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function sanitize(value) {
  if (value == null) return '';
  return String(value).replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').replace(/[<>]/g, '').trim();
}
function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function haversineMeters(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lng2 - lng1) / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
const flagActive = (on, until) => !!on && !!until && new Date(until).getTime() > Date.now();
// "Jane D." — enough for a driver to greet someone at the stop.
function shortName(full) {
  const parts = sanitize(full).split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Passenger';
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
}

// --- Company access (same rules as driverSession / notifyAdminMessage) ---
async function liveMembership(base44, row, companyReads = new Map()) {
  if (!row.expires_at && !row.code_hash) return true; // Explicit admin approval.
  if (!row.code_hash || (row.scope !== 'passenger' && !(Date.parse(row.expires_at) > Date.now()))) return false;
  if (!companyReads.has(row.company_id)) companyReads.set(row.company_id, base44.asServiceRole.entities.Company.get(row.company_id).catch(()=>null));
 const company=await companyReads.get(row.company_id);
  if (!company) return false;
  return row.code_hash === await digest(company.access_code || '');
}
async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
async function approvedCompanies(base44, user, scope) {
  const rows = await base44.asServiceRole.entities.CompanyMembership.filter({ user_id: user.id, active: true }, '-updated_date', 100);
  const approved = [];
  const companyReads=new Map();for (const row of rows) if (row.scope === scope && await liveMembership(base44,row,companyReads)) approved.push(row.company_id);
  return approved;
}
async function approvedPassengerMemberships(base44, companyId) {
  const rows = await base44.asServiceRole.entities.CompanyMembership.filter({ company_id: companyId, active: true, scope: 'passenger' }, '-updated_date', 5000);
  const company = rows.some((row) => row.code_hash) ? await base44.asServiceRole.entities.Company.get(companyId).catch(() => null) : null;
  const codeHash = company ? await digest(company.access_code || '') : null;
  return rows.filter((row) => (!row.expires_at && !row.code_hash) || (row.code_hash && row.code_hash === codeHash));
}
async function recipientRows(db, name, query) {
  const rows = [];
  for (let skip = 0; skip < 10000; skip += 500) {
    const batch = await db[name].filter(query, '-created_date', 500, skip);
    rows.push(...batch);
    if (batch.length < 500) return rows;
  }
  throw new Error('Notification recipient set is too large');
}
// Admins always; a company's own manager on the 'company' channel.
async function pushTokensForChannel(base44, channel, companyId) {
  const db = base44.asServiceRole.entities;
  const roles = channel === 'company' ? ['admin', 'company'] : ['admin'];
  const users = await recipientRows(db, 'User', { role: { $in: roles } });
  // The office of the operator the bus's company belongs to (shared/operators.ts).
  const op = await companyOperator(db, companyId);
  const tokens = new Set();
  for (const user of users) {
    if (!user.email || !inOperatorOffice(user, op)) continue;
    if (user.role === 'company' && !(await approvedCompanies(base44, user, 'manager')).includes(companyId)) continue;
    for (const row of await recipientRows(db, 'PushToken', { email: user.email })) {
      if (typeof row.token === 'string' && row.token) tokens.add(row.token);
    }
  }
  return [...tokens];
}
// Same "one stop away" alert the bus tablet sends (driverSession
// notifyStopAhead), for when the phone is the bus's backup GPS.
async function notifyStopAhead(base44, route, departedName, vehicle, companyId) {
  const serviceAccountJson = secrets.get('FIREBASE_SERVICE_ACCOUNT');
  if (!serviceAccountJson) return;
  const idx = route.stops.findIndex((s) => s.name === departedName);
  const next = idx >= 0 ? route.stops[idx + 1] : null;
  if (!next?.name) return;
  const users = await base44.asServiceRole.entities.User.filter({ favorite_stop: next.name, stop_alerts: true });
  const approvedIds = new Set((await approvedPassengerMemberships(base44, companyId)).map((row) => row.user_id));
  const emails = users.filter((u) => approvedIds.has(u.id) && u.email).map((u) => u.email);
  if (!emails.length) return;
  const tokenLists = await Promise.all(emails.map((email) => base44.asServiceRole.entities.PushToken.filter({ email })));
  const tokens = [...new Set(tokenLists.flat().map((t) => t.token))];
  if (!tokens.length) return;
  const payload = {
    title: `${vehicle.name} is one stop away`,
    body: `It just left ${departedName}. Your stop, ${next.name}, is next.`,
    data: { type: 'stop_ahead', vehicle_id: vehicle.id, stop: next.name },
  };
  await pushWithPolicy(base44, 'stop_ahead', tokens, payload, (list) => sendPushToTokens(serviceAccountJson, list, payload), { companyId });
}
// Backup GPS is on for this driver on this bus, and their shift is open.
async function backupGpsShift(base44, bus, email) {
  if (!bus || normEmail(bus.backup_gps_driver_email) !== email) return null;
  const shifts = await base44.asServiceRole.entities.DriverShift.filter({ vehicle_id: bus.id }, '-started_at', 5);
  return shifts.find((x) => x.company_id === bus.company_id && !x.ended_at && normEmail(x.driver_email) === email) || null;
}

// `key` is the notification kind in Admin → Notifications.
async function notify(base44, key, channel, companyId, payload) {
  try {
    const serviceAccountJson = secrets.get('FIREBASE_SERVICE_ACCOUNT');
    if (!serviceAccountJson) return;
    const tokens = await pushTokensForChannel(base44, channel, companyId);
    await pushWithPolicy(base44, key, tokens, payload, (list) => sendPushToTokens(serviceAccountJson, list, payload), { companyId });
  } catch { /* alerts are best effort; the record is already saved */ }
}

// --- What the phone shows ---
function busSummary(v) {
  return {
    id: v.id, name: sanitize(v.name) || 'Bus', plate_number: v.plate_number || '', fleet_number: v.fleet_number || '',
    image_url: v.image_url || '', model_3d: v.model_3d || '', type: v.type || '', capacity: v.capacity ?? null, route_id: v.route_id || '',
    trip_direction: v.trip_direction === 'to_home' ? 'to_home' : 'to_work', tracking_active: !!v.tracking_active, last_location_update: v.last_location_update || null,
  };
}
// The road drawn in the Route Planner (and the points it was drawn through).
function roadPoints(points) {
  return (Array.isArray(points) ? points : [])
    .map((p) => ({ lat: Number(p?.lat), lng: Number(p?.lng) }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
}
function sortedStops(route) {
  return [...(route?.stops || [])]
    .map((s, i) => ({ name: sanitize(s.name) || `Stop ${i + 1}`, lat: Number.isFinite(Number(s.lat)) ? Number(s.lat) : null, lng: Number.isFinite(Number(s.lng)) ? Number(s.lng) : null, order: Number.isFinite(Number(s.order)) ? Number(s.order) : i }))
    .sort((a, b) => a.order - b.order);
}

// The drawn road's stops for the phone, in the order the bus reaches them.
// Pickup stops go by name only: their points stay on the server.
function phoneRoadStops(plan) {
  return plan.stops.map((s, i) => ({ key: s.key, name: sanitize(s.name) || `Stop ${i + 1}`, lat: s.fixed ? s.lat : null, lng: s.fixed ? s.lng : null, order: i, fixed: !!s.fixed }));
}

// Everyone who rides this bus, as the bus tablet lists them (same ids, so a
// mark from the phone and one from the tablet are about the same person).
// `_tags` are what their taps are filed under; they never leave the server.
async function busPeople(base44, companyId, vehicleId, direction = '') {
  const db = base44.asServiceRole.entities;
  const memberships = await approvedPassengerMemberships(base44, companyId);
  const membershipByUser = new Map(memberships.map((m) => [m.user_id, m]));
  const userIds = [...membershipByUser.keys()].filter(Boolean);
  const [users, contacts, cards] = await Promise.all([
    userIds.length ? db.User.filter({ id: { $in: userIds } }, '-updated_date', 5000) : [],
    db.Contact.filter({ company_id: companyId }, '-updated_date', 2000),
    db.NfcCard.filter({ company_id: companyId, is_active: true }, '-issue_date', 3000).catch(() => []),
  ]);
  const userCards = (id) => cards.filter((c) => c.company_id === companyId && c.holder_source === 'user' && c.holder_id === id && c.is_active === true).map((c) => c.card_uid);
  const userByEmail = new Map(users.filter((u) => u.email && membershipByUser.has(u.id)).map((u) => [normEmail(u.email), u]));
  const people = [];
  const seen = new Set();
  for (const c of contacts) {
    if (c.company_id !== companyId || !['staff', 'passenger'].includes(c.type)) continue;
    const u = userByEmail.get(normEmail(c.email)) || {};
    const bus = c.vehicle_id || membershipByUser.get(u.id)?.vehicle_id || '';
    if (bus && bus !== vehicleId) continue;
    if (c.email) seen.add(normEmail(c.email));
    people.push({
      id: c.id, _source: 'contact', _tags: [c.nfc_card_tag, c.id, u.id, ...(u.id ? userCards(u.id) : [])].filter(Boolean),
      keys: ['contact:' + c.id, u.id ? 'user:' + u.id : ''],
      name: u.display_name || c.name || u.full_name,
      lat: c.pickup_lat ?? u.pickup_lat ?? u.home_lat, lng: c.pickup_lng ?? u.pickup_lng ?? u.home_lng,
      pickup_name: c.pickup_name || u.pickup_name || '',
      skipping: flagActive(u.skip_pickup_today, u.skip_pickup_until) || patternSkips(u.ride_pattern, Date.now(), direction), late: flagActive(u.late_snooze_active, u.late_until),
    });
  }
  for (const [email, u] of userByEmail) {
    if (seen.has(email) || !['staff', 'passenger'].includes(u.role)) continue;
    const bus = membershipByUser.get(u.id)?.vehicle_id || '';
    if (bus && bus !== vehicleId) continue;
    people.push({
      id: u.id, _source: 'user', _tags: [...userCards(u.id), u.id].filter(Boolean),
      keys: ['user:' + u.id],
      name: u.display_name || u.full_name, lat: u.pickup_lat ?? u.home_lat, lng: u.pickup_lng ?? u.home_lng,
      pickup_name: u.pickup_name || '',
      skipping: flagActive(u.skip_pickup_today, u.skip_pickup_until) || patternSkips(u.ride_pattern, Date.now(), direction), late: flagActive(u.late_snooze_active, u.late_until),
    });
  }
  return people;
}

// The bus's recent taps and the driver marks, for each passenger's ride today.
async function busRides(db, companyId, vehicleId) {
  const [checkIns, exceptions] = await Promise.all([
    db.StaffCheckIn.filter({ company_id: companyId, vehicle_id: vehicleId }, '-created_date', 400).catch(() => []),
    db.RideException.filter({ vehicle_id: vehicleId }, '-at', 100).catch(() => []),
  ]);
  return { checkIns: checkIns.filter((r) => r.company_id === companyId), exceptions: exceptions.filter((e) => e.company_id === companyId) };
}

// Passengers who ride this bus, each listed at their stop: on a drawn road,
// the pickup stop they meet at (`roadPlan`); otherwise the stop nearest their
// pinned pickup point (as on the bus tablet). Names only: no addresses,
// phone numbers, card numbers or pickup coordinates leave the server. `ref`
// is the id the tablet uses for the same person; `ride` is where their ride
// is today, from their own taps and the driver's marks.
async function pickupsFor(base44, companyId, vehicleId, stops, roadPlan = null, direction = '') {
  const db = base44.asServiceRole.entities;
  const [people, rides] = await Promise.all([busPeople(base44, companyId, vehicleId, direction), busRides(db, companyId, vehicleId)]);
  const located = stops.filter((s) => s.lat != null && s.lng != null);
  const stopOf = new Map();
  for (const s of roadPlan?.stops || []) for (const r of s.riders) stopOf.set(r.id, sanitize(s.name));
  return people.map((p) => {
    let stop = '';
    if (roadPlan) {
      stop = p.keys.map((k) => stopOf.get(k)).find(Boolean) || '';
    } else if (p.lat != null && p.lng != null && located.length) {
      let best = null;
      for (const s of located) { const d = haversineMeters(Number(p.lat), Number(p.lng), s.lat, s.lng); if (!best || d < best.d) best = { d, name: s.name }; }
      stop = best.name;
    } else if (p.pickup_name && stops.some((s) => s.name === sanitize(p.pickup_name))) {
      stop = sanitize(p.pickup_name);
    }
    return { ref: p.id, name: shortName(p.name), stop, skipping: p.skipping, late: p.late, ride: rideOf(p, rides.checkIns, rides.exceptions) };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

function shiftSummary(s, email = '') {
  if (!s) return null;
  return {
    id: s.id, mine: !!email && normEmail(s.driver_email) === email, started_with: s.started_with || 'tablet',
    started_at: s.started_at || null, ended_at: s.ended_at || null,
    duration_minutes: s.duration_minutes ?? null, driver_name: sanitize(s.driver_name), vehicle_name: sanitize(s.vehicle_name),
  };
}
function phoneMessage(m, email) {
  return {
    id: m.id, channel: m.channel || 'staff', sender_role: m.sender_role || '', sender_name: sanitize(m.sender_name),
    text: m.text || '', message_type: m.message_type || 'text', media_url: m.media_url || '', created_date: m.created_date || null,
    mine: m.sender_role === 'driver' && normEmail(m.sender_email) === email,
  };
}

async function pickBus(base44, driver, vehicleId) {
  const buses = await driverVehicles(base44, driver);
  if (vehicleId == null || vehicleId === '') return { buses, bus: buses[0] || null };
  if (typeof vehicleId !== 'string') fail(400, 'Invalid bus');
  const bus = buses.find((v) => v.id === vehicleId);
  if (!bus) fail(403, 'This bus is not assigned to you');
  return { buses, bus };
}

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user?.email) return Response.json({ error: 'Sign in to continue', code: 'SIGN_IN_REQUIRED' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    // The admin-linked Supabase Auth identity is mandatory for every driver action.
    // An email match alone must never grant access to a driver phone.
    const linkedDrivers = user.auth_user_id
      ? await base44.asServiceRole.entities.Driver.filter({ auth_user_id: user.auth_user_id }, '-updated_date', 2)
      : [];
    const driver = linkedDrivers.length === 1 && linkedDrivers[0].phone_app_access === true && linkedDrivers[0].company_id
      ? linkedDrivers[0] : null;
    if (!driver) return Response.json({
      error: 'Your driver phone account is not active. Ask your administrator to set up or reactivate it.',
      code: 'NOT_A_DRIVER',
    }, { status: 403 });
    if (driver.must_change_password === true) return Response.json({ error: 'Change your temporary password to continue', code: 'PASSWORD_CHANGE_REQUIRED' }, { status: 403 });
    // How this driver's buses, shifts, messages and backup GPS know them.
    const email = driverKey(driver) || normEmail(user.email);
    const companyId = driver.company_id;
    const db = base44.asServiceRole.entities;
    const action = body?.action;

    switch (action) {
      case 'me': {
        const buses = await driverVehicles(base44, driver);
        const company = await db.Company.get(companyId).catch(() => null);
        return Response.json({
          driver: { name: sanitize(driver.full_name) || 'Driver', email: driver.email || '', phone: driver.phone || '', employee_id: driver.employee_id || '', photo_url: driver.photo_url || '' },
          company: { id: companyId, name: sanitize(company?.name || driver.company_name), logo_url: company?.logo_url || '' },
          buses: buses.map(busSummary),
        });
      }

      case 'set_direction': {
        if (!['to_work', 'to_home'].includes(body.direction)) fail(400, 'Choose To work or To home');
        const { bus } = await pickBus(base44, driver, body.vehicle_id);
        if (!bus || bus.company_id !== companyId) fail(403, 'This bus is not assigned to you');
        await db.Vehicle.update(bus.id, { trip_direction: body.direction, ...(bus.trip_direction !== body.direction ? { trip_direction_started_at: new Date().toISOString(), return_pickup_state: 'pending' } : {}) });
        return Response.json({ ok: true, direction: body.direction });
      }

      case 'today': {
        const { buses, bus } = await pickBus(base44, driver, body.vehicle_id);
        if (!bus) return Response.json({ buses: [], bus: null, route: null, pickups: [], shift: null, last_shift: null, notices: [], contacts: null, workplace: null, schedule: null, jobs: [], sos: false });
        const [route, shifts, broadcasts, company, workplaces, inspections, schedule, openJobs] = await Promise.all([
          bus.route_id ? db.Route.get(bus.route_id).catch(() => null) : null,
          db.DriverShift.filter({ vehicle_id: bus.id }, '-started_at', 5).catch(() => []),
          db.Broadcast.filter({ company_id: companyId }, '-created_date', 30).catch(() => []),
          db.Company.get(companyId).catch(() => null),
          db.Workplace.filter({ company_id: companyId }, '-updated_date', 5).catch(() => []),
          db.Inspection.filter({ vehicle_id: bus.id }, '-created_date', 10).catch(() => []),
          // Today's runs from Admin → Staff schedule, as the bus tablet gets them.
          busSchedule(db, bus).catch(() => null),
          db.Trip.filter({ vehicle_id: bus.id, status: { $in: ['scheduled', 'on_the_way', 'arrived'] } }, 'scheduled_time', 50).catch(() => []),
        ]);
        const backupShift = await backupGpsShift(base44, bus, email);
        const walk = inspections.find((i) => i.company_id === companyId && i.trigger === 'driver_phone' && localDay(i.created_date) === localDay(Date.now()));
        const routeOk = route && route.company_id === companyId;
        const roadPlan = routeOk ? await busRoadStops(db, route, bus.id).catch(() => null) : null;
        const stops = roadPlan ? phoneRoadStops(roadPlan) : routeOk ? sortedStops(route) : [];
        const pickups = await pickupsFor(base44, companyId, bus.id, stops, roadPlan, bus.trip_direction === 'to_home' ? 'to_home' : 'to_work');
        const busShifts = shifts.filter((s) => s.company_id === companyId);
        const weekAgo = Date.now() - 7 * 86400_000;
        const notices = broadcasts
          .filter((b) => b.company_id === companyId && Date.parse(b.created_date) > weekAgo)
          .filter((b) => (b.driver_email ? normEmail(b.driver_email) === email : b.type === 'info' && !b.is_reply))
          .slice(0, 5)
          .map((b) => ({ id: b.id, title: sanitize(b.title), message: sanitize(b.message), created_date: b.created_date || null }));
        const workplace = workplaces.find((w) => w.company_id === companyId);
        return Response.json({
          buses: buses.map(busSummary), bus: busSummary(bus),
          route: routeOk ? { id: route.id, name: sanitize(route.name), stops, path: roadPoints(route.path), path_via: roadPoints(route.path_via) } : null,
          pickups,
          shift: shiftSummary(busShifts.find((s) => !s.ended_at), email),
          last_shift: shiftSummary(busShifts.find((s) => s.ended_at), email),
          backup_gps: !!backupShift,
          walkaround: walk ? { status: walk.status, created_date: walk.created_date, driver_name: sanitize(walk.driver_name) } : null,
          notices,
          contacts: { dispatch_phone: company?.secretary_phone || '', manager_phone: company?.boss_phone || '' },
          workplace: workplace ? { name: sanitize(workplace.name) || 'Workplace' } : null,
          schedule,
          jobs: openJobs.filter((t) => t.company_id === companyId && t.vehicle_id === bus.id).map(tabletTrip),
          sos: bus.status === 'emergency',
        });
      }

      // The driver marks a passenger from the phone, as on the bus tablet:
      // didn't show (or undo), or got on / got off when they couldn't tap.
      case 'ride_mark': {
        const kind = String(body.kind || '');
        if (!RIDE_MARK_KINDS.includes(kind)) fail(400, 'Unknown mark');
        const { bus } = await pickBus(base44, driver, body.vehicle_id);
        if (!bus || bus.company_id !== companyId) fail(403, 'This bus is not assigned to you');
        if (!(await reserveAttempt(base44, 'ride-mark:' + bus.id, 120, 60 * 60_000))) fail(429, 'Too many changes this hour. Try again later.');
        const people = await busPeople(base44, companyId, bus.id);
        const found = people.find((p) => p.id === String(body.ref || ''));
        if (!found) fail(404, 'That passenger isn’t on this bus’s list');
        const [rides, shifts, company] = await Promise.all([
          busRides(db, companyId, bus.id),
          db.DriverShift.filter({ vehicle_id: bus.id }, '-started_at', 3).catch(() => []),
          db.Company.get(companyId).catch(() => null),
        ]);
        const result = await recordRideMark(db, {
          companyId, companyName: company?.name || driver.company_name || '', vehicle: bus,
          person: { ...found, full_name: sanitize(found.name) }, kind, note: sanitize(body.note).slice(0, 200),
          driverName: sanitize(driver.full_name) || 'Driver', actorEmail: driver.email || '', page: '/driver-phone',
          checkIns: rides.checkIns, exceptions: rides.exceptions, shifts: shifts.filter((x) => x.company_id === companyId),
        });
        if (result.error) fail(result.status, result.error);
        return Response.json({ ok: true, ref: found.id, ride: result.ride });
      }

      case 'messages': {
        const { bus } = await pickBus(base44, driver, body.vehicle_id);
        if (!bus) return Response.json({ messages: [] });
        const rows = await db.GroupMessage.filter({ vehicle_id: bus.id }, '-created_date', 200);
        const messages = rows
          .filter((m) => m.company_id === companyId && PHONE_CHANNELS.includes(m.channel))
          .slice(0, 100).reverse().map((m) => phoneMessage(m, email));
        return Response.json({ messages });
      }

      case 'send': {
        const { bus } = await pickBus(base44, driver, body.vehicle_id);
        if (!bus) fail(400, 'No bus is assigned to you');
        const channel = PHONE_CHANNELS.includes(body.channel) ? body.channel : 'dispatch';
        const text = sanitize(body.text).slice(0, 1000);
        if (!text) fail(400, 'Type a message first');
        const message = await db.GroupMessage.create({
          vehicle_id: bus.id, vehicle_name: bus.name, company_id: companyId, company_name: bus.company_name || driver.company_name || '',
          channel, sender_role: 'driver', sender_name: sanitize(driver.full_name) || 'Driver', sender_email: user.email, sender_id: user.id,
          text, message_type: 'text',
        });
        const payload = {
          title: `${sanitize(bus.name) || 'Bus'} · ${sanitize(driver.full_name) || 'Driver'}`,
          body: text.slice(0, 500),
          data: { type: 'group_message', vehicle_id: bus.id, channel },
        };
        await notify(base44, 'chat_message', channel, companyId, payload);
        // The passengers riding this bus, as when the driver posts from the tablet.
        if (channel === 'staff') {
          try {
            const serviceAccountJson = secrets.get('FIREBASE_SERVICE_ACCOUNT');
            const tokens = serviceAccountJson ? await passengerPushTokens(base44, bus.id, { excludeEmails: [user.email] }) : [];
            if (tokens.length) await pushWithPolicy(base44, 'chat_message', tokens, payload, (list) => sendPushToTokens(serviceAccountJson, list, payload), { companyId });
          } catch { /* alerts are best effort; the message is already saved */ }
        }
        return Response.json({ message: phoneMessage(message, email) });
      }

      case 'report': {
        const { bus } = await pickBus(base44, driver, body.vehicle_id);
        const type = REPORT_TYPES.includes(body.type) ? body.type : 'other';
        const details = sanitize(body.details).slice(0, 2000);
        if (!details) fail(400, 'Say what happened');
        const photos = body.photos == null ? [] : body.photos;
        if (!Array.isArray(photos) || photos.length > MAX_PHOTOS) fail(400, `Up to ${MAX_PHOTOS} photos`);
        const files = photos.map((p, i) => {
          if (!p || typeof p.data_base64 !== 'string' || !PHOTO_TYPES.includes(p.mime_type)) fail(400, 'Photos must be JPEG, PNG or WebP');
          if (p.data_base64.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4) fail(413, 'A photo is too large');
          let bytes;
          try { bytes = base64ToBytes(p.data_base64); } catch { fail(400, 'A photo could not be read'); }
          const ext = p.mime_type.split('/')[1].replace('jpeg', 'jpg');
          return new File([bytes], `report-${Date.now()}-${i + 1}.${ext}`, { type: p.mime_type });
        });
        // Report photos are private: only admins can open them, through a
        // short-lived link.
        const photoUris = [];
        for (const file of files) {
          const uploaded = await base44.asServiceRole.integrations.Core.UploadPrivateFile({ file });
          if (!uploaded?.file_uri) fail(502, 'A photo could not be uploaded');
          photoUris.push(uploaded.file_uri);
        }
        const incident = await db.Incident.create({
          vehicle_id: bus?.id || '', vehicle_name: bus?.name || '', company_id: companyId, company_name: bus?.company_name || driver.company_name || '',
          driver_name: sanitize(driver.full_name), driver_email: email,
          type, details, occurred_at: new Date().toISOString(), status: 'open',
          photo_uris: photoUris, source: 'driver_phone',
        });
        await notify(base44, 'driver_problem', 'dispatch', companyId, {
          title: `Problem reported · ${sanitize(bus?.name) || sanitize(driver.full_name) || 'Driver'}`,
          body: `${type[0].toUpperCase()}${type.slice(1)}: ${details.slice(0, 200)}`,
          data: { type: 'incident', incident_id: incident.id },
        });
        return Response.json({ ok: true, incident: { id: incident.id, type, photos: photoUris.length } });
      }

      // Emergency: the bus shows as in an emergency on the admin map and the
      // office gets a phone alert, as from the bus tablet's SOS button.
      case 'sos': {
        const { bus } = await pickBus(base44, driver, body.vehicle_id);
        if (!bus) fail(400, 'No bus assigned');
        if (!(await reserveAttempt(base44, 'phone-sos:' + driver.id, 10, 60 * 60_000))) fail(429, 'SOS already sent. Call dispatch.');
        await db.Vehicle.update(bus.id, { status: 'emergency' });
        const incident = await db.Incident.create({
          vehicle_id: bus.id, vehicle_name: bus.name || '', company_id: companyId, company_name: bus.company_name || driver.company_name || '',
          driver_name: sanitize(driver.full_name), driver_email: email,
          type: 'emergency', details: 'SOS from the driver phone app.', occurred_at: new Date().toISOString(), status: 'open', source: 'driver_phone',
        });
        await notify(base44, 'sos', 'dispatch', companyId, {
          title: 'SOS — ' + (sanitize(bus.name) || 'Bus'),
          body: `${sanitize(driver.full_name) || 'A driver'} pressed SOS on their phone. Open the admin dashboard now.`,
          data: { type: 'sos', vehicle_id: bus.id },
        }).catch(() => {});
        return Response.json({ ok: true, incident: { id: incident.id } });
      }
      case 'cancel_sos': {
        const { bus } = await pickBus(base44, driver, body.vehicle_id);
        if (!bus) fail(400, 'No bus assigned');
        if (bus.status === 'emergency') {
          await db.Vehicle.update(bus.id, { status: 'on_trip' });
          await db.Incident.create({
            vehicle_id: bus.id, vehicle_name: bus.name || '', company_id: companyId, company_name: bus.company_name || driver.company_name || '',
            driver_name: sanitize(driver.full_name), driver_email: email,
            type: 'other', details: 'SOS cancelled from the driver phone app (false alarm).', occurred_at: new Date().toISOString(), source: 'driver_phone',
          }).catch(() => {});
        }
        return Response.json({ ok: true });
      }

      // A job on the driver's bus, a step at a time, as on the bus tablet:
      // accept, on the way, arrived, completed.
      case 'job_step': {
        const { bus } = await pickBus(base44, driver, body.vehicle_id);
        if (!bus) fail(400, 'No bus assigned');
        const step = body.step;
        if (!['accept', 'on_the_way', 'arrived', 'completed'].includes(step)) fail(400, 'Invalid step');
        const { trip: existing, reply } = await jobForBus(base44, body, companyId, bus.id);
        if (reply) return reply;
        const at = jobStepTime(body);
        if (step === 'accept') {
          if (existing.driver_accepted_at) return Response.json({ trip: tabletTrip(existing) });
          if (existing.status !== 'scheduled') fail(409, 'This job has already started');
          const trip = await db.Trip.update(existing.id, { driver_accepted_at: at });
          await notifyJobProgress(base44, trip, 'accepted').catch(() => {});
          return Response.json({ trip: tabletTrip(trip) });
        }
        if (JOB_STEPS.indexOf(existing.status) >= JOB_STEPS.indexOf(step)) return Response.json({ trip: tabletTrip(existing) });
        const update: any = { status: step };
        if (step === 'on_the_way') { update.started_at = at; if (!existing.driver_accepted_at) update.driver_accepted_at = at; }
        if (step === 'arrived') update.arrived_at = at;
        if (step === 'completed') update.completed_at = at;
        const trip = await db.Trip.update(existing.id, update);
        if (step === 'on_the_way') await db.Vehicle.update(bus.id, { status: 'on_trip' });
        if (step === 'completed') await db.Vehicle.update(bus.id, { status: 'idle' });
        if (step === 'on_the_way' && !existing.driver_accepted_at) await notifyJobProgress(base44, trip, 'accepted').catch(() => {});
        await notifyJobProgress(base44, trip, step === 'on_the_way' ? 'started' : step).catch(() => {});
        return Response.json({ trip: tabletTrip(trip) });
      }

      case 'claim_bus': {
        if (await claimFailuresExhausted(base44, user.id)) fail(429, 'Too many wrong codes. Wait 15 minutes, or use the bus PIN.');
        const code = unlockCodeFrom(body.code);
        if (!UNLOCK_CODE.test(code)) { await noteClaimFailure(base44, user.id); fail(400, 'That isn\'t a bus code. It has 6 letters and numbers.'); }
        const rows = await db.PhoneUnlock.filter({ code_hash: await digest('phone-unlock:' + code) }, '-created_date', 3);
        const row = rows.find((r) => r.status === 'pending' && Date.parse(r.expires_at) > Date.now());
        // Another company's tablet reads exactly like a wrong code.
        if (!row || row.company_id !== companyId) {
          await noteClaimFailure(base44, user.id);
          fail(404, 'That code didn\'t work. Codes last 2 minutes: tap "Start with the driver app" on the tablet again.');
        }
        const buses = await driverVehicles(base44, driver);
        const bus = buses.find((v) => v.id === row.vehicle_id);
        if (!bus) {
          const other = await db.Vehicle.get(row.vehicle_id).catch(() => null);
          fail(403, `${sanitize(other?.name) || 'This bus'} isn't assigned to you. Ask dispatch to assign it, or use the bus PIN.`);
        }
        const open = (await db.DriverShift.filter({ vehicle_id: bus.id }, '-started_at', 5)).find((x) => x.company_id === companyId && !x.ended_at);
        if (open && normEmail(open.driver_email) && normEmail(open.driver_email) !== email) {
          fail(409, `${sanitize(bus.name)} already has a shift open for ${sanitize(open.driver_name) || 'another driver'}. End it on the tablet first, or ask dispatch.`);
        }
        const now = new Date();
        let shift = open;
        if (!shift) {
          shift = await db.DriverShift.create({
            vehicle_id: bus.id, vehicle_name: bus.name, company_id: companyId, company_name: bus.company_name || driver.company_name || '',
            driver_name: sanitize(driver.full_name), driver_email: email, device_id: row.device_id,
            started_at: now.toISOString(), started_with: 'phone',
          });
          try { await offboardEveryone(base44, { companyId, companyName: shift.company_name, vehicleId: bus.id, vehicleName: bus.name, at: now.getTime() }); }
          catch { /* the shift still starts; the boarding tablet corrects anyone left aboard */ }
        }
        await db.PhoneUnlock.update(row.id, {
          status: 'claimed', driver_id: driver.id, driver_email: email, driver_name: sanitize(driver.full_name),
          claimed_at: now.toISOString(), shift_id: shift.id,
        });
        // Papers that have expired or end within 7 days: a warning, never a stop.
        const paper_warnings = open ? [] : await shiftPaperWarnings(db, { vehicle: bus, driverId: driver.id }).catch(() => []);
        return Response.json({ ok: true, bus: busSummary(bus), shift: shiftSummary(shift, email), resumed: !!open, paper_warnings });
      }

      case 'end_shift': {
        const buses = await driverVehicles(base44, driver);
        const ids = new Set(buses.map((b) => b.id));
        const mine = (await db.DriverShift.filter({ company_id: companyId }, '-started_at', 50))
          .filter((x) => !x.ended_at && ids.has(x.vehicle_id) && normEmail(x.driver_email) === email)
          .filter((x) => !body.vehicle_id || x.vehicle_id === body.vehicle_id);
        const shift = mine[0];
        if (!shift) fail(404, 'You have no shift open.');
        const end = Date.now();
        const startMs = Date.parse(shift.started_at);
        const ended = await db.DriverShift.update(shift.id, {
          ended_at: new Date(end).toISOString(), duration_minutes: Number.isFinite(startMs) ? Math.max(0, Math.round((end - startMs) / 60000)) : 0, ended_with: 'phone',
        });
        try { await offboardEveryone(base44, { companyId, companyName: shift.company_name, vehicleId: shift.vehicle_id, vehicleName: shift.vehicle_name, at: end }); }
        catch { /* the shift is still ended */ }
        // Backup GPS is for one shift: it switches off when the shift ends.
        const endedBus = buses.find((b) => b.id === shift.vehicle_id);
        if (endedBus && normEmail(endedBus.backup_gps_driver_email) === email) {
          await db.Vehicle.update(endedBus.id, { backup_gps_driver_email: '', backup_gps_since: null }).catch(() => {});
        }
        return Response.json({ ok: true, shift: shiftSummary({ ...shift, ...ended }, email) });
      }

      case 'walkaround': {
        const { bus } = await pickBus(base44, driver, body.vehicle_id);
        if (!bus) fail(400, 'No bus is assigned to you');
        const answers = Array.isArray(body.items) ? body.items : [];
        const byId = new Map(answers.filter((a) => a && typeof a.id === 'string').map((a) => [a.id, a]));
        if (WALKAROUND.some((w) => !byId.has(w.id))) fail(400, 'Check every item first');
        const withPhotos = answers.filter((a) => typeof a?.photo_data === 'string' && a.photo_data);
        if (withPhotos.length > MAX_WALKAROUND_PHOTOS) fail(400, `Up to ${MAX_WALKAROUND_PHOTOS} photos`);
        if (withPhotos.some((a) => a.photo_data.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4)) fail(413, 'A photo is too large');
        for (const w of WALKAROUND) {
          const a = byId.get(w.id);
          if (a.condition === 'FAILED' && !sanitize(a.notes) && !a.photo_data) fail(400, `Say what's wrong with: ${w.item}`);
        }
        const results = [];
        for (const w of WALKAROUND) {
          const a = byId.get(w.id);
          const condition = a.condition === 'FAILED' ? 'FAILED' : 'GOOD';
          const notes = sanitize(a.notes).slice(0, 1000);
          let photo_url = '';
          if (typeof a.photo_data === 'string' && a.photo_data) {
            let bytes;
            try { bytes = base64ToBytes(a.photo_data); } catch { fail(400, 'A photo could not be read'); }
            const uploaded = await base44.asServiceRole.integrations.Core.UploadPublicFile({ file: new File([bytes], `walkaround-${Date.now()}-${w.id}.jpg`, { type: 'image/jpeg' }) });
            if (typeof uploaded?.file_url !== 'string' || !uploaded.file_url.startsWith('https://')) fail(502, 'A photo could not be uploaded');
            photo_url = uploaded.file_url;
          }
          results.push({ section_name: w.section, item_name: w.item, zone: '', critical: w.critical, condition, notes, photo_url });
        }
        const failed = results.filter((r) => r.condition === 'FAILED');
        const passed = !failed.length;
        const now = new Date().toISOString();
        const name = sanitize(driver.full_name) || 'Driver';
        const base = { vehicle_id: bus.id, vehicle_name: bus.name, company_id: companyId, company_name: bus.company_name || driver.company_name || '' };
        const inspection = await db.Inspection.create({
          ...base, driver_name: name, driver_email: email, date: localDay(now),
          status: passed ? 'passed' : 'failed', template_name: 'Walk-around (driver app)', trigger: 'driver_phone',
          results, checklist: {}, needs_service: !passed,
          service_notes: passed ? '' : 'Problems: ' + failed.map((f) => f.item_name + (f.notes ? ` (${f.notes})` : '')).join('; ').slice(0, 1500),
        });
        // The same per-item rows a mechanic's check writes, so Inspection
        // history counts the driver's walk-around too.
        for (const r of results) {
          await db.InspectionResult.create({
            ...base, inspection_name: 'Walk-around (driver app)', section_name: r.section_name, inspection_item: r.item_name,
            condition: r.condition, fault_found: r.condition === 'FAILED', fault_description: r.condition === 'FAILED' ? r.notes : '',
            photo_url: r.photo_url || undefined, repair_required: r.condition === 'FAILED', notes: r.notes,
            inspector_name: `${name} (driver)`, inspection_date: now,
          });
        }
        if (failed.length) {
          const settings = (await db.MaintenanceSettings.list().catch(() => []))[0];
          if (settings?.auto_create_faults !== false) {
            for (const f of failed) {
              await db.Fault.create({
                ...base, title: f.item_name.slice(0, 80),
                description: (f.notes || 'Reported as a problem in the walk-around check.') + ' (walk-around, driver app)',
                source: 'inspection', inspection_id: inspection.id, severity: SEVERITY[f.critical] || 'medium',
                status: 'open', photo_url: f.photo_url || undefined, repair_required: true, reported_by: name,
              });
            }
          }
          await notify(base44, 'walkaround_problem', 'dispatch', companyId, {
            title: `Walk-around problem · ${sanitize(bus.name)}`,
            body: failed.map((f) => f.item_name).join(', ').slice(0, 200),
            data: { type: 'inspection', inspection_id: inspection.id },
          });
        }
        return Response.json({ ok: true, inspection: { id: inspection.id, status: inspection.status, problems: failed.length } });
      }

      // Backup GPS: the phone stands in for a failed bus tablet, only while
      // dispatch has it switched on for this driver and their shift is open.
      // The position goes through exactly the same processing as the tablet's.
      case 'backup_location': {
        const { bus } = await pickBus(base44, driver, body.vehicle_id);
        if (!bus) fail(400, 'No bus is assigned to you');
        if (!(await backupGpsShift(base44, bus, email))) fail(409, 'Backup GPS is off for this bus');
        const clean = {
          lat: body.lat, lng: body.lng, recorded_at: body.recorded_at,
          ...(body.speed !== undefined && body.speed !== null ? { speed: body.speed } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
        };
        if (!bus.tracking_active) await db.Vehicle.update(bus.id, { tracking_active: true }).catch(() => {});
        return applyLocationUpdate(base44, {
          vehicleId: bus.id, companyId, companyName: bus.company_name || driver.company_name || '', body: clean,
          onDepartedStop: (route, stopName, vehicle) => notifyStopAhead(base44, route, stopName, vehicle, companyId),
        });
      }

      case 'hours': {
        const since = Date.now() - 35 * 86400_000;
        const shifts = (await db.DriverShift.filter({ company_id: companyId }, '-started_at', 1000))
          .filter((x) => normEmail(x.driver_email) === email && Date.parse(x.started_at) > since)
          .map((x) => ({
            id: x.id, vehicle_name: sanitize(x.vehicle_name), started_at: x.started_at, ended_at: x.ended_at || null,
            minutes: x.ended_at ? (x.duration_minutes ?? Math.round((Date.parse(x.ended_at) - Date.parse(x.started_at)) / 60000)) : null,
            started_with: x.started_with || 'tablet',
          }));
        return Response.json({ shifts });
      }

      case 'requests': {
        const [rows, drivers] = await Promise.all([
          db.DriverRequest.filter({ driver_id: driver.id }, '-created_date', 50),
          db.Driver.filter({ company_id: companyId }, 'full_name', 500),
        ]);
        return Response.json({
          requests: rows.filter((r) => r.company_id === companyId).map(requestSummary),
          // Who a shift can be swapped with: the company's other drivers, names only.
          colleagues: drivers.filter((d) => d.id !== driver.id && d.company_id === companyId && sanitize(d.full_name))
            .map((d) => ({ id: d.id, name: sanitize(d.full_name) })),
        });
      }

      case 'request': {
        const kind = body.kind === 'swap' ? 'swap' : body.kind === 'day_off' ? 'day_off' : '';
        if (!kind) fail(400, 'Choose a day off or a swap');
        const start = body.start_date;
        const end = body.end_date || start;
        if (!validDay(start) || !validDay(end)) fail(400, 'Choose a date');
        if (start < localDay(Date.now())) fail(400, 'That date has passed');
        if (end < start) fail(400, 'The last day is before the first day');
        if (dayDiff(start, end) > 30) fail(400, 'Ask for 31 days or fewer at a time');
        if (kind === 'swap' && end !== start) fail(400, 'Swap one day at a time');
        const note = sanitize(body.note).slice(0, 500);
        let swapWith = null;
        if (kind === 'swap') {
          if (typeof body.swap_with_driver_id !== 'string' || !body.swap_with_driver_id) fail(400, 'Choose who to swap with');
          swapWith = await db.Driver.get(body.swap_with_driver_id).catch(() => null);
          if (!swapWith || swapWith.company_id !== companyId || swapWith.id === driver.id) fail(400, 'Choose a driver from your company');
        }
        const pending = (await db.DriverRequest.filter({ driver_id: driver.id, status: 'pending' }, '-created_date', 20)).filter((r) => r.company_id === companyId);
        if (pending.length >= 10) fail(429, 'You have 10 requests waiting. Wait for an answer first.');
        const row = await db.DriverRequest.create({
          company_id: companyId, company_name: driver.company_name || '', driver_id: driver.id, driver_name: sanitize(driver.full_name), driver_email: email,
          kind, start_date: start, end_date: end, note, status: 'pending',
          ...(swapWith ? { swap_with_driver_id: swapWith.id, swap_with_name: sanitize(swapWith.full_name) } : {}),
        });
        const when = start === end ? start : `${start} to ${end}`;
        await notify(base44, 'driver_request', 'dispatch', companyId, {
          title: `${kind === 'swap' ? 'Swap request' : 'Day-off request'} · ${sanitize(driver.full_name) || 'Driver'}`,
          body: kind === 'swap' ? `Swap ${when} with ${sanitize(swapWith.full_name)}${note ? `: ${note.slice(0, 120)}` : ''}` : `Off ${when}${note ? `: ${note.slice(0, 120)}` : ''}`,
          data: { type: 'driver_request', request_id: row.id },
        });
        return Response.json({ ok: true, request: requestSummary(row) });
      }

      case 'cancel_request': {
        const row = typeof body.request_id === 'string' ? await db.DriverRequest.get(body.request_id).catch(() => null) : null;
        if (!row || row.driver_id !== driver.id || row.company_id !== companyId) fail(404, 'Request not found');
        if (row.status !== 'pending') fail(409, 'This request has already been answered');
        const updated = await db.DriverRequest.update(row.id, { status: 'cancelled' });
        return Response.json({ ok: true, request: requestSummary({ ...row, ...updated }) });
      }

      // Expenses: fuel, tolls, parking… with a photo of the receipt. The office
      // approves or declines them (driverRequests decide_expense).
      case 'expenses': {
        const rows = (await db.DriverExpense.filter({ driver_id: driver.id }, '-created_date', 50)).filter((r) => r.company_id === companyId);
        return Response.json({ expenses: rows.map(expenseSummary) });
      }

      case 'add_expense': {
        const { expense, error } = cleanExpense(body, localDay(Date.now()));
        if (error) fail(400, error);
        const pending = (await db.DriverExpense.filter({ driver_id: driver.id, status: 'pending' }, '-created_date', 30)).filter((r) => r.company_id === companyId);
        if (pending.length >= 20) fail(429, 'You have 20 expenses waiting. Wait for the office first.');
        let receiptUri = '';
        if (body.receipt != null) {
          const p = body.receipt;
          if (!p || typeof p.data_base64 !== 'string' || !PHOTO_TYPES.includes(p.mime_type)) fail(400, 'The receipt must be a JPEG, PNG or WebP photo');
          if (p.data_base64.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4) fail(413, 'The receipt photo is too large');
          let bytes;
          try { bytes = base64ToBytes(p.data_base64); } catch { fail(400, 'The receipt photo could not be read'); }
          const ext = p.mime_type.split('/')[1].replace('jpeg', 'jpg');
          // Private: only the office can open it, through a short-lived link.
          const uploaded = await base44.asServiceRole.integrations.Core.UploadPrivateFile({ file: new File([bytes], `receipt-${Date.now()}.${ext}`, { type: p.mime_type }) });
          if (!uploaded?.file_uri) fail(502, 'The receipt photo could not be uploaded');
          receiptUri = uploaded.file_uri;
        }
        const { bus } = await pickBus(base44, driver, body.vehicle_id).catch(() => ({ bus: null }));
        const row = await db.DriverExpense.create({
          company_id: companyId, company_name: driver.company_name || '', driver_id: driver.id, driver_name: sanitize(driver.full_name), driver_email: email,
          vehicle_id: bus?.id || '', vehicle_name: bus?.name || '', ...expense, receipt_uri: receiptUri, status: 'pending',
        });
        await notify(base44, 'driver_expense', 'dispatch', companyId, {
          title: `Expense · ${sanitize(driver.full_name) || 'Driver'}`,
          body: `${expenseLabel(expense.kind)}: ${expense.currency} ${expense.amount.toFixed(2)}${expense.note ? ` (${expense.note.slice(0, 80)})` : ''}`,
          data: { type: 'driver_expense', expense_id: row.id },
        });
        return Response.json({ ok: true, expense: expenseSummary(row) });
      }

      case 'cancel_expense': {
        const row = typeof body.expense_id === 'string' ? await db.DriverExpense.get(body.expense_id).catch(() => null) : null;
        if (!row || row.driver_id !== driver.id || row.company_id !== companyId) fail(404, 'Expense not found');
        if (row.status !== 'pending') fail(409, 'The office has already answered this');
        const updated = await db.DriverExpense.update(row.id, { status: 'cancelled' });
        return Response.json({ ok: true, expense: expenseSummary({ ...row, ...updated }) });
      }

      case 'documents': {
        const rows = (await db.DriverDocument.filter({ driver_id: driver.id }, '-updated_date', 50))
          .filter((d) => d.company_id === companyId);
        const documents = [];
        for (const d of rows) {
          let url = '';
          if (d.file_uri) {
            try { url = (await base44.asServiceRole.integrations.Core.CreateFileSignedUrl({ file_uri: d.file_uri, expires_in: 120 }))?.signed_url || ''; }
            catch { url = ''; }
          }
          documents.push({ id: d.id, kind: d.kind || 'other', document_number: d.document_number || '', expiry_date: d.expiry_date || '', file_name: d.file_name || '', url });
        }
        return Response.json({ documents });
      }

      case 'register_push': {
        const token = body.token;
        if (typeof token !== 'string' || token.length < 20 || token.length > 4096) fail(400, 'Invalid notification token');
        // Only this person's own rows for this phone are touched.
        const mine = (await db.PushToken.filter({ token }, '-created_date', 10)).filter((row) => normEmail(row.email) === email);
        const data = { token, email: user.email, role: 'driver_phone', company_id: companyId, device_id: '' };
        if (mine[0]) await db.PushToken.update(mine[0].id, data);
        else await db.PushToken.create(data);
        return Response.json({ ok: true });
      }

      case 'unregister_push': {
        const token = body.token;
        if (typeof token !== 'string' || !token) fail(400, 'Invalid notification token');
        const rows = await db.PushToken.filter({ token, role: 'driver_phone' }, '-created_date', 5);
        for (const row of rows) if (normEmail(row.email) === email) await db.PushToken.delete(row.id).catch(() => {});
        return Response.json({ ok: true });
      }

      default:
        return Response.json({ error: 'Unknown action' }, { status: 400 });
    }
  } catch (error) {
    const status = error?.status && error.status >= 400 && error.status < 600 ? error.status : 500;
    return Response.json({ error: status === 500 ? 'Something went wrong. Try again.' : error.message }, { status });
  }
}