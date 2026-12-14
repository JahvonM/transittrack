import { createClientFromRequest } from '../_shared/base44-compat.ts';
import { forOperator } from '../_shared/operators.ts';
import { BACKUP_TABLES, differences, readSheet } from '../_shared/passengerBackup.ts';

// Admin -> Passengers -> Backup. Administrators only, and only within 30
// minutes of signing in: the file holds every passenger's details and the
// full bus card numbers (enough to copy a card).
//   { action: 'export' }                       -> the four lists, for the Excel file
//   { action: 'preview', sheets }              -> what a restore would do, nothing changed
//   { action: 'restore', sheets, include_changed } -> does it
// `sheets` is the file's sheets as rows of text ({ 'Passengers': [[...], ...] }).
// A restore adds records that are missing (under their own IDs, so cards stay
// with their holders) and, with include_changed, puts back details that
// differ. It never deletes. Everything is worked out here again, whatever the
// app sent, and every download and restore goes in Change history.

const RECENT_MS = 30 * 60 * 1000;
const READ_LIMIT = 5000;

function fail(status: number, message: string, code = '') { throw Object.assign(new Error(message), { status, code }); }

// When this person last actually signed in (not a token refresh), from the
// sign-in token Supabase checked for this request.
export function signedInAt(req: Request): number | null {
  const token = /^Bearer\s+(.+)$/i.exec(req.headers.get('Authorization') || '')?.[1] || '';
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const json = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')), (c) => c.charCodeAt(0))));
    const times = (Array.isArray(json?.amr) ? json.amr : [])
      .filter((a: { method?: string }) => a && a.method !== 'token_refresh')
      .map((a: { timestamp?: number }) => Number(a.timestamp) * 1000)
      .filter((t: number) => Number.isFinite(t));
    return times.length ? Math.max(...times) : null;
  } catch { return null; }
}

async function all(db: any, entity: string, query: Record<string, unknown> = {}) {
  const rows = await db[entity].filter(query, '-created_date', READ_LIMIT);
  return Array.isArray(rows) ? rows : [];
}

const pick = (fields: { key: string }[], r: Record<string, unknown>) => Object.fromEntries(fields.map((fl) => [fl.key, r[fl.key] ?? null]));

// What a restore of these sheets would do, from what is in the app now.
export async function planRestore(db: any, sheets: Record<string, unknown>) {
  const [companies, vehicles, users, drivers] = await Promise.all([all(db, 'Company'), all(db, 'Vehicle'), all(db, 'User'), all(db, 'Driver')]);
  const companyIds = new Set(companies.map((c) => c.id));
  const vehicleIds = new Set(vehicles.map((v) => v.id));
  const userIds = new Set(users.map((u) => u.id));
  const plan: Record<string, any> = {};
  const read: Record<string, Record<string, unknown>[]> = {};
  for (const table of BACKUP_TABLES) {
    const rows = Array.isArray((sheets as any)?.[table.sheet]) ? (sheets as any)[table.sheet] : null;
    const result = rows ? readSheet(table, rows) : { records: [], problems: [] };
    read[table.entity] = result.records;
    plan[table.entity] = { sheet: table.sheet, in_file: rows !== null, add: [], changed: [], same: 0, problems: [...result.problems], notes: [] };
  }
  // Holders a card can belong to: in the app now, or coming back from this file.
  const holders = {
    driver: new Set(drivers.map((d) => d.id)), user: userIds,
    contact: new Set([...(await all(db, 'Contact')).map((c) => c.id), ...read.Contact.map((c) => c.id)]),
    cardholder: new Set([...(await all(db, 'CardHolder')).map((c) => c.id), ...read.CardHolder.map((c) => c.id)]),
  } as Record<string, Set<unknown>>;
  for (const table of BACKUP_TABLES) {
    const p = plan[table.entity];
    const current = await all(db, table.entity, table.filter || {});
    const byId = new Map(current.map((r) => [r.id, r]));
    const activeCards = table.entity === 'NfcCard' ? new Map(current.filter((c) => c.is_active).map((c) => [String(c.card_uid || '').toUpperCase(), c])) : null;
    const seen = new Set();
    for (const record of read[table.entity]) {
      const label = String(record.name || record.holder_name || record.full_name || record.card_uid || record.id);
      if (seen.has(record.id)) { p.problems.push({ id: record.id, reason: `${label}: the same ID is in the file twice` }); continue; }
      seen.add(record.id);
      if (record.company_id && !companyIds.has(record.company_id)) { p.problems.push({ id: record.id, reason: `${label}: their company is no longer in the app` }); continue; }
      if (table.entity === 'CompanyMembership' && !userIds.has(record.user_id)) { p.problems.push({ id: record.id, reason: `${label}: that app account no longer exists, so they need to sign up again` }); continue; }
      const out = { ...record };
      if (table.entity === 'CompanyMembership') out.scope = 'passenger';
      if (out.vehicle_id && !vehicleIds.has(out.vehicle_id)) { out.vehicle_id = null; p.notes.push(`${label}: their bus is no longer in the app, so they come back without one`); }
      if (table.entity === 'NfcCard') {
        const uid = String(out.card_uid);
        const other = activeCards!.get(uid);
        if (out.is_active && other && other.id !== out.id) { p.problems.push({ id: record.id, reason: `Card ${uid}: already works for ${other.holder_name || 'someone else'}, so this copy isn't put back` }); continue; }
        if (out.is_active) activeCards!.set(uid, out);
        if (out.holder_source && out.holder_id && !holders[String(out.holder_source)]?.has(out.holder_id)) p.notes.push(`Card ${uid}: ${label} isn't in the app any more; the card comes back with their name on it`);
      }
      const now = byId.get(record.id);
      if (!now) p.add.push(out);
      else {
        const diff = differences(table, out, now);
        if (diff.length) p.changed.push({ record: out, fields: diff, name: label });
        else p.same += 1;
      }
    }
  }
  return plan;
}

