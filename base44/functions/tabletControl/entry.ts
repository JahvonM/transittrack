import { NATIVE_RELEASE, validNativeRelease } from '../../shared/nativeRelease.ts';
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { forOperator } from '../../shared/operators.ts';
import { CONTROL_TTL, UPDATE_TTL, controlId, currentControl, newControl, strictControlDevice, controlCompletion } from '../../shared/tabletControl.ts';
import { isMainAdmin, MAIN_ADMINS_ONLY } from '../../shared/mainAdmin.ts';
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
// A bus counts as tracking only while it still sends positions: a tablet
// switched off mid-shift leaves its tracking flag on for days.
const TRACKING_FRESH_MS = 10 * 60_000;
// A shift nobody ended stops counting 18 hours after it started (as for
// location sharing in entityAccess): one was left open for two weeks.
const SHIFT_STALE_MS = 18 * 3600_000;
export default async function(req) {
  try {
    if (req.method !== 'POST') return reply({ error: 'POST required' }, 405);
    const input = await req.json().catch(() => null);
    if (!input || typeof input !== 'object' || Array.isArray(input)) return reply({ error: 'Invalid request' }, 400);
    const base44 = createClientFromRequest(req), db = base44.asServiceRole.entities;
    const deviceId = input.device_id;
    if (typeof deviceId !== 'string' || !/^[A-Za-z0-9_-]{6,64}$/.test(deviceId)) return reply({ error: 'Choose a tablet' }, 400);
    // Check administrator identity before looking up a tablet on admin routes.
    let admin = null;
    if (['request', 'release'].includes(input.operation)) {
      admin = await base44.auth.me().catch(() => null);
      if (!isMainAdmin(admin)) return reply({ error: MAIN_ADMINS_ONLY }, 403);
    } else if (!['claim', 'result'].includes(input.operation)) return reply({ error: 'Unknown operation' }, 400);
    // An admin reaches their own operator's tablets only (shared/operators.ts).
    const device = await (admin ? forOperator(db, admin) : db).KioskDevice.get(deviceId).catch(() => null);
    if (!device) return reply({ error: 'Tablet unavailable' }, 404);
    const now = Date.now();
    if (admin && input.operation === 'release') {
      const r = NATIVE_RELEASE;
      return reply({ release: validNativeRelease(r) ? { id: r.id, version_name: r.version_name, version_code: r.version_code } : null });
    }
    if (admin) {
      if (['kiosk_prepare', 'kiosk_enable', 'kiosk_disable', 'kiosk_maintenance'].includes(input.action)) {
        const h = device.helper_health;
        if (h?.kiosk_available !== true || h?.management_owner !== true || !(now - Date.parse(h.reported_at) < 300000))
          return reply({ error: 'Open an updated managed kiosk installation and refresh tablet status first.' }, 409);
      }
      if (input.action === 'app_update') {
        if (!validNativeRelease(NATIVE_RELEASE) || input.release_id !== NATIVE_RELEASE.id) return reply({ error: 'No approved combined kiosk release available' }, 409);
        const h = device.helper_health;
        if (h?.native_update_available !== true || h?.management_owner !== true ||
            h?.native_app_package !== NATIVE_RELEASE.package_name || !Number.isSafeInteger(h?.native_app_code) ||
            h.native_app_code >= NATIVE_RELEASE.version_code || !(now - Date.parse(h.reported_at) < 300000))
          return reply({ error: 'Tablet must report a recent compatible managed installation' }, 409);
      }
      if (device.status !== 'active' || device.paired !== true) return reply({ error: 'Pair this tablet first' }, 409);
      const prior = device.control_command;
      const priorSpan = Date.parse(prior?.expires_at) - Date.parse(prior?.requested_at);
      if (prior?.action === 'app_update' && device.control_status?.result_code === 'UPDATE_REQUESTED' && now - Date.parse(prior.requested_at) < 600000 + (priorSpan === UPDATE_TTL ? UPDATE_TTL : 0))
        return reply({ error: 'Native installation is awaiting confirmation. Wait for tablet status before another command.' }, 409);
      if (currentControl(device, now) && device.control_status?.state === 'waiting') return reply({ error: 'A tablet command is already waiting. Wait for completion or expiry.' }, 409);
      if (!['release', 'kiosk_disable', 'kiosk_maintenance'].includes(input.action) && prior && now - Date.parse(prior.requested_at) < CONTROL_TTL) return reply({ error: 'Wait two minutes between tablet commands.' }, 429);
      const credential = (await db.DeviceCredential.filter({ device_id: device.id }, '-issued_at', 1))[0];
      if (!credential || !(Date.parse(credential.expires_at) > now)) return reply({ error: 'Secure tablet pairing is required for managed controls.' }, 409);
      let built; try { built = newControl(device, input.action, admin.id, now); }
      catch { return reply({ error: 'Choose a supported tablet action' }, 400); }
      if (input.action === 'app_update') built.command.release_id = NATIVE_RELEASE.id;
      await db.KioskDevice.update(device.id, { control_command: built.command, control_status: built.status });
      // No credentials or arbitrary remote code in audit records.
      await db.AuditLog.create({ actor_email: admin.email || '', actor_role: 'admin', action: 'update',
        entity: 'KioskDevice', record_id: device.id, page: '/admin/kiosks',
        summary: 'Requested tablet control: ' + built.command.action }).catch(() => {});
      return reply({ ok: true, status: built.status });
    }
    if (!(await strictControlDevice(db, device, input.device_token, now))) return reply({ error: 'Device authentication required' }, 401);
    if (!controlId(input.command_id) || device.control_command?.id !== input.command_id) return reply({ error: 'Command unavailable' }, 409);
    const command = device.control_command;
    if (input.operation === 'result') {
      // A receipt may arrive after restart, but cannot resurrect execution.
      if (now - Date.parse(command.requested_at) > 24 * 3600_000 || Date.parse(command.requested_at) > now + 5000) return reply({ error: 'Receipt expired' }, 410);
      const status = controlCompletion(command, input.code, now);
      if (!status) return reply({ error: 'Invalid receipt' }, 400);
      if (device.control_status?.state === 'cancelled') return reply({ error: 'Request cancelled' }, 409);
      // Once completion is recorded, lost-response retries cannot rewrite it.
      if (device.control_status?.state === 'waiting' || (command.action === 'app_update' && device.control_status?.result_code === 'UPDATE_REQUESTED' && input.code !== 'UPDATE_REQUESTED')) await db.KioskDevice.update(device.id, { control_status: status });
      return reply({ ok: true });
    }
    const active = currentControl(device, now);
    if (!active || device.control_status?.state !== 'waiting') return reply({ error: 'Command expired or completed' }, 410);
    const requester = await db.User.get(active.requested_by).catch(() => null);
    if (!isMainAdmin(requester)) return reply({ error: 'Administrator access changed' }, 403);
    if (active.action === 'app_update' && (!validNativeRelease(NATIVE_RELEASE) || active.release_id !== NATIVE_RELEASE.id)) return reply({ error: 'Release withdrawn' }, 410);
    const proof = (blocked = false) => {
      const ttl = Date.parse(active.expires_at) - Date.now();
      if (ttl <= 0) return reply({ error: 'Command expired' }, 410);
      return reply({ id: active.id, action: active.action, ttl_ms: ttl,
        ...(active.action === 'app_update' ? { release: NATIVE_RELEASE } : {}),
        ...(blocked ? { blocked_code: 'TABLET_BUSY' } : {}),
        ...(active.action === 'lock_test' ? { lease_ms: Date.parse(active.lock_until) - Date.now() } : {}) });
    };
    // An app update installs whenever an admin sends it, whatever the bus is
    // doing (the owner's rule): only a restart waits for a parked, idle bus.
    if (active.action === 'reboot') {
      // Server corroborates the local idle/queue gate, including boarding tablets.
      if (!device.vehicle_id) return proof(true);
      const vehicle = await db.Vehicle.get(device.vehicle_id).catch(() => null);
      const tracking = vehicle?.tracking_active !== false && Date.parse(vehicle?.last_location_update) > now - TRACKING_FRESH_MS;
      if (!vehicle || vehicle.company_id !== device.company_id || tracking ||
        typeof vehicle.speed !== 'number' || !Number.isFinite(vehicle.speed) || vehicle.speed < 0 || vehicle.speed >= 0.5) return proof(true);
      let exhausted = false;
      for (let page = 0; page < 10; page++) {
        const shifts = await db.DriverShift.filter({ vehicle_id: device.vehicle_id, company_id: device.company_id }, '-started_at', 100, page * 100);
        if (shifts.some(row => !row.ended_at && !(Date.parse(row.started_at) <= now - SHIFT_STALE_MS))) return proof(true);
        if (shifts.length < 100) { exhausted = true; break; }
      }
      if (!exhausted) return proof(true);
    }
    // Native validates TLS, endpoint, command ID, duration and action itself.
    return proof();
  } catch { return reply({ error: 'Tablet control unavailable. Try again later.' }, 500); }
}
