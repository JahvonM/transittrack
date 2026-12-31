import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { mainAdminsOnly } from '../../shared/mainAdmin.ts';
import { cleanBill, cleanAlertSetting, afterPaid, dueStatus, maskPhone } from '../../shared/platformSettings.ts';
import { cleanKeepDays, retentionView, RETENTION_KINDS } from '../../shared/dataRetention.ts';
// The Platform page's bills and renewals, and its alert rules and contacts. Main admins only: the tables
// behind it are server-only, so nothing here is reachable from a record query. Phone numbers never go
// into the change history (it shows them masked).
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const OPS = ['list', 'save_bill', 'delete_bill', 'mark_paid', 'save_alert', 'delete_alert', 'retention', 'save_retention'];
const today = () => new Date().toISOString().slice(0, 10);
const id = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : '');
export default async function (req: Request) {
  try {
    if (req.method !== 'POST') return reply({ error: 'POST required' }, 405);
    const raw = await req.text();
    if (raw.length > 20000) return reply({ error: 'Request too large' }, 413);
    let b: any;
    try { b = JSON.parse(raw); } catch { return reply({ error: 'Invalid request' }, 400); }
    if (!b || !OPS.includes(b.operation)) return reply({ error: 'Invalid operation' }, 400);
    const client = createClientFromRequest(req);
    const admin = await client.auth.me().catch(() => null);
    const refused = mainAdminsOnly(admin);
    if (refused) return refused;
    const db = client.asServiceRole.entities;
    const audit = (entity: string, record_id: string, summary: string) =>
      db.AuditLog.create({ actor_role: 'admin', actor_email: admin.email || '', action: 'update', entity, record_id, page: '/admin/platform', summary }).catch(() => {});
    const by = admin.email || '';

    // Keep records (shared/dataRetention.ts): how long logs are kept before the
    // database's daily clean-up removes them.
    if (b.operation === 'retention') return reply({ settings: retentionView(await db.RetentionSetting.list('-updated_date', 100)) });
    if (b.operation === 'save_retention') {
      const kind = RETENTION_KINDS.find((k) => k.id === b.kind);
      const days = kind ? cleanKeepDays(kind.id, b.keep_days) : null;
      if (!kind || days == null) return reply({ error: kind ? `Choose Keep, or ${kind.min} days or more` : 'Unknown kind of record' }, 400);
      const rows = (await db.RetentionSetting.filter({ kind: kind.id }, '-updated_date', 10)).filter((r: any) => r.kind === kind.id);
      if (rows[0]) await db.RetentionSetting.update(rows[0].id, { keep_days: days, updated_by: by });
      else await db.RetentionSetting.create({ kind: kind.id, keep_days: days, updated_by: by });
      await audit('RetentionSetting', kind.id, `${kind.label}: ${days ? `removed after ${days} days` : 'kept'}`);
      return reply({ settings: retentionView(await db.RetentionSetting.list('-updated_date', 100)) });
    }

    if (b.operation === 'list') {
      const [bills, alerts] = await Promise.all([db.PlatformBill.list('next_due', 200), db.PlatformAlertSetting.list('-created_date', 200)]);
      const t = today();
      return reply({
        today: t,
        bills: bills.map((x: any) => ({ ...x, status: dueStatus(x, t) })),
        rules: alerts.filter((x: any) => x.row_type === 'rule'),
        contacts: alerts.filter((x: any) => x.row_type === 'contact'),
      });
    }
    if (b.operation === 'save_bill') {
      const fields = { ...cleanBill(b), updated_by: by };
      const existing = id(b.id) ? await db.PlatformBill.get(b.id).catch(() => null) : null;
      if (id(b.id) && !existing) return reply({ error: 'Bill not found' }, 404);
      const saved = existing ? await db.PlatformBill.update(existing.id, fields) : await db.PlatformBill.create(fields);
      await audit('PlatformBill', saved?.id || existing?.id || '', `${existing ? 'Changed' : 'Added'} bill: ${fields.name}, due ${fields.next_due}`);
      return reply({ ok: true, bill: { ...(saved || {}), status: dueStatus({ ...fields }, today()) } });
    }
    if (b.operation === 'mark_paid') {
      const row = id(b.id) ? await db.PlatformBill.get(b.id).catch(() => null) : null;
      if (!row) return reply({ error: 'Bill not found' }, 404);
      const patch = { ...afterPaid(row, today()), updated_by: by };
      await db.PlatformBill.update(row.id, patch);
      await audit('PlatformBill', row.id, `Marked paid: ${row.name}${patch.next_due ? `, next due ${patch.next_due}` : ''}`);
      return reply({ ok: true, bill: { ...row, ...patch, status: dueStatus({ ...row, ...patch }, today()) } });
    }
    if (b.operation === 'delete_bill') {
      const row = id(b.id) ? await db.PlatformBill.get(b.id).catch(() => null) : null;
      if (!row) return reply({ error: 'Bill not found' }, 404);
      await db.PlatformBill.delete(row.id);
      await audit('PlatformBill', row.id, `Removed bill: ${row.name}`);
      return reply({ ok: true });
    }
    if (b.operation === 'save_alert') {
      const fields = { ...cleanAlertSetting(b), updated_by: by };
      const existing = id(b.id) ? await db.PlatformAlertSetting.get(b.id).catch(() => null) : null;
      if (id(b.id) && !existing) return reply({ error: 'Not found' }, 404);
      if (existing && existing.row_type !== fields.row_type) return reply({ error: 'A rule cannot become a contact' }, 400);
      const saved = existing ? await db.PlatformAlertSetting.update(existing.id, fields) : await db.PlatformAlertSetting.create(fields);
      const what = fields.row_type === 'contact' ? `contact ${fields.name}${fields.phone ? ' ' + maskPhone(fields.phone) : ''}` : `rule ${fields.name} (${fields.severity})`;
      await audit('PlatformAlertSetting', saved?.id || existing?.id || '', `${existing ? 'Changed' : 'Added'} alert ${what}`);
      return reply({ ok: true, setting: saved });
    }
    // delete_alert
    const row = id(b.id) ? await db.PlatformAlertSetting.get(b.id).catch(() => null) : null;
    if (!row) return reply({ error: 'Not found' }, 404);
    await db.PlatformAlertSetting.delete(row.id);
    await audit('PlatformAlertSetting', row.id, `Removed alert ${row.row_type} ${row.name}`);
    return reply({ ok: true });
  } catch (e: any) {
    if (e?.status === 400) return reply({ error: e.message }, 400);
    return reply({ error: 'Something went wrong. Please try again.' }, 500);
  }
}
