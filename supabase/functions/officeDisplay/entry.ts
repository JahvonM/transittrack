import { createClientFromRequest } from '../_shared/base44-compat.ts';
import { secrets } from '../_shared/base44-compat.ts';
import { forOperator, forOperatorId } from '../_shared/operators.ts';
import { cleanViews, countAd, publicAd, servingAds } from '../_shared/ads.ts';
import { reserveAttempt } from '../_shared/atomicOps.ts';
import { streamingConfig, supportIce, validateSupportSdp, supportNotice, publicSupport, supportBinding } from '../_shared/tabletStreaming.ts';
import { supportRequest, SUPPORT_MAX_MS } from '../_shared/tabletSupportPolicy.ts';
import { isMainAdmin, MAIN_ADMINS_ONLY } from '../_shared/mainAdmin.ts';
import { scheduleRows } from '../_shared/staffScheduleData.ts';
import {
  FEED_MS, LAYOUTS, REMOTE_COMMANDS, remoteCommand, stepLayout, MAX_CAMERAS, PAIRED_TTL_MS, PAIRING_TTL_MS, WINDOW_TTL_MS, BOARDING_LOOKBACK_MS,
  NOTES_MAX_PER_KIND, NOTE_KINDS, pokeChannel, NOTE_MAX, cameraCapable, cleanSettings, feedNotes, displaySettings, fail, feedOnBoard, feedExceptions, feedJobs, feedMaintenance,
  feedAlerts, feedBookings, feedTimeOff, feedStaff, feedShifts, feedTablets, feedVehicles, inScope, layoutsInUse, localDayStart, normalizeCode, pairingCode,
  publicDisplay, randomToken, sha256Hex, asleep, cleanMessage, ROTATABLE, feedPickups,
  feedCheckins, upcomingDates, feedExpiry, feedWeek, feedScoreboard, feedFuel, feedStock, feedBriefing, cleanFuel, cleanPartUse, lateJobs, queueKey, remoteKeys, overlayActive, overlayLines, OVERLAY_HOURS, remoteWaitMs, TV_BOARDS, TV_KEYS,
  cleanTvApps, cleanVideo, APP_ID,
} from '../_shared/officeDisplay.ts';

// Admin → Office displays, and the screens themselves (/display, /display/pair).
const DISPLAY_SETUP_ACTIONS = ['save', 'delete', 'revoke', 'pair_approve', 'remote_pair_approve', 'remote_revoke'];
//
//   Administrators: list, save, delete, blank, revoke, window_open,
//     window_renew, window_close, window_close_all, pair_approve,
//     camera_start, camera_stop.
//   A display, with its own display credential (never an administrator's
//     sign-in): feed, camera_status, camera_viewer, camera_answer, camera_end.
//   Anyone (a new screen): pair_start, pair_poll. Rate limited.
//   Anyone (a new wall iPad remote): remote_pair_start, remote_pair_poll.
//   The wall iPad remote (its own credential, one screen): wall_state, show,
//     command, blank, rotation, message, notes_add/update/delete.
//
// A display credential only ever reads that display's feed and watches camera
// views an administrator started for it. It is stored as a hash, ends when the
// administrator who issued it is no longer an administrator, and is cleared by
// close, revoke or delete. Rules for what a feed contains are in
// base44/shared/officeDisplay.ts.

const TOKEN = /^[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_DISPLAYS = 20;
const ONLINE_MS = 2 * 60_000;
const SEEN_WRITE_MS = 45_000;
const ADMIN_ACTIONS = ['list', 'save', 'delete', 'blank', 'revoke', 'window_open', 'window_renew', 'window_close', 'window_close_all', 'pair_approve', 'camera_start', 'camera_stop', 'show', 'command', 'rotation', 'message', 'video', 'notes_list', 'notes_add', 'notes_update', 'notes_delete', 'remote_pair_approve', 'remote_revoke',
  'drivers_message', 'job_assign', 'job_done', 'fuel_add', 'part_use', 'part_use_undo', 'tv_key', 'tv_overlay'];
// What the wall iPad remote may do, for its own screen only. No cameras, no settings.
const WALL_ACTIONS = ['wall_state', 'show', 'command', 'blank', 'rotation', 'message', 'video', 'notes_add', 'notes_update', 'notes_delete',
  'drivers_message', 'job_assign', 'job_done', 'fuel_add', 'part_use', 'part_use_undo', 'tv_key', 'tv_overlay'];
// A wall remote stays paired 90 days from its last use.
const WALL_TTL_MS = 90 * 24 * 60 * 60_000;
const DISPLAY_ACTIONS = ['feed', 'remote', 'tv_apps', 'camera_status', 'camera_viewer', 'camera_answer', 'camera_end'];
const PUBLIC_ACTIONS = ['pair_start', 'pair_poll', 'remote_pair_start', 'remote_pair_poll'];
const ENDED = ['ended', 'denied', 'failed', 'expired'];
const isEnded = (s: any) => !!s.ended_at || ENDED.includes(s.state);
const iso = (t: number) => new Date(t).toISOString();
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
const credentialHash = (token: string) => sha256Hex('office-display:' + token);
const wallHash = (token: string) => sha256Hex('office-wall-remote:' + token);
// Ends a screen's access with a reason the screen shows; the screen clears
// what it was showing.
const accessEnded = (message = 'This screen is no longer connected. Set it up again from Office displays.') =>
  Object.assign(new Error(message), { status: 401, code: 'access_ended' });

function clientAddress(req: Request) {
  const forwarded = req.headers.get('x-forwarded-for') || '';
  return (req.headers.get('cf-connecting-ip') || forwarded.split(',')[0] || 'unknown').trim().slice(0, 64);
}
const idOf = (v: unknown) => (typeof v === 'string' && ID.test(v) ? v : null);
const idList = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(idOf).filter(Boolean) as string[])] : []);
const same = (a: string[] = [], b: string[] = []) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

// Nudges the screens' live channels (pokeChannel) so they fetch their feed
// now. Best effort: a screen that misses it still checks every 15 s.
async function poke(displays: any[]) {
  const url = secrets.get('TT_ATOMIC_STORE_URL')?.trim().replace(/\/+$/, ''), key = secrets.get('TT_ATOMIC_SERVICE_ROLE_KEY')?.trim();
  if (!url?.startsWith('https://') || !key) return;
  const topics = [...new Set((await Promise.all(displays.flatMap((d) => [pokeChannel(d?.credential_hash), pokeChannel(d?.remote_credential_hash)]))).filter(Boolean))];
  if (!topics.length) return;
  await fetch(`${url}/realtime/v1/api/broadcast`, {
    method: 'POST',
    headers: { apikey: key, ...(key.startsWith('sb_secret_') ? {} : { Authorization: `Bearer ${key}` }), 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: topics.map((topic) => ({ topic, event: 'check', payload: {}, private: false })) }),
    signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(2500) : undefined,
  }).catch(() => {});
}
const NO_POKE = ['list', 'window_renew', 'notes_list', 'wall_state'];
// Picking something for the screen from the iPad also brings the McSween TV
// app back if someone left it for YouTube or another app.
const comeBack = (now: number) => ({ remote_command: { id: crypto.randomUUID(), name: 'front', at: new Date(now).toISOString() } });

