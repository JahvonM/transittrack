import { NATIVE_RELEASE, validNativeRelease } from './nativeRelease.ts';
import { CONTROL_TTL, UPDATE_TTL, currentControl, newControl } from './tabletControl.ts';
// An admin's request for a tablet command (restart, app update, kiosk mode...), with every safety check.
// Used by the Admin page (tabletControl) and by the owner's IT dashboard (platformControl), so both follow
// exactly the same rules. `reply(body, status)` builds the Response; `via` is added to the change history.
export async function requestTabletControl({ db, admin, device, input, now, reply, via = '' }: { db: any; admin: any; device: any; input: any; now: number; reply: (body: unknown, status?: number) => Response; via?: string }) {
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
    summary: 'Requested tablet control: ' + built.command.action + (via ? ' (' + via + ')' : '') }).catch(() => {});
  return reply({ ok: true, status: built.status });
}
