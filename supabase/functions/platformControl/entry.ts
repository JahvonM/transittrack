import { createClientFromRequest } from '../_shared/base44-compat.ts';
import { secrets } from '../_shared/base44-compat.ts';
import { reserveAttempt } from '../_shared/atomicOps.ts';
import { forOperator } from '../_shared/operators.ts';
import { isMainAdmin, hasMainAdminSwitch } from '../_shared/mainAdmin.ts';
import { requestTabletControl } from '../_shared/tabletControlRequest.ts';
import { groupErrors, monthUsage, tabletHealth } from '../_shared/platformControlData.ts';
import { IT_SUPPORT_EMAIL } from '../_shared/contactEmails.ts';
import { emailWithPolicy } from '../_shared/notificationPolicy.ts';
import { alertRecipients, cleanAlertText } from '../_shared/platformControlData.ts';
// What the owner's IT dashboard may DO in the bus app. It is reached with one long secret
// (TT_PLATFORM_CONTROL_TOKEN) plus the email of a real main admin, who is recorded as the person who acted.
// Only the named operations below exist: there is no way to run anything else. Every change goes into the
// change history, wrong guesses are limited, and so is how many actions can be sent.
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const OPS = ['list_tablets', 'tablet_action', 'list_users', 'set_user_disabled', 'list_errors', 'set_errors_status', 'list_audit', 'fleet_data', 'send_alert'];
const TABLET_ACTIONS = ['reboot', 'app_update']; // the rest of the tablet commands stay in Admin
async function digest(value: string) { return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))); }
async function sameSecret(given: string, expected: string) {
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
const id = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : '');
export default async function (req: Request) {
  try {
    if (req.method !== 'POST') return reply({ error: 'POST required' }, 405);
    const expected = String(secrets.get('TT_PLATFORM_CONTROL_TOKEN') || '');
    const given = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    const client = createClientFromRequest(req);
    const db = client.asServiceRole.entities;
    if (expected.length < 32 || !given || !(await sameSecret(given, expected))) {
      const room = await reserveAttempt(client, 'platform-control-bad', 30, 600_000).catch(() => false);
      return reply({ error: room ? 'Not authorized' : 'Too many attempts' }, room ? 401 : 429);
    }
    const raw = await req.text();
    if (raw.length > 5000) return reply({ error: 'Request too large' }, 413);
    let b: any; try { b = JSON.parse(raw); } catch { return reply({ error: 'Invalid request' }, 400); }
    if (!b || !OPS.includes(b.operation)) return reply({ error: 'Invalid operation' }, 400);

    // Who is acting: an existing, active main admin. Their record is what the history and the tablet check see.
    const email = typeof b.actor_email === 'string' ? b.actor_email.trim().toLowerCase().slice(0, 200) : '';
    const actor = email ? (await db.User.filter({ email }, '-updated_date', 5).catch(() => [])).find((u: any) => String(u.email || '').toLowerCase() === email) : null;
    if (!isMainAdmin(actor)) return reply({ error: 'Acting person must be an active main admin' }, 403);
    const scoped = forOperator(db, actor);
    const audit = (entity: string, record_id: string, summary: string) =>
      db.AuditLog.create({ actor_role: 'admin', actor_email: actor.email || '', action: 'update', entity, record_id, page: '/it-dashboard', summary: summary + ' (IT dashboard)' }).catch(() => {});

    if (b.operation === 'list_tablets') {
      const rows = await scoped.KioskDevice.list('-created_date', 300);
      return reply({ tablets: rows.filter((d: any) => d.status !== 'retired').map((d: any) => ({
        id: d.id, name: d.label || d.vehicle_name || d.id, vehicle: d.vehicle_name || '', company: d.company_name || '', kind: d.kiosk_type || '',
        paired: d.paired === true, last_report: d.helper_health?.reported_at || null, version: d.helper_health?.native_app_version || '',
        build: d.helper_health?.native_app_code ?? null, update_available: d.helper_health?.native_update_available === true,
        command: d.control_status ? { state: d.control_status.state || '', message: d.control_status.message || '' } : null,
        health: tabletHealth(d),
      })) });
    }
    if (b.operation === 'tablet_action') {
      if (!TABLET_ACTIONS.includes(b.action)) return reply({ error: 'That action is not available here' }, 400);
      if (!id(b.device_id)) return reply({ error: 'Choose a tablet' }, 400);
      if (!(await reserveAttempt(client, 'platform-control-act', 30, 600_000).catch(() => false))) return reply({ error: 'Too many actions. Wait a few minutes.' }, 429);
      const device = await scoped.KioskDevice.get(b.device_id).catch(() => null);
      if (!device) return reply({ error: 'Tablet unavailable' }, 404);
      const input = { device_id: device.id, operation: 'request', action: b.action, ...(b.action === 'app_update' ? { release_id: typeof b.release_id === 'string' ? b.release_id : '' } : {}) };
      return requestTabletControl({ db, admin: actor, device, input, now: Date.now(), reply, via: 'IT dashboard' });
    }
    if (b.operation === 'list_users') {
      const rows = await scoped.User.list('-created_date', 500);
      const q = typeof b.query === 'string' ? b.query.trim().toLowerCase().slice(0, 60) : '';
      return reply({ users: rows.filter((u: any) => !q || `${u.display_name || u.full_name || ''} ${u.email || ''}`.toLowerCase().includes(q)).slice(0, 200)
        .map((u: any) => ({ id: u.id, name: u.display_name || u.full_name || '', email: u.email || '', role: u.role || '', disabled: u.disabled === true, main_admin: hasMainAdminSwitch(u), created: u.created_date || null })) });
    }
    if (b.operation === 'list_errors') {
      const rows = await db.ClientError.list('-created_date', 1000).catch(() => []);
      return reply({ groups: groupErrors(rows) });
    }
    if (b.operation === 'set_errors_status') {
      const ids = Array.isArray(b.ids) ? [...new Set(b.ids.filter((v: unknown) => id(v)))].slice(0, 100) as string[] : [];
      if (!ids.length || !['new', 'resolved'].includes(b.status)) return reply({ error: 'Choose errors and a status' }, 400);
      if (!(await reserveAttempt(client, 'platform-control-act', 30, 600_000).catch(() => false))) return reply({ error: 'Too many actions. Wait a few minutes.' }, 429);
      let done = 0;
      for (const eid of ids) {
        const row = await db.ClientError.get(eid).catch(() => null);
        if (!row) continue;
        await db.ClientError.update(eid, { status: b.status, resolved_by: b.status === 'resolved' ? (actor.display_name || actor.full_name || actor.email) : '', resolved_at: b.status === 'resolved' ? new Date().toISOString() : null });
        done++;
      }
      await audit('ClientError', ids[0], `Marked ${done} error report${done === 1 ? '' : 's'} ${b.status === 'resolved' ? 'fixed' : 'open again'}`);
      return reply({ ok: true, updated: done });
    }
    if (b.operation === 'list_audit') {
      const rows = await db.AuditLog.list('-created_date', 100).catch(() => []);
      return reply({ entries: rows.map((r: any) => ({ at: r.created_date, who: r.actor_email || '', what: String(r.summary || '').slice(0, 200), entity: r.entity || '' })) });
    }
    if (b.operation === 'fleet_data') {
      const [usage, plans] = await Promise.all([scoped.VehicleDataUsage.list('-day', 2000).catch(() => []), scoped.VehicleDataPlan.list('-created_date', 50).catch(() => [])]);
      const fleet = plans.find((p: any) => p.scope === 'fleet');
      const vehicles = await scoped.Vehicle.list('-created_date', 300).catch(() => []);
      const names = new Map(vehicles.map((v: any) => [v.id, v.name || v.registration || v.id]));
      const out = monthUsage(usage, Number(fleet?.allowance_gb) || 20);
      return reply({ ...out, vehicles: out.vehicles.map((v) => ({ ...v, name: names.get(v.vehicle_id) || v.vehicle_id })) });
    }
    if (b.operation === 'send_alert') {
      // Alerts and the weekly summary go only to main admins and the IT support mailbox: never to an address the caller names freely.
      const admins = (await db.User.list().catch(() => [])).filter((u: any) => isMainAdmin(u) && u.email);
      const to = alertRecipients(b.to, admins.map((u: any) => u.email), IT_SUPPORT_EMAIL, actor.email);
      const { subject, text } = cleanAlertText(b.subject, b.text);
      if (!subject || !text) return reply({ error: 'Add a subject and a message' }, 400);
      const base44 = client;
      const delivery = await emailWithPolicy(base44, 'platform_alert', to.map((email: string) => ({ email })), async (a: any) => {
        if (!(await reserveAttempt(client, 'platform-alert-emails', 30, 3_600_000).catch(() => false))) return { skipped: true };
        return base44.asServiceRole.integrations.Core.SendEmail({ to: a.email, subject, body: text });
      }, { title: subject });
      const sent = delivery.sent;
      if (sent) await audit('PlatformAlert', '', `Sent alert email to ${sent} ${sent === 1 ? 'person' : 'people'}: ${subject.slice(0, 80)}`);
      return reply({ ok: sent > 0, sent, error: sent ? undefined : delivery.enabled === false ? 'IT dashboard alert emails are switched off in Admin → Notifications' : 'No email could be sent' }, sent ? 200 : 502);
    }
    // set_user_disabled
    if (!id(b.user_id) || typeof b.disabled !== 'boolean') return reply({ error: 'Choose a person' }, 400);
    if (!(await reserveAttempt(client, 'platform-control-act', 30, 600_000).catch(() => false))) return reply({ error: 'Too many actions. Wait a few minutes.' }, 429);
    const target = await scoped.User.get(b.user_id).catch(() => null);
    if (!target) return reply({ error: 'User not found' }, 404);
    if (target.id === actor.id) return reply({ error: 'You cannot switch off your own account here' }, 409);
    if (hasMainAdminSwitch(target)) return reply({ error: 'Switch off main admin in Admin first' }, 409);
    await scoped.User.update(target.id, { disabled: b.disabled });
    await audit('User', target.id, `${b.disabled ? 'Switched off' : 'Switched on'} account ${target.email || target.id}`);
    return reply({ ok: true });
  } catch (e: any) {
    if (e?.status === 400) return reply({ error: e.message }, 400);
    return reply({ error: 'Something went wrong. Please try again.' }, 500);
  }
}