const summary = (plan: Record<string, any>) => Object.fromEntries(Object.entries(plan).map(([entity, p]) => [entity, {
  sheet: p.sheet, in_file: p.in_file, add: p.add.length, changed: p.changed.length, same: p.same,
  changed_list: p.changed.slice(0, 50).map((c: any) => ({ name: c.name, fields: c.fields })),
  problems: p.problems.slice(0, 50), problem_count: p.problems.length,
  notes: p.notes.slice(0, 50), note_count: p.notes.length,
}]));

export default async function(req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const session = await base44.auth.me().catch(() => null);
    if (!session) return Response.json({ error: 'Sign in required' }, { status: 401 });
    // Current role from the stored record, not from the session token.
    const user = await base44.asServiceRole.entities.User.get(session.id).catch(() => null);
    if (!user || user.role !== 'admin') return Response.json({ error: 'Administrators only' }, { status: 403 });
    const body = await req.json().catch(() => ({}));
    if (!['export', 'preview', 'restore'].includes(body?.action)) fail(400, 'Unknown action');
    const at = signedInAt(req);
    if (!at || Date.now() - at > RECENT_MS) fail(403, 'For safety, passenger backups need a fresh sign-in. Sign out, sign in again, and try within 30 minutes.', 'sign_in_again');
    // Their own operator's passengers only (shared/operators.ts).
    const db = forOperator(base44.asServiceRole.entities, user);
    const audit = (action: string, summaryText: string) => db.AuditLog.create({
      actor_email: user.email || '', actor_name: user.full_name || user.email || '', actor_role: 'admin',
      action, entity: 'PassengerBackup', record_id: '', page: '/admin/directory', summary: summaryText,
    }).catch(() => {});

    if (body.action === 'export') {
      const tables: Record<string, unknown[]> = {};
      for (const table of BACKUP_TABLES) {
        const rows = await all(db, table.entity, table.filter || {});
        tables[table.entity] = rows.map((r) => pick(table.fields, r));
      }
      const emails = new Map((await all(db, 'User')).map((u) => [u.id, u.email || '']));
      tables.CompanyMembership = (tables.CompanyMembership as Record<string, unknown>[]).map((m) => ({ ...m, user_email: emails.get(m.user_id) || '' }));
      const counts = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
      await audit('export', `Downloaded the passenger backup: ${counts.Contact} passengers, ${counts.NfcCard} bus cards (with full card numbers), ${counts.CardHolder} other card holders, ${counts.CompanyMembership} app passengers`);
      return Response.json({ exported_at: new Date().toISOString(), tables, counts });
    }

    const sheets = body.sheets;
    if (!sheets || typeof sheets !== 'object' || Array.isArray(sheets)) fail(400, 'Choose a backup file first');
    if (!BACKUP_TABLES.some((t) => Array.isArray(sheets[t.sheet]))) fail(400, "That file isn't a passenger backup: it has none of the Passengers, Bus cards, Other card holders or App passengers sheets.");
    const plan = await planRestore(db, sheets);
    if (body.action === 'preview') return Response.json({ plan: summary(plan) });

    const includeChanged = body.include_changed === true;
    const done: Record<string, { added: number; updated: number; failed: number }> = {};
    // Holders before their cards.
    for (const entity of ['Contact', 'CardHolder', 'CompanyMembership', 'NfcCard']) {
      const p = plan[entity];
      const d = { added: 0, updated: 0, failed: 0 };
      for (const record of p.add) {
        try { await db[entity].create(record); d.added += 1; } catch { d.failed += 1; }
      }
      if (includeChanged) {
        for (const { record } of p.changed) {
          const { id, ...rest } = record;
          try { await db[entity].update(id, rest); d.updated += 1; } catch { d.failed += 1; }
        }
      }
      done[entity] = d;
    }
    const total = (k: 'added' | 'updated' | 'failed') => Object.values(done).reduce((n, d) => n + d[k], 0);
    await audit('restore', `Restored from a passenger backup: ${total('added')} added, ${total('updated')} put back as they were${total('failed') ? `, ${total('failed')} couldn't be saved` : ''}`);
    return Response.json({ ok: true, done, plan: summary(plan) });
  } catch (error) {
    const e = error as { status?: number; message?: string; code?: string };
    const status = e?.status && e.status >= 400 && e.status < 600 ? e.status : 500;
    return Response.json({ error: status === 500 ? 'Something went wrong. Try again.' : e.message, ...(e.code ? { code: e.code } : {}) }, { status });
  }
}