export default async function (req: Request) {
  // Screens an administrator's request changed: poked once it's done.
  const touched: any[] = [];
  try {
    if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
    if (Number(req.headers.get('Content-Length') || 0) > 80_000) return json({ error: 'Request too large' }, 413);
    const raw = await req.text();
    if (raw.length > 80_000) return json({ error: 'Request too large' }, 413);
    let body: any;
    try { body = JSON.parse(raw); } catch { return json({ error: 'Invalid request' }, 400); }
    const action = body?.action;
    if (![...ADMIN_ACTIONS, ...DISPLAY_ACTIONS, ...PUBLIC_ACTIONS, ...WALL_ACTIONS].includes(action)) return json({ error: 'Invalid request' }, 400);
    const base44 = createClientFromRequest(req), db = base44.asServiceRole.entities;
    const now = Date.now();

    const audit = (actor: any, summary: string, recordId: string, entity = 'OfficeDisplay') => db.AuditLog.create({
      actor_role: actor?.role === 'admin' ? 'admin' : 'display', actor_email: actor?.email || '', actor_name: actor?.full_name || actor?.name || '',
      action: 'update', entity, record_id: recordId, page: '/admin/office-displays', summary: String(summary).slice(0, 300),
    }).catch(() => {});

    // Camera views, ended the same way Admin → Fleet ends its own
    // (tabletSupport): the tablet sees the session end on its next check.
    const finish = async (s: any, state: string, actor: any, why: string) => {
      if (isEnded(s)) return;
      await db.TabletSupportSession.update(s.id, { state, ended_at: iso(Date.now()), offer_sdp: '', answer_sdp: '', failure_code: null });
      await audit(actor, `Office display camera view ${state} (${why}) · session ${s.id}`, s.device_id, 'KioskDevice');
    };
    const stopCameras = async (d: any, actor: any, why: string) => {
      for (const c of d.camera_sessions || []) {
        const s = await db.TabletSupportSession.get(c.session_id).catch(() => null);
        if (s && s.display_id === d.id) await finish(s, 'ended', actor, why).catch(() => {});
      }
      if ((d.camera_sessions || []).length) await db.OfficeDisplay.update(d.id, { camera_sessions: [] });
      d.camera_sessions = [];
    };
    const clearCredential = async (d: any, extra: any = {}) => {
      await db.OfficeDisplay.update(d.id, { credential_hash: null, credential_expires_at: null, credential_issued_by: null, ...extra });
    };

    // ---------------------------------------------------------------- public
    // A wall iPad remote pairs the same way, with its own code space: a
    // screen's code never pairs a remote, or the other way round.
    const wallPair = action.startsWith('remote_pair_');
    const P = wallPair ? 'remote' : 'display';
    if (action === 'pair_start' || action === 'remote_pair_start') {
      const ip = await sha256Hex('display-pair-ip:' + clientAddress(req));
      if (!(await reserveAttempt(base44, 'display-pair-ip:' + ip, 10, 3600_000)) || !(await reserveAttempt(base44, 'display-pair-all', 200, 3600_000))) {
        return json({ error: 'Too many pairing codes from this network. Try again in an hour.' }, 429);
      }
      const code = pairingCode(), poll = randomToken();
      const expires = iso(now + PAIRING_TTL_MS);
      await db.OfficeDisplayPairing.create({ code_hash: await sha256Hex(P + '-code:' + code), poll_hash: await sha256Hex(P + '-poll:' + poll), expires_at: expires });
      // Tidy a few old codes; nothing depends on it.
      db.OfficeDisplayPairing.filter({ expires_at: { $lt: iso(now - 86_400_000) } }, 'expires_at', 20)
        .then((rows: any[]) => Promise.all(rows.map((r) => db.OfficeDisplayPairing.delete(r.id)))).catch(() => {});
      return json({ code, poll_secret: poll, expires_at: expires });
    }
    if (action === 'pair_poll' || action === 'remote_pair_poll') {
      if (!TOKEN.test(body.poll_secret || '')) return json({ error: 'This code has expired. Get a new one.', code: 'expired' }, 410);
      const pollHash = await sha256Hex(P + '-poll:' + body.poll_secret);
      const ip = await sha256Hex('display-poll-ip:' + clientAddress(req));
      if (!(await reserveAttempt(base44, 'display-poll-ip:' + ip, 600, PAIRING_TTL_MS)) || !(await reserveAttempt(base44, 'display-poll:' + pollHash, 200, PAIRING_TTL_MS))) {
        return json({ error: 'Checking too often. Wait a moment.' }, 429);
      }
      const [p] = await db.OfficeDisplayPairing.filter({ poll_hash: pollHash }, '-created_date', 1);
      if (!p || p.used_at) return json({ error: 'This code has already been used or has expired. Get a new one.', code: 'expired' }, 410);
      if (!p.approved_display_id) {
        if (!(Date.parse(p.expires_at) > now)) return json({ error: 'This code has expired. Get a new one.', code: 'expired' }, 410);
        return json({ status: 'waiting', expires_at: p.expires_at });
      }
      // Approved: hand over a credential once. Approval must have been in time
      // and the screen must collect it within a few minutes.
      if (!(Date.parse(p.approved_at) <= Date.parse(p.expires_at)) || now - Date.parse(p.approved_at) > 5 * 60_000) {
        return json({ error: 'This code has expired. Get a new one.', code: 'expired' }, 410);
      }
      const d = await db.OfficeDisplay.get(p.approved_display_id).catch(() => null);
      const approver = p.approved_by ? await db.User.get(p.approved_by).catch(() => null) : null;
      await db.OfficeDisplayPairing.update(p.id, { used_at: iso(now) });
      if (wallPair) {
        if (!d || d.status === 'revoked' || approver?.role !== 'admin') return json({ error: 'Pairing was cancelled. Get a new code.', code: 'expired' }, 410);
        const token = randomToken();
        // One wall remote per screen: a new one replaces the old.
        await db.OfficeDisplay.update(d.id, {
          remote_credential_hash: await wallHash(token), remote_credential_expires_at: iso(now + WALL_TTL_MS), remote_issued_by: approver.id,
          remote_paired_at: iso(now), remote_last_seen_at: iso(now),
        });
        await audit(approver, `Wall remote connected · ${d.name}`, d.id);
        return json({ status: 'paired', remote_token: token, display_name: d.name });
      }
      if (!d || d.kind !== 'paired' || d.status === 'revoked' || approver?.role !== 'admin') return json({ error: 'Pairing was cancelled. Get a new code.', code: 'expired' }, 410);
      const token = randomToken();
      // A newer token replaces an older one, so only one screen holds it.
      await db.OfficeDisplay.update(d.id, {
        credential_hash: await credentialHash(token), credential_expires_at: iso(now + PAIRED_TTL_MS), credential_issued_by: approver.id,
        paired_at: iso(now), last_seen_at: iso(now), camera_sessions: [],
      });
      await audit(approver, `Paired screen connected · ${d.name}`, d.id);
      return json({ status: 'paired', display_token: token, display: displaySettings(d), access_until: iso(now + PAIRED_TTL_MS) });
    }

    // --------------------------------------------------------------- display
    if (DISPLAY_ACTIONS.includes(action)) {
      if (!TOKEN.test(body.display_token || '')) throw accessEnded();
      const [d] = await db.OfficeDisplay.filter({ credential_hash: await credentialHash(body.display_token) }, '-updated_date', 1);
      if (!d) {
        const ip = await sha256Hex('display-bad:' + clientAddress(req));
        if (!(await reserveAttempt(base44, 'display-bad:' + ip, 60, 600_000))) return json({ error: 'Too many attempts. Wait a few minutes.' }, 429);
        throw accessEnded();
      }
      const issuer = d.credential_issued_by ? await db.User.get(d.credential_issued_by).catch(() => null) : null;
      if (d.status === 'revoked' || !(Date.parse(d.credential_expires_at) > now) || issuer?.role !== 'admin') {
        await stopCameras(d, null, 'display access ended').catch(() => {});
        await clearCredential(d).catch(() => {});
        throw accessEnded(d.kind === 'window' ? 'This display window was closed from the main app. Open it again from Office displays.' : undefined);
      }
      if (!(await reserveAttempt(base44, 'display-calls:' + d.id, 40, 60_000))) return json({ error: 'Updating too often. Wait a moment.' }, 429);
      const actor = { role: 'display', email: '', full_name: 'Office display: ' + d.name };

      // A display's camera view, checked again on every call: still its own,
      // in time, started by someone who is still an administrator, on a
      // tablet that is still active and still in this display's buses.
      const cameraCheck = async (sessionId: unknown) => {
        const id = idOf(sessionId);
        if (!id || !(d.camera_sessions || []).some((c: any) => c.session_id === id)) return { ended: true, s: null };
        const s = await db.TabletSupportSession.get(id).catch(() => null);
        if (!s || s.display_id !== d.id) return { ended: true, s: null };
        if (isEnded(s)) return { ended: true, s };
        if (!(Date.parse(s.expires_at) > Date.now())) { await finish(s, 'expired', actor, 'display stopped polling'); return { ended: true, s: { ...s, state: 'expired', ended_at: iso(Date.now()) } }; }
        const config = streamingConfig();
        const dev = await db.KioskDevice.get(s.device_id).catch(() => null);
        const requester = await db.User.get(s.requested_by).catch(() => null);
        if (!config || s.transport !== 'webrtc' || requester?.role !== 'admin' || !cameraCapable(dev) || !supportBinding(s, dev)
          || d.blanked || d.layout !== 'cameras' || !inScope(d, dev.company_id) || ((d.vehicle_ids || []).length && !(d.vehicle_ids || []).includes(dev.vehicle_id))) {
          await finish(s, 'ended', actor, 'authorization changed');
          return { ended: true, s: { ...s, state: 'ended', ended_at: iso(Date.now()) } };
        }
        // The lease follows the display: while this paired display keeps polling and everything above
        // still checks out, the view continues. If the display goes away, the lease lapses in minutes.
        if (['connecting', 'active'].includes(s.state) && Date.parse(s.expires_at) - Date.now() < SUPPORT_MAX_MS / 2) {
          const expires_at = iso(Date.now() + SUPPORT_MAX_MS);
          await db.TabletSupportSession.update(s.id, { expires_at });
          s.expires_at = expires_at;
        }
        return { ended: false, s, config };
      };
      const cameraView = (s: any, deviceId: string) => ({
        session_id: s?.id || null, device_id: deviceId, state: s ? publicSupport(s).state : 'ended', expires_at: s?.expires_at || null,
        offer_ready: !!s?.offer_sdp && !isEnded(s), answered: !!s?.answer_sdp,
      });

      if (action === 'feed') {
        if (now - (Date.parse(d.last_seen_at) || 0) > SEEN_WRITE_MS) await db.OfficeDisplay.update(d.id, { last_seen_at: iso(now) }).catch(() => {});
        // A paired screen keeps itself signed in: once less than half of its 30 days
        // is left, each update that passes the checks above renews the full 30.
        // Revoking, an admin losing their role, or a closed window still ends it.
        let accessUntil = d.credential_expires_at;
        if (d.kind === 'paired' && Date.parse(accessUntil) - now < PAIRED_TTL_MS / 2) {
          accessUntil = iso(now + PAIRED_TTL_MS);
          await db.OfficeDisplay.update(d.id, { credential_expires_at: accessUntil }).catch(() => { accessUntil = d.credential_expires_at; });
        }
        const head = { display: displaySettings(d), access_until: accessUntil, generated_at: iso(now), next_feed_ms: FEED_MS, poke_channel: await pokeChannel(d.credential_hash) };
        if (d.blanked) {
          if ((d.camera_sessions || []).length) await stopCameras(d, actor, 'screen blanked');
          return json({ ...head, blanked: true });
        }
        // Outside office hours: nothing but when it comes back.
        const sleeping = asleep(d, now);
        if (sleeping) {
          if ((d.camera_sessions || []).length) await stopCameras(d, actor, 'outside office hours');
          return json({ ...head, blanked: true, asleep: sleeping });
        }
        if (d.layout !== 'cameras' && (d.camera_sessions || []).length) await stopCameras(d, actor, 'layout changed');
        const use = layoutsInUse(d, now);
        const needs = (...l: string[]) => l.some((x) => use.has(x));
        const alertsOn = d.show_alerts !== false;
        const companyIds = d.company_ids || [];
        const inCompanies = { company_id: { $in: companyIds } };
        const unavailable: string[] = [];
        // One source failing marks that part unavailable; the rest still shows.
        const source = async (name: string, wanted: boolean, run: () => Promise<any[]>) => {
          if (!wanted) return [];
          try { const rows = await run(); return Array.isArray(rows) ? rows : []; } catch { unavailable.push(name); return []; }
        };
        const from = localDayStart(now);
        // Only the display's own operator's records (shared/operators.ts).
        const fdb = forOperatorId(db, typeof d.operator_id === 'string' ? d.operator_id : '');
        const local = new Date(now + 4 * 3600_000 * -1);
        const monthStart = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) + 4 * 3600_000;
        const [companies, vehicles, kiosks, checkIns, shifts, todays, underWay, exceptions, faults, schedules, inspections, requests, noteRows,
          driverRows, weekTrips, monthTrips, docRows, eventRows, holidayRows, fuelRows, timeOffRows, stockRows, todoRows] = await Promise.all([
          Promise.all(companyIds.map((id: string) => fdb.Company.get(id).catch(() => null))),
          source('vehicles', true, () => fdb.Vehicle.filter(inCompanies, 'name', 200)),
          source('tablets', needs('fleet', 'cameras', 'drivers'), () => fdb.KioskDevice.filter({ ...inCompanies, status: 'active' }, '-last_seen', 300)),
          source('boardings', needs('fleet', 'drivers'), () => fdb.StaffCheckIn.filter({ ...inCompanies, created_date: { $gte: iso(now - BOARDING_LOOKBACK_MS) } }, '-created_date', 5000)),
          source('shifts', needs('fleet', 'dispatch', 'drivers', 'report', 'checkins', 'briefing'), () => fdb.DriverShift.filter(inCompanies, '-started_at', 150)),
          source('jobs', alertsOn || needs('fleet', 'dispatch', 'calendar', 'clock', 'drivers', 'report', 'pickups', 'flights', 'checkins', 'briefing'), () => fdb.Trip.filter({ ...inCompanies, scheduled_time: { $gte: iso(from), $lt: iso(from + 86_400_000) } }, 'scheduled_time', 300)),
          source('jobs', needs('fleet', 'dispatch', 'calendar', 'clock', 'drivers', 'report', 'pickups', 'flights'), () => fdb.Trip.filter({ ...inCompanies, status: { $in: ['on_the_way', 'arrived'] } }, '-scheduled_time', 100)),
          source('exceptions', needs('dispatch', 'report'), () => fdb.RideException.filter({ ...inCompanies, at: { $gte: iso(from) } }, '-at', 100)),
          source('faults', needs('maintenance'), () => fdb.Fault.filter({ ...inCompanies, status: { $in: ['open', 'in_progress'] } }, '-created_date', 200)),
          source('maintenance', alertsOn || needs('maintenance', 'expiry', 'week', 'briefing'), () => fdb.MaintenanceSchedule.filter({ ...inCompanies, status: { $in: ['due', 'overdue'] } }, '-updated_date', 200)),
          source('inspections', alertsOn || needs('maintenance', 'expiry', 'briefing'), () => fdb.Inspection.filter({ ...inCompanies, status: 'failed' }, '-date', 100)),
          source('bookings', alertsOn || needs('bookings'), () => fdb.BookingRequest.filter({ ...inCompanies, status: 'new' }, 'requested_time', 60)),
          source('notes', needs('notes', 'todo'), () => fdb.OfficeNote.filter({ kind: d.layout === 'todo' ? 'todo' : 'note' }, '-created_date', NOTES_MAX_PER_KIND)),
          source('drivers', needs('checkins', 'briefing'), () => fdb.Driver.filter(inCompanies, 'full_name', 300)),
          source('week', needs('week'), () => fdb.Trip.filter({ ...inCompanies, scheduled_time: { $gte: iso(from), $lt: iso(from + 7 * 86_400_000) } }, 'scheduled_time', 600)),
          source('month', needs('scoreboard'), () => fdb.Trip.filter({ ...inCompanies, scheduled_time: { $gte: iso(monthStart), $lt: iso(from + 86_400_000) } }, 'scheduled_time', 3000)),
          source('documents', needs('expiry', 'week', 'briefing'), () => fdb.DriverDocument.filter(inCompanies, 'expiry_date', 500)),
          source('dates', needs('notices', 'week', 'briefing'), () => fdb.OfficeNote.filter({ kind: 'event' }, 'date', 300)),
          source('dates', needs('notices', 'week', 'briefing'), () => fdb.ScheduleHoliday.filter({ ...inCompanies, date: { $gte: new Date(from).toISOString().slice(0, 10) } }, 'date', 100)),
          source('fuel', needs('fuel'), () => fdb.FuelEntry.filter({ ...inCompanies, filled_at: { $gte: iso(now - 31 * 86_400_000) } }, 'filled_at', 1500)),
          source('timeoff', needs('timeoff'), () => fdb.DriverRequest.filter({ ...inCompanies, status: 'approved' }, '-start_date', 300)),
          source('stock', needs('stock'), () => fdb.Part.filter({}, 'part_name', 1500)),
          source('notes', needs('briefing'), () => fdb.OfficeNote.filter({ kind: 'todo', done: false }, '-created_date', NOTES_MAX_PER_KIND)),
        ]);
        const trips = [...new Map([...todays, ...underWay].map((t: any) => [t.id, t])).values()];
        const out: any = {
          ...head, blanked: false, unavailable: [...new Set(unavailable)],
          companies: companies.filter(Boolean).map((c: any) => ({ id: c.id, name: c.name || '', logo_url: /^https:\/\//.test(c.logo_url || '') ? c.logo_url : '' })),
          vehicles: feedVehicles(d, vehicles),
        };
        if (needs('fleet', 'cameras', 'drivers')) out.tablets = feedTablets(d, kiosks);
        if (needs('fleet', 'drivers')) out.on_board = feedOnBoard(d, checkIns, now);
        const jobList = feedJobs(d, trips, now);
        const bookingList = feedBookings(d, requests, now);
        if (needs('fleet', 'dispatch', 'calendar', 'clock', 'drivers', 'report', 'pickups', 'flights')) { out.shifts = feedShifts(d, shifts); out.jobs = jobList; }
        out.alerts = feedAlerts(d, { vehicles: out.vehicles, jobs: jobList, bookings: bookingList, schedules, inspections }, now);
        // The TV app's small check while it floats alerts over another app.
        if (body.overlay === true) return json({ overlay: overlayLines(out.alerts) });
        let staffToday: any = null;
        if (needs('staff', 'pickups')) {
          try {
            const rows = await Promise.all(companyIds.map(async (id: string) => ({ company_id: id, company_name: companies.find((c: any) => c?.id === id)?.name || '', ...(await scheduleRows(fdb, id)) })));
            staffToday = feedStaff(d, rows, vehicles, now);
          } catch { unavailable.push('staff'); }
          if (needs('staff') && staffToday) out.staff = staffToday;
        }
        if (needs('pickups')) out.pickups = feedPickups(d, jobList, staffToday, now);
        // Office tools: check-ins, dates, documents and services due, the week,
        // the month's scoreboard, fuel and the morning briefing.
        const checkins = needs('checkins', 'briefing') ? feedCheckins(d, { drivers: driverRows, shifts, trips: todays, vehicles }, now) : null;
        const dates = needs('notices', 'week', 'briefing') ? upcomingDates({ events: eventRows, holidays: holidayRows }, now, 30) : [];
        const expiry = needs('expiry', 'week', 'briefing') ? feedExpiry(d, { docs: docRows, schedules, inspections }, now) : null;
        if (needs('checkins')) out.checkins = checkins;
        if (needs('notices')) out.dates = dates;
        if (needs('expiry')) out.expiry = expiry;
        if (needs('week')) out.week = feedWeek(d, { trips: weekTrips, dates, docs: docRows, schedules }, now);
        if (needs('scoreboard')) out.scoreboard = feedScoreboard(d, monthTrips, now);
        if (needs('timeoff')) out.timeoff = feedTimeOff(d, timeOffRows, now);
        if (needs('fuel')) out.fuel = feedFuel(d, { entries: fuelRows, vehicles }, now);
        if (needs('stock')) out.stock = feedStock(d, stockRows);
        if (needs('briefing')) out.briefing = feedBriefing({ jobs: jobList, checkins, alerts: out.alerts, dates, expiry, todos: todoRows.length }, now);
        out.unavailable = [...new Set(unavailable)];
        if (needs('notes', 'todo')) out.notes = feedNotes(noteRows);
        if (needs('bookings')) out.bookings = bookingList;
        if (needs('dispatch', 'report')) out.exceptions = feedExceptions(d, exceptions, now);
        if (needs('maintenance')) out.maintenance = feedMaintenance(d, { faults, schedules, inspections, vehicles }, now);
        // McSween Transport's ads for office TVs, for this screen's companies
        // (docs/ads.md). The screen says how many times it showed each since
        // its last update. Ads never stop the rest from showing.
        try {
          const serving = servingAds(await db.Advertisement.filter({ active: true }, 'order', 500), { place: 'office_tv', companyIds });
          const shown = cleanViews(body?.ad_views, new Set(serving.map((a: any) => a.id)));
          await Promise.all(shown.map(([id, n]) => countAd(base44.asServiceRole, id, 'office_tv', n, 0)));
          out.ads = serving.map((a: any) => publicAd(a, 'office_tv'));
        } catch { out.ads = []; }
        if (d.layout === 'cameras') {
          const views = [];
          for (const c of d.camera_sessions || []) { const r = await cameraCheck(c.session_id); views.push(cameraView(r.s, c.device_id)); }
          out.cameras = views;
          out.camera_choices = (d.camera_device_ids || []).length;
        }
        return json(out);
      }
      // The McSween TV app checks this small call in the background, so the
      // iPad's "Show on TV" can bring it back to the front (src/tv in android/).
      if (action === 'remote') return json({ command: remoteCommand(d, now), keys: remoteKeys(d, body.after_key, now), blanked: !!d.blanked, overlay: overlayActive(d, now), next_remote_ms: remoteWaitMs(d, now) });
      // The McSween TV app says which apps the TV has (package and name), so
      // the iPad can offer "Open YouTube". Written only when the list changes.
      if (action === 'tv_apps') {
        const apps = cleanTvApps(body.apps);
        if (JSON.stringify(apps) !== JSON.stringify(cleanTvApps(d.tv_apps))) {
          await db.OfficeDisplay.update(d.id, { tv_apps: apps });
          touched.push({ ...d, credential_hash: null });
        }
        return json({ ok: true, apps: apps.length });
      }
      if (action === 'camera_status') {
        const views = [];
        for (const c of d.camera_sessions || []) { const r = await cameraCheck(c.session_id); views.push(cameraView(r.s, c.device_id)); }
        return json({ cameras: views });
      }
      if (action === 'camera_end') {
        const ids = body.session_id ? [idOf(body.session_id)] : (d.camera_sessions || []).map((c: any) => c.session_id);
        for (const id of ids) {
          if (!id || !(d.camera_sessions || []).some((c: any) => c.session_id === id)) continue;
          const s = await db.TabletSupportSession.get(id).catch(() => null);
          if (s && s.display_id === d.id) await finish(s, 'ended', actor, body.reason === 'closed' ? 'display closed' : 'stopped on the display');
        }
        return json({ ok: true });
      }
      const r: any = await cameraCheck(body.session_id);
      if (r.ended) return json({ error: 'Viewing session ended', code: 'ended' }, 410);
      const s = r.s;
      if (action === 'camera_viewer') {
        // One connection per session: a reload or reconnect never picks a
        // camera view back up. An administrator starts a new one.
        if (s.answer_sdp) {
          await finish(s, 'ended', actor, 'display reconnected');
          return json({ error: 'Viewing session ended', code: 'ended' }, 410);
        }
        if (!s.offer_sdp || !['connecting', 'active'].includes(s.state)) return json({ error: 'Waiting for the tablet', code: 'waiting' }, 409);
        await audit(actor, `Office display camera viewer authorized · ${d.name} · session ${s.id}`, s.device_id, 'KioskDevice');
        return json({ id: s.id, sdp: s.offer_sdp, ...await supportIce(r.config, s, 'display') });
      }
      if (action === 'camera_answer') {
        if (!s.offer_sdp || s.state !== 'connecting') return json({ error: 'Waiting for the tablet', code: 'waiting' }, 409);
        const sdp = validateSupportSdp(body.sdp, 'answer');
        if (s.answer_sdp && s.answer_sdp !== sdp) return json({ error: 'Viewing session ended', code: 'ended' }, 410);
        if (!s.answer_sdp) { await audit(actor, `Office display camera answer · ${d.name} · session ${s.id}`, s.device_id, 'KioskDevice'); await db.TabletSupportSession.update(s.id, { answer_sdp: sdp }); }
        return json({ ok: true });
      }
      return json({ error: 'Invalid request' }, 400);
    }

    // ------------------------------------------------------ wall iPad remote
    // Its own credential, for one screen. It runs the same steps as an
    // administrator's iPad below, but only WALL_ACTIONS and only that screen.
    let admin: any, adb: any, wall: any = null;
    if (body.remote_token !== undefined) {
      if (!WALL_ACTIONS.includes(action)) return json({ error: 'The wall remote can only control its own screen.' }, 403);
      const ended = () => json({ error: 'This iPad is no longer the TV remote. Pair it again from Office displays.', code: 'access_ended' }, 401);
      if (!TOKEN.test(body.remote_token || '')) return ended();
      const [d] = await db.OfficeDisplay.filter({ remote_credential_hash: await wallHash(body.remote_token) }, '-updated_date', 1);
      if (!d) {
        const ip = await sha256Hex('display-bad:' + clientAddress(req));
        if (!(await reserveAttempt(base44, 'display-bad:' + ip, 60, 600_000))) return json({ error: 'Too many attempts. Wait a few minutes.' }, 429);
        return ended();
      }
      const issuer = d.remote_issued_by ? await db.User.get(d.remote_issued_by).catch(() => null) : null;
      if (d.status === 'revoked' || !(Date.parse(d.remote_credential_expires_at) > now) || issuer?.role !== 'admin') {
        await db.OfficeDisplay.update(d.id, { remote_credential_hash: null, remote_credential_expires_at: null }).catch(() => {});
        return ended();
      }
      if (!(await reserveAttempt(base44, 'display-wall:' + d.id, 90, 60_000))) return json({ error: 'Too many taps at once. Wait a moment.' }, 429);
      // Seen now; its pairing runs on from its last use.
      if (now - (Date.parse(d.remote_last_seen_at) || 0) > SEEN_WRITE_MS) {
        await db.OfficeDisplay.update(d.id, { remote_last_seen_at: iso(now), remote_credential_expires_at: iso(now + WALL_TTL_MS) }).catch(() => {});
      }
      wall = d;
      admin = { id: '', role: 'wall_remote', email: '', full_name: 'Wall remote' };
      adb = forOperatorId(db, typeof d.operator_id === 'string' ? d.operator_id : '');
      body.display_id = d.id;
    } else {
      // ---------------------------------------------------------- administrator
      admin = await base44.auth.me().catch(() => null);
      if (!admin?.id) return json({ error: 'Sign in required' }, 401);
      if (admin.role !== 'admin') return json({ error: 'Administrators only' }, 403);
      if (action === 'wall_state') return json({ error: 'Invalid request' }, 400);
      // Setting displays up (add, change, pair, revoke, delete) is a main admin's
      // (shared/mainAdmin.ts). Every admin still opens, blanks and closes them and
      // starts their cameras, so the office screens keep running.
      if (DISPLAY_SETUP_ACTIONS.includes(action) && !isMainAdmin(admin)) return json({ error: MAIN_ADMINS_ONLY }, 403);
      if (!(await reserveAttempt(base44, 'display-admin:' + admin.id, 120, 60_000))) return json({ error: 'Too many changes at once. Wait a moment.' }, 429);
      // Their own operator's displays, companies and buses (shared/operators.ts).
      adb = forOperator(db, admin);
    }
    const load = async (id: unknown) => {
      const key = idOf(id);
      const d = key && (!wall || key === wall.id) ? await adb.OfficeDisplay.get(key).catch(() => null) : null;
      if (!d) fail(404, 'That display was not found');
      if (!NO_POKE.includes(action)) touched.push(d);
      return d;
    };
    const view = async (d: any) => {
      const cams = [];
      for (const c of d.camera_sessions || []) {
        const s = await adb.TabletSupportSession.get(c.session_id).catch(() => null);
        const expired = s && !isEnded(s) && !(Date.parse(s.expires_at) > now);
        cams.push({ session_id: c.session_id, device_id: c.device_id, state: !s ? 'ended' : expired ? 'expired' : publicSupport(s).state, expires_at: s?.expires_at || null });
      }
      const p = publicDisplay(d, now);
      return { ...p, online: p.connected && now - (Date.parse(d.last_seen_at) || 0) <= ONLINE_MS, cameras: cams };
    };

    if (action === 'list') {
      const [displays, companies] = await Promise.all([adb.OfficeDisplay.list('name', MAX_DISPLAYS + 5), adb.Company.list('name', 500)]);
      const companyIds = companies.map((c: any) => c.id);
      const [vehicles, kiosks] = await Promise.all([
        companyIds.length ? adb.Vehicle.filter({ company_id: { $in: companyIds } }, 'name', 500) : [],
        companyIds.length ? adb.KioskDevice.filter({ company_id: { $in: companyIds }, kiosk_type: 'driver', status: 'active' }, '-last_seen', 300) : [],
      ]);
      const vehicleName = new Map(vehicles.map((v: any) => [v.id, v.name || 'Bus']));
      return json({
        displays: await Promise.all(displays.map(view)),
        companies: companies.map((c: any) => ({ id: c.id, name: c.name || 'Company' })),
        vehicles: vehicles.map((v: any) => ({ id: v.id, name: v.name || 'Bus', plate_number: v.plate_number || '', company_id: v.company_id })),
        cameras: kiosks.filter(cameraCapable).filter((k: any) => k.vehicle_id).map((k: any) => ({ id: k.id, vehicle_id: k.vehicle_id, vehicle_name: vehicleName.get(k.vehicle_id) || k.vehicle_name || 'Bus', label: k.label || 'Driver tablet', company_id: k.company_id })),
        streaming: !!streamingConfig(),
        limits: { window_ttl_ms: WINDOW_TTL_MS, paired_ttl_ms: PAIRED_TTL_MS, camera_ms: 0 /* no fixed limit: the lease follows the display */, max_cameras: MAX_CAMERAS, max_displays: MAX_DISPLAYS },
      });
    }

    if (action === 'save') {
      const existing = body.display_id ? await load(body.display_id) : null;
      if (!existing && (await adb.OfficeDisplay.list('-created_date', MAX_DISPLAYS + 1)).length >= MAX_DISPLAYS) fail(409, `Up to ${MAX_DISPLAYS} displays`);
      const companies = await adb.Company.list('name', 500);
      const wantedCompanies = idList(body.settings?.company_ids);
      const vehicles = wantedCompanies.length ? await adb.Vehicle.filter({ company_id: { $in: wantedCompanies } }, 'name', 500) : [];
      const clean: any = cleanSettings(body.settings, { companies, vehicles, creating: !existing });
      // Cameras chosen for the Cameras + map layout: driver tablets in scope.
      if (clean.camera_device_ids.length) {
        const kiosks = await adb.KioskDevice.filter({ company_id: { $in: clean.company_ids }, kiosk_type: 'driver' }, '-last_seen', 300);
        clean.camera_device_ids = clean.camera_device_ids.filter((id: string) => {
          const k = kiosks.find((x: any) => x.id === id);
          return k && !k.personal && k.vehicle_id && (!clean.vehicle_ids.length || clean.vehicle_ids.includes(k.vehicle_id));
        });
      }
      if (existing) {
        // Changing what a screen may see ends its camera views; an
        // administrator starts them again on purpose.
        const scopeChanged = existing.layout !== clean.layout || !same(existing.company_ids, clean.company_ids) || !same(existing.vehicle_ids, clean.vehicle_ids) || !same(existing.camera_device_ids, clean.camera_device_ids);
        if (scopeChanged && (existing.camera_sessions || []).length) await stopCameras(existing, admin, 'display settings changed');
        const saved = await adb.OfficeDisplay.update(existing.id, clean);
        await audit(admin, `Office display changed · ${clean.name}`, existing.id);
        return json({ display: await view({ ...existing, ...clean, ...(saved || {}), camera_sessions: existing.camera_sessions }) });
      }
      const created = await adb.OfficeDisplay.create({ ...clean, status: 'active', blanked: false, camera_sessions: [] });
      await audit(admin, `Office display added · ${clean.name} (${clean.kind === 'window' ? 'monitor on this computer' : 'paired screen'})`, created.id);
      return json({ display: await view(created) });
    }

    if (action === 'window_close_all') {
      // Signing out of the desktop app: the display windows it opened lose
      // access now rather than when their two hours run out.
      const open = await adb.OfficeDisplay.filter({ kind: 'window', credential_issued_by: admin.id }, 'name', MAX_DISPLAYS + 5);
      for (const w of open) { await stopCameras(w, admin, 'signed out'); await clearCredential(w); }
      if (open.length) await audit(admin, `Office display windows closed on sign-out (${open.length})`, open[0].id);
      return json({ ok: true, closed: open.length });
    }
    // The iPad's notes and to-do list (no display needed): shown on any screen
    // set to Notes or To-do.
    if (action.startsWith('notes_')) {
      const kindOf = (v: unknown) => (NOTE_KINDS.includes(v as string) ? (v as string) : null);
      if (action === 'notes_list') {
        const rows = await adb.OfficeNote.list('-created_date', NOTES_MAX_PER_KIND * 3 + 10);
        return json({ notes: feedNotes(rows) });
      }
      if (action === 'notes_add') {
        touched.push(...(await adb.OfficeDisplay.list('name', MAX_DISPLAYS + 5)));
        const kind = kindOf(body.kind);
        const t = String(body.text ?? '').replace(/[\u0000-\u001F\u007F<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX);
        if (!kind) fail(400, 'Choose note, to-do or date.');
        if (!t) fail(400, 'Type or say something first.');
        // A date (birthday, notice): the day it falls on, and whether it comes round every year.
        const date = kind === 'event' ? String(body.date || '') : '';
        if (kind === 'event' && !(/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date + 'T12:00:00Z')))) fail(400, 'Choose the date.');
        const existing = await adb.OfficeNote.filter({ kind }, '-created_date', NOTES_MAX_PER_KIND + 1);
        if (existing.length >= NOTES_MAX_PER_KIND) fail(409, `Up to ${NOTES_MAX_PER_KIND} ${kind === 'todo' ? 'to-do items' : kind === 'event' ? 'dates' : 'notes'}. Delete some first.`);
        const created = await adb.OfficeNote.create({
          kind, text: t, done: false, created_by_name: String(admin.full_name || admin.display_name || '').slice(0, 60),
          ...(kind === 'event' ? { date, repeat_yearly: body.repeat_yearly === true } : {}),
        });
        return json({ note: feedNotes([created])[0] });
      }
      // Any screen may be showing Notes or To-do.
      touched.push(...(await adb.OfficeDisplay.list('name', MAX_DISPLAYS + 5)));
      const noteId = idOf(body.note_id);
      const note = noteId ? await adb.OfficeNote.get(noteId).catch(() => null) : null;
      if (!note) fail(404, 'That item was not found.');
      if (action === 'notes_update') {
        const patch: any = {};
        if (typeof body.done === 'boolean' && note.kind === 'todo') { patch.done = body.done; patch.done_at = body.done ? iso(now) : null; }
        if (typeof body.text === 'string') {
          const t = body.text.replace(/[\u0000-\u001F\u007F<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX);
          if (!t) fail(400, 'Type something first.');
          patch.text = t;
        }
        const saved = await adb.OfficeNote.update(note.id, patch);
        return json({ note: feedNotes([{ ...note, ...patch, ...(saved || {}) }])[0] });
      }
      if (action === 'notes_delete') { await adb.OfficeNote.delete(note.id); return json({ ok: true }); }
    }
    const d = await load(body.display_id);
    if (action === 'wall_state') {
      // Everything the wall iPad shows: its screen, the notes, the alerts,
      // the buses, today's jobs, late buses, waiting bookings and fuel.
      const fdb = adb;
      const companyIds = d.company_ids || [];
      const inCompanies = { company_id: { $in: companyIds } };
      const from = localDayStart(now);
      const safe = (p: Promise<any[]>) => p.then((r) => (Array.isArray(r) ? r : [])).catch(() => []);
      const [vehicles, todays, underWay, requests, schedules, inspections, notes, shifts, drivers, fuel, partRows, useRows] = await Promise.all([
        safe(fdb.Vehicle.filter(inCompanies, 'name', 200)),
        safe(fdb.Trip.filter({ ...inCompanies, scheduled_time: { $gte: iso(from), $lt: iso(from + 86_400_000) } }, 'scheduled_time', 300)),
        safe(fdb.Trip.filter({ ...inCompanies, status: { $in: ['on_the_way', 'arrived'] } }, '-scheduled_time', 100)),
        safe(fdb.BookingRequest.filter({ ...inCompanies, status: 'new' }, 'requested_time', 60)),
        safe(fdb.MaintenanceSchedule.filter({ ...inCompanies, status: { $in: ['due', 'overdue'] } }, '-updated_date', 200)),
        safe(fdb.Inspection.filter({ ...inCompanies, status: 'failed' }, '-date', 100)),
        safe(fdb.OfficeNote.list('-created_date', NOTES_MAX_PER_KIND * 3 + 10)),
        safe(fdb.DriverShift.filter(inCompanies, '-started_at', 150)),
        safe(fdb.Driver.filter(inCompanies, 'full_name', 300)),
        safe(fdb.FuelEntry.filter({ ...inCompanies, filled_at: { $gte: iso(now - 7 * 86_400_000) } }, '-filled_at', 20)),
        safe(fdb.Part.filter({}, 'part_name', 400)),
        safe(fdb.PartUse.filter({}, '-used_at', 40)),
      ]);
      const trips = [...new Map([...todays, ...underWay].map((t: any) => [t.id, t])).values()];
      const jobs = feedJobs(d, trips, now);
      const buses = feedVehicles(d, vehicles);
      const v = await view(d);
      // The office's own staff see who to call: the driver's phone for a late bus.
      const byEmail = new Map(drivers.filter((x: any) => x.email).map((x: any) => [String(x.email).toLowerCase(), x]));
      const phoneOf = (email: unknown) => { const p = byEmail.get(String(email || '').toLowerCase())?.phone; return typeof p === 'string' && /^[+\d][\d\s()-]{5,24}$/.test(p.trim()) ? p.trim() : ''; };
      const rawById = new Map(trips.map((t: any) => [t.id, t]));
      const open = (shifts as any[]).filter((x) => !x.ended_at);
      const alerts = feedAlerts(d, { vehicles: buses, jobs, bookings: feedBookings(d, requests, now), schedules, inspections }, now);
      return json({
        display: {
          id: v.id, name: v.name, layout: v.layout, rotate: v.rotate, rotate_layouts: v.rotate_layouts, rotate_seconds: v.rotate_seconds,
          blanked: v.blanked, asleep: v.asleep, office_hours: v.office_hours, message: v.message, video: v.video, tv_apps: v.tv_apps, auto_schedule: v.auto_schedule, auto_on: v.auto_on,
          connected: v.connected, online: v.online, remote_command: displaySettings(d).remote_command, speak: v.speak, briefing_minutes: v.briefing_minutes,
        },
        alerts,
        late: lateJobs(d, jobs, now).map((j: any) => ({ ...j, driver_phone: phoneOf((rawById.get(j.id) as any)?.driver_email) })),
        notes: feedNotes(notes),
        buses: buses.map((b: any) => {
          const shift = open.find((x) => x.vehicle_id === b.id);
          const now_job = jobs.find((j: any) => j.vehicle_id === b.id && ['on_the_way', 'arrived'].includes(j.status));
          const next = jobs.find((j: any) => j.vehicle_id === b.id && j.status === 'scheduled' && Date.parse(j.scheduled_time) >= now - 60 * 60_000);
          const driverEmail = shift?.driver_email || (rawById.get(now_job?.id || next?.id) as any)?.driver_email || '';
          return {
            ...b, shift_started_at: shift?.started_at || null, driver_name: (d.show_driver_names !== false && (shift?.driver_name || b.driver_name)) || '',
            driver_phone: phoneOf(driverEmail),
            current_job: now_job ? { id: now_job.id, title: now_job.client_name || now_job.route_name || now_job.kind, status: now_job.status, to: now_job.dropoff_name } : null,
            next_job: next ? { id: next.id, at: next.scheduled_time, title: next.client_name || next.route_name || next.kind, from: next.pickup_name } : null,
          };
        }),
        jobs: jobs.filter((j: any) => !['completed', 'cancelled'].includes(j.status)).slice(0, 40)
          .map((j: any) => ({ id: j.id, at: j.scheduled_time, title: j.client_name || j.route_name || j.kind, from: j.pickup_name, to: j.dropoff_name, status: j.status, bus: j.vehicle_name, vehicle_id: j.vehicle_id, driver: j.driver_name, guests: j.guests, late: j.past_time_not_started })),
        bookings: feedBookings(d, requests, now).slice(0, 10),
        assign: {
          buses: buses.filter((b: any) => b.in_service).map((b: any) => ({ id: b.id, name: b.name, company_id: b.company_id })),
          drivers: drivers.filter((x: any) => inScope(d, x.company_id)).map((x: any) => ({ id: x.id, name: String(x.full_name || 'Driver').slice(0, 60), company_id: x.company_id })),
        },
        fuel: fuel.filter((f: any) => inScope(d, f.company_id)).slice(0, 10).map((f: any) => ({ id: f.id, bus: f.vehicle_name, litres: f.litres, cost: f.cost, odometer: f.odometer, filled_at: f.filled_at })),
        parts: partRows.filter((p: any) => !p.company_id || inScope(d, p.company_id)).slice(0, 400)
          .map((p: any) => ({ id: p.id, name: String(p.part_name || 'Part').slice(0, 80), qty: Number(p.quantity_in_stock) || 0, min: Number.isFinite(p.min_stock) ? p.min_stock : null, bin: String(p.bin_location || '').slice(0, 40) })),
        part_uses: useRows.filter((u: any) => !u.undone_at && (!u.company_id || inScope(d, u.company_id, u.vehicle_id || undefined))).slice(0, 10)
          .map((u: any) => ({ id: u.id, part: String(u.part_name || 'Part').slice(0, 80), qty: u.qty, bus: String(u.vehicle_name || '').slice(0, 60), note: String(u.note || '').slice(0, 120), at: u.used_at, by: String(u.used_by_name || '').slice(0, 60) })),
        poke_channel: await pokeChannel(d.remote_credential_hash),
        generated_at: iso(now), next_state_ms: FEED_MS,
      });
    }
    // Quick actions from the wall iPad (and an administrator's): for this
    // screen's companies and buses only.
    const scopedTrip = async (id: unknown) => {
      const key = idOf(id);
      const t = key ? await adb.Trip.get(key).catch(() => null) : null;
      if (!t || !inScope(d, t.company_id, t.vehicle_id || undefined)) fail(404, 'That job was not found.');
      if (['completed', 'cancelled'].includes(t.status)) fail(409, 'That job is already finished.');
      return t;
    };
    if (action === 'drivers_message') {
      // To the drivers' tablets: one bus's dispatch chat, or every bus's.
      const t = String(body.text ?? '').replace(/[\u0000-\u001F\u007F<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
      if (!t) fail(400, 'Type or say the message first.');
      const buses = (await adb.Vehicle.filter({ company_id: { $in: d.company_ids || [] } }, 'name', 200))
        .filter((v: any) => inScope(d, v.company_id, v.id) && v.in_service !== false);
      const to = body.vehicle_id ? buses.filter((v: any) => v.id === body.vehicle_id) : buses;
      if (!to.length) fail(404, body.vehicle_id ? 'That bus was not found.' : 'No buses to message.');
      const companies = new Map();
      for (const v of to.slice(0, 60)) {
        if (!companies.has(v.company_id)) companies.set(v.company_id, (await adb.Company.get(v.company_id).catch(() => null))?.name || '');
        await adb.GroupMessage.create({
          vehicle_id: v.id, vehicle_name: v.name || '', company_id: v.company_id, company_name: companies.get(v.company_id),
          channel: 'dispatch', sender_role: 'admin', sender_name: wall ? 'Office' : String(admin.full_name || 'Office').slice(0, 60), text: t,
        });
      }
      await audit(admin, `Message to ${to.length === 1 ? to[0].name : `${to.length} buses`} from Office displays: ${t.slice(0, 80)}`, d.id);
      return json({ ok: true, sent: Math.min(to.length, 60) });
    }
    if (action === 'job_assign') {
      const t = await scopedTrip(body.trip_id);
      const patch: any = {};
      if (body.vehicle_id !== undefined) {
        const v = body.vehicle_id ? await adb.Vehicle.get(String(body.vehicle_id)).catch(() => null) : null;
        if (body.vehicle_id && (!v || v.company_id !== t.company_id || !inScope(d, v.company_id, v.id))) fail(400, 'Choose one of this company\'s buses.');
        Object.assign(patch, { vehicle_id: v?.id || null, vehicle_name: v?.name || '', plate_number: v?.plate_number || '' });
      }
      if (body.driver_id !== undefined) {
        const dr = body.driver_id ? await adb.Driver.get(String(body.driver_id)).catch(() => null) : null;
        if (body.driver_id && (!dr || dr.company_id !== t.company_id)) fail(400, 'Choose one of this company\'s drivers.');
        Object.assign(patch, { driver_email: dr?.email || '', driver_name: dr?.full_name || '' });
      }
      if (!Object.keys(patch).length) fail(400, 'Choose a bus or a driver.');
      await adb.Trip.update(t.id, patch);
      await audit(admin, `Job assigned from Office displays: ${[patch.vehicle_name, patch.driver_name].filter(Boolean).join(', ') || 'cleared'}`, t.id);
      return json({ ok: true });
    }
    if (action === 'job_done') {
      const t = await scopedTrip(body.trip_id);
      await adb.Trip.update(t.id, { status: 'completed', completed_at: iso(now) });
      await audit(admin, `Job marked done from Office displays${t.vehicle_name ? ` · ${t.vehicle_name}` : ''}`, t.id);
      return json({ ok: true });
    }
    if (action === 'fuel_add') {
      const buses = (await adb.Vehicle.filter({ company_id: { $in: d.company_ids || [] } }, 'name', 200)).filter((v: any) => inScope(d, v.company_id, v.id));
      const entry = cleanFuel(body, buses, now);
      const created = await adb.FuelEntry.create({ ...entry, entered_by_name: wall ? 'Wall remote' : String(admin.full_name || '').slice(0, 60) });
      // A higher odometer reading moves the bus's mileage on (services due by km use it).
      const v = buses.find((x: any) => x.id === entry.vehicle_id);
      if (entry.odometer !== null && v && (!Number.isFinite(v.current_odometer) || (entry.odometer > v.current_odometer && entry.odometer - v.current_odometer < 20_000))) {
        await adb.Vehicle.update(v.id, { current_odometer: entry.odometer }).catch(() => {});
      }
      await audit(admin, `Fuel logged · ${entry.vehicle_name}: ${entry.litres} L`, entry.vehicle_id);
      return json({ ok: true, entry: { id: created?.id, bus: entry.vehicle_name, litres: entry.litres, cost: entry.cost, odometer: entry.odometer, filled_at: entry.filled_at } });
    }
    // Alerts floated over other apps on the TV (YouTube), for a few hours or until turned off.
    if (action === 'tv_overlay') {
      const hours = OVERLAY_HOURS.includes(Number(body.hours)) ? Number(body.hours) : 4;
      const overlay_until = body.on === false ? null : iso(now + hours * 3_600_000);
      await adb.OfficeDisplay.update(d.id, { overlay_until });
      await audit(admin, `Office display alerts over other apps ${overlay_until ? 'on' : 'off'} · ${d.name}`, d.id);
      return json({ display: await view({ ...d, overlay_until }) });
    }
    // Playback and volume buttons: the McSween TV app presses them on the TV.
    if (action === 'tv_key') {
      const key = String(body.key || '');
      if (!TV_KEYS.includes(key)) fail(400, 'Choose a playback or volume button.');
      const patch = queueKey(d, key, now);
      await adb.OfficeDisplay.update(d.id, patch);
      return json({ ok: true });
    }
    // A part used from the shelf: comes off the stock and is written down with the bus.
    const scopedPart = async (id: unknown) => {
      const key = idOf(id);
      const p = key ? await adb.Part.get(key).catch(() => null) : null;
      if (!p || (p.company_id && !inScope(d, p.company_id))) fail(404, 'That part was not found.');
      return p;
    };
    if (action === 'part_use') {
      const part = await scopedPart(body.part_id);
      const buses = (await adb.Vehicle.filter({ company_id: { $in: d.company_ids || [] } }, 'name', 200)).filter((v: any) => inScope(d, v.company_id, v.id));
      const { entry, left } = cleanPartUse(body, part, buses, now);
      const who = wall ? 'Wall remote' : String(admin.full_name || '').slice(0, 60);
      // Write the stock first, then the record; if the record fails the stock goes back.
      await adb.Part.update(part.id, { quantity_in_stock: left });
      let created: any;
      try { created = await adb.PartUse.create({ ...entry, used_by_name: who }); }
      catch (e) { await adb.Part.update(part.id, { quantity_in_stock: part.quantity_in_stock }).catch(() => {}); throw e; }
      await audit(admin, `Part used · ${entry.part_name} ×${entry.qty}${entry.vehicle_name ? ` on ${entry.vehicle_name}` : ''} (${left} left)`, part.id, 'Part');
      return json({ ok: true, use: { id: created?.id, part: entry.part_name, qty: entry.qty, bus: entry.vehicle_name, note: entry.note, at: entry.used_at, by: who }, left });
    }
    if (action === 'part_use_undo') {
      const key = idOf(body.use_id);
      const use = key ? await adb.PartUse.get(key).catch(() => null) : null;
      if (!use || (use.company_id && !inScope(d, use.company_id, use.vehicle_id || undefined))) fail(404, 'That entry was not found.');
      if (use.undone_at) fail(409, 'That was already undone.');
      const part = await adb.Part.get(use.part_id).catch(() => null);
      if (part) await adb.Part.update(part.id, { quantity_in_stock: (Number(part.quantity_in_stock) || 0) + (Number(use.qty) || 0) });
      await adb.PartUse.update(use.id, { undone_at: iso(now) });
      await audit(admin, `Part use undone · ${use.part_name} ×${use.qty}`, use.part_id, 'Part');
      return json({ ok: true });
    }
    if (action === 'rotation') {
      // Which screens take turns. Off: the screen stays on its current one.
      if (body.on === false) {
        await adb.OfficeDisplay.update(d.id, { rotate: false });
        await audit(admin, `Office display rotation off · ${d.name}`, d.id);
        return json({ display: await view({ ...d, rotate: false }) });
      }
      const layouts = [...new Set((Array.isArray(body.layouts) ? body.layouts : []).filter((l: unknown) => ROTATABLE.includes(l as string)))] as string[];
      if (layouts.length < 2) fail(400, 'Choose at least two screens to take turns.');
      const secs = Math.round(Number(body.seconds));
      const rotate_seconds = Number.isFinite(secs) ? Math.min(600, Math.max(20, secs)) : d.rotate_seconds || 60;
      const patch = { rotate: true, rotate_layouts: layouts, rotate_seconds, auto_on: false, layout: layouts.includes(d.layout) ? d.layout : layouts[0] };
      if ((d.camera_sessions || []).length) await stopCameras(d, admin, 'layout changed');
      await adb.OfficeDisplay.update(d.id, { ...patch, ...comeBack(now) });
      await audit(admin, `Office display rotating ${layouts.join(', ')} · ${d.name}`, d.id);
      return json({ display: await view({ ...d, ...patch, camera_sessions: [] }) });
    }
    if (action === 'video') {
      // A YouTube video or playlist on the office screen (music, a clip).
      if (body.clear === true) {
        await adb.OfficeDisplay.update(d.id, { video: null });
        await audit(admin, `Office display video stopped · ${d.name}`, d.id);
        return json({ display: await view({ ...d, video: null }) });
      }
      const video = cleanVideo(body, now);
      await adb.OfficeDisplay.update(d.id, { video, ...comeBack(now) });
      await audit(admin, `Office display playing YouTube ${video.video_id || 'playlist ' + video.list} · ${d.name}`, d.id);
      return json({ display: await view({ ...d, video }) });
    }
    if (action === 'message') {
      if (body.clear === true) {
        await adb.OfficeDisplay.update(d.id, { message: null });
        await audit(admin, `Office display message cleared · ${d.name}`, d.id);
        return json({ display: await view({ ...d, message: null }) });
      }
      const message = cleanMessage(body, now);
      await adb.OfficeDisplay.update(d.id, { message, ...comeBack(now) });
      await audit(admin, `Office display message · ${d.name}: ${message.text.slice(0, 80)}`, d.id);
      return json({ display: await view({ ...d, message }) });
    }
    if (action === 'remote_pair_approve') {
      if (!(await reserveAttempt(base44, 'display-approve:' + admin.id, 20, 600_000))) fail(429, 'Too many codes tried. Wait 10 minutes.');
      const code = normalizeCode(body.code);
      if (code.length !== 6) fail(400, 'Enter the 6-character code shown on the iPad');
      const rows = await adb.OfficeDisplayPairing.filter({ code_hash: await sha256Hex('remote-code:' + code) }, '-created_date', 5);
      const open = rows.filter((p: any) => !p.used_at && !p.approved_display_id && Date.parse(p.expires_at) > now);
      if (open.length !== 1) fail(404, "That code isn't valid or has expired. Check the code on the iPad, or refresh it there.");
      // A new wall remote replaces the old one straight away.
      await adb.OfficeDisplay.update(d.id, { remote_credential_hash: null, remote_credential_expires_at: null });
      await adb.OfficeDisplayPairing.update(open[0].id, { approved_display_id: d.id, approved_by: admin.id, approved_at: iso(now) });
      await audit(admin, `Wall remote approved · ${d.name}`, d.id);
      return json({ ok: true, display: await view({ ...d, remote_credential_hash: null }) });
    }
    if (action === 'remote_revoke') {
      await adb.OfficeDisplay.update(d.id, { remote_credential_hash: null, remote_credential_expires_at: null, remote_issued_by: null });
      await audit(admin, `Wall remote removed · ${d.name}`, d.id);
      return json({ display: await view({ ...d, remote_credential_hash: null, remote_credential_expires_at: null }) });
    }
    if (action === 'delete') {
      await stopCameras(d, admin, 'display deleted');
      await adb.OfficeDisplay.delete(d.id);
      await audit(admin, `Office display deleted · ${d.name}`, d.id);
      return json({ ok: true });
    }
    if (action === 'blank') {
      const blanked = body.blanked === true;
      if (blanked) await stopCameras(d, admin, 'screen blanked');
      // Turned on outside office hours: stays on until the hours would turn
      // it on anyway. Turned off: the hours take over again.
      const sleeping = blanked ? null : asleep(d, now);
      const patch: any = { blanked, hours_skip_until: sleeping ? (sleeping.until || iso(now + 12 * 3600_000)) : null };
      await adb.OfficeDisplay.update(d.id, patch);
      await audit(admin, `Office display ${blanked ? 'blanked' : 'shown again'} · ${d.name}`, d.id);
      return json({ display: await view({ ...d, ...patch }) });
    }
    if (action === 'show') {
      // The iPad's remote: switch what this screen shows right now. A tap on a
      // layout turns the timetable off and stops rotation, so it stays up;
      // 'auto' turns the timetable back on. Cameras only with cameras chosen.
      if (body.layout === 'auto') {
        if (!(d.auto_schedule || []).length) fail(400, 'No timetable is set for this screen yet (Admin → Office displays → Edit).');
        await adb.OfficeDisplay.update(d.id, { auto_on: true, rotate: false, ...comeBack(now) });
        await audit(admin, `Office display timetable on · ${d.name}`, d.id);
        return json({ display: await view({ ...d, auto_on: true, rotate: false }) });
      }
      const layout = LAYOUTS.includes(body.layout) ? body.layout : null;
      if (!layout) fail(400, 'Choose what to show.');
      if (layout === 'cameras' && wall) fail(403, 'Start the bus cameras from Office displays on an administrator\'s iPad.');
      if (layout === 'cameras' && !(d.camera_device_ids || []).length) fail(400, 'No cameras are chosen for this screen yet (Admin → Office displays → Edit).');
      if (layout !== 'cameras') await stopCameras(d, admin, 'layout changed');
      await adb.OfficeDisplay.update(d.id, { layout, rotate: false, auto_on: false, ...comeBack(now) });
      await audit(admin, `Office display showing ${layout} · ${d.name}`, d.id);
      return json({ display: await view({ ...d, layout, rotate: false, auto_on: false, ...(layout === 'cameras' ? {} : { camera_sessions: [] }) }) });
    }
    if (action === 'command') {
      // The iPad remote's other buttons. Next and Back switch the screen like a
      // tile does; Refresh and Show on TV are one-off commands the screen runs once.
      const command = body.command;
      if (command === 'next' || command === 'previous') {
        // The wall remote steps past the cameras (it can't start them).
        let layout = stepLayout(d, command === 'previous' ? -1 : 1);
        if (wall && layout === 'cameras') layout = stepLayout({ ...d, layout }, command === 'previous' ? -1 : 1);
        if (layout !== 'cameras') await stopCameras(d, admin, 'layout changed');
        await adb.OfficeDisplay.update(d.id, { layout, rotate: false, auto_on: false, ...comeBack(now) });
        await audit(admin, `Office display showing ${layout} · ${d.name}`, d.id);
        return json({ display: await view({ ...d, layout, rotate: false, auto_on: false, ...(layout === 'cameras' ? {} : { camera_sessions: [] }) }) });
      }
      if (!REMOTE_COMMANDS.includes(command)) fail(400, 'Choose what the screen should do.');
      // Open an app: only one the TV said it has.
      const app = command === 'open_app' ? String(body.app || '') : '';
      if (command === 'open_app' && !(APP_ID.test(app) && cleanTvApps(d.tv_apps).some((a: any) => a.package === app))) fail(400, "That app isn't on this TV.");
      // Show an airport board full screen: only one of the boards we know.
      const board = command === 'web' ? String(body.board || '') : '';
      if (command === 'web' && !TV_BOARDS.includes(board)) fail(400, 'Choose one of the airport boards.');
      const remote_command = { id: crypto.randomUUID(), name: command, at: iso(now), ...(app ? { app } : {}), ...(board ? { board } : {}) };
      await adb.OfficeDisplay.update(d.id, { remote_command });
      const appName = app ? cleanTvApps(d.tv_apps).find((a: any) => a.package === app)?.label : '';
      await audit(admin, `Office display ${command === 'front' ? 'brought to the front' : command === 'home' ? "sent to the TV's home screen" : command === 'open_app' ? `opened ${appName}` : command === 'web' ? `showed the ${board} airport board` : 'refreshed'} · ${d.name}`, d.id);
      return json({ display: await view({ ...d, remote_command }) });
    }
    if (action === 'revoke') {
      await stopCameras(d, admin, 'access revoked');
      await clearCredential(d, { status: 'revoked' });
      await audit(admin, `Office display access revoked · ${d.name}`, d.id);
      return json({ display: await view({ ...d, status: 'revoked', credential_hash: null, credential_expires_at: null }) });
    }
    if (action === 'window_open') {
      if (d.kind !== 'window') fail(409, 'Pair this screen with a code instead');
      await stopCameras(d, admin, 'display window reopened');
      const token = randomToken(), until = iso(now + WINDOW_TTL_MS);
      await adb.OfficeDisplay.update(d.id, { status: 'active', credential_hash: await credentialHash(token), credential_expires_at: until, credential_issued_by: admin.id, last_seen_at: null });
      await audit(admin, `Office display window opened · ${d.name}`, d.id);
      // Returned once, to the desktop app, which keeps it in memory for the
      // display window. Never stored or shown in plain text.
      return json({ display_token: token, access_until: until, display: displaySettings(d) });
    }
    if (action === 'window_renew') {
      if (d.kind !== 'window' || !d.credential_hash || d.credential_issued_by !== admin.id || !(Date.parse(d.credential_expires_at) > now)) {
        return json({ error: 'Open the display again', code: 'reopen' }, 409);
      }
      const until = iso(now + WINDOW_TTL_MS);
      await adb.OfficeDisplay.update(d.id, { credential_expires_at: until });
      return json({ ok: true, access_until: until });
    }
    if (action === 'window_close') {
      await stopCameras(d, admin, 'display window closed');
      if (d.kind === 'window') await clearCredential(d);
      await audit(admin, `Office display window closed · ${d.name}`, d.id);
      return json({ ok: true });
    }
    if (action === 'pair_approve') {
      if (d.kind !== 'paired') fail(409, 'This display opens on a monitor connected to this computer');
      if (!(await reserveAttempt(base44, 'display-approve:' + admin.id, 20, 600_000))) fail(429, 'Too many codes tried. Wait 10 minutes.');
      const code = normalizeCode(body.code);
      if (code.length !== 6) fail(400, 'Enter the 6-character code shown on the screen');
      const rows = await adb.OfficeDisplayPairing.filter({ code_hash: await sha256Hex('display-code:' + code) }, '-created_date', 5);
      const open = rows.filter((p: any) => !p.used_at && !p.approved_display_id && Date.parse(p.expires_at) > now);
      if (open.length !== 1) fail(404, "That code isn't valid or has expired. Check the code on the screen, or refresh it there.");
      await stopCameras(d, admin, 'screen paired again');
      // A new pairing replaces the old screen's access.
      await clearCredential(d, { status: 'active' });
      await adb.OfficeDisplayPairing.update(open[0].id, { approved_display_id: d.id, approved_by: admin.id, approved_at: iso(now) });
      await audit(admin, `Paired screen approved · ${d.name}`, d.id);
      return json({ ok: true, display: await view({ ...d, status: 'active', credential_hash: null }) });
    }
    if (action === 'camera_start') {
      if (d.layout !== 'cameras') fail(409, 'Switch this display to Cameras + map first');
      if (d.blanked) fail(409, 'Show the screen again first');
      if (d.status === 'revoked' || !d.credential_hash || !(Date.parse(d.credential_expires_at) > now)) fail(409, 'Open or pair this display first');
      if (!streamingConfig()) fail(503, 'Direct camera viewing is not enabled yet');
      const wanted = (idList(body.device_ids).length ? idList(body.device_ids) : d.camera_device_ids || []).filter((id: string) => (d.camera_device_ids || []).includes(id)).slice(0, MAX_CAMERAS);
      if (!wanted.length) fail(400, 'Choose the cameras for this display first');
      await stopCameras(d, admin, 'camera views restarted');
      const sessions: any[] = [], results: any[] = [];
      for (const id of wanted) {
        const dev = await adb.KioskDevice.get(id).catch(() => null);
        try {
          if (!cameraCapable(dev)) fail(409, 'This tablet needs the direct-viewing kiosk update');
          if (!inScope(d, dev.company_id) || ((d.vehicle_ids || []).length && !(d.vehicle_ids || []).includes(dev.vehicle_id))) fail(403, 'Not one of this display\'s buses');
          if (supportNotice(dev)) {
            const prior = await adb.TabletSupportSession.get(dev.support_request.id).catch(() => null);
            if (prior && !isEnded(prior) && Date.parse(prior.expires_at) > now) fail(409, 'Someone is already viewing this camera');
          }
          const built = supportRequest(admin, dev, 'camera_back', now);
          const s = await adb.TabletSupportSession.create({
            ...built, transport: 'webrtc', requested_name: String(admin.full_name || 'Administrator').slice(0, 80),
            company_id: dev.company_id, vehicle_id: dev.vehicle_id || '', kiosk_type: dev.kiosk_type, display_id: d.id,
          });
          await adb.KioskDevice.update(dev.id, { support_request: { id: s.id, expires_at: s.expires_at } });
          await audit(admin, `Office display camera view requested · ${d.name} · back camera · session ${s.id}`, dev.id, 'KioskDevice');
          sessions.push({ session_id: s.id, device_id: dev.id });
          results.push({ device_id: id, ok: true, expires_at: s.expires_at });
        } catch (e: any) {
          results.push({ device_id: id, ok: false, error: e?.status && e.status < 500 ? e.message : 'Could not start this camera' });
        }
      }
      await adb.OfficeDisplay.update(d.id, { camera_sessions: sessions });
      return json({ results, display: await view({ ...d, camera_sessions: sessions }) });
    }
    if (action === 'camera_stop') {
      await stopCameras(d, admin, 'stopped from Office displays');
      return json({ display: await view({ ...d, camera_sessions: [] }) });
    }
    return json({ error: 'Invalid request' }, 400);
  } catch (e: any) {
    const status = e?.status && e.status < 500 ? e.status : 503;
    return json({ error: status < 500 ? e.message : 'Office displays are unavailable right now. Try again shortly.', ...(e?.code ? { code: e.code } : {}) }, status);
  } finally {
    if (touched.length) await poke(touched).catch(() => {});
  }
}
