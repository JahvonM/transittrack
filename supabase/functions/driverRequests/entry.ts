import { createClientFromRequest } from '../_shared/base44-compat.ts';
import { forOperator } from '../_shared/operators.ts';
import { secrets } from '../_shared/base44-compat.ts';
import { phoneTokensForDriver } from '../_shared/driverPhone.ts';
import { sendPushToTokens } from '../_shared/fcm.ts';
import { pushWithPolicy } from '../_shared/notificationPolicy.ts';
import { expenseLabel, expenseSummary } from '../_shared/driverExpenses.ts';
import { coverChoices, coverDates, grenadaMinute } from '../_shared/driverCover.ts';
import { busRunsOn, clockText } from '../_shared/staffSchedule.ts';
import { scheduleRows } from '../_shared/staffScheduleData.ts';

// Day-off and swap requests from the driver phone app: administrators (and a
// company's own approved manager, for that company only) see them and answer.
// The driver hears the answer on their phone.
//   action 'expenses': drivers' expenses (shared/driverExpenses.ts);
//   'decide_expense' { expense_id, decision, note }; 'expense_receipt'
//   { expense_id }: a one-minute link to the receipt photo.
//   action 'cover' { request_id }: for a day off, what the driver's bus has to
//   do each day and which of the company's other drivers are free then
//   (shared/driverCover.ts). A suggestion only; nothing is reassigned.

function fail(status, message) { throw Object.assign(new Error(message), { status }); }
function sanitize(value) {
  if (value == null) return '';
  return String(value).replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').replace(/[<>]/g, '').trim();
}
async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
async function liveMembership(base44, row, companyReads = new Map()) {
  if (!row.expires_at && !row.code_hash) return true;
  if (!row.code_hash || (row.scope !== 'passenger' && !(Date.parse(row.expires_at) > Date.now()))) return false;
  if (!companyReads.has(row.company_id)) companyReads.set(row.company_id, base44.asServiceRole.entities.Company.get(row.company_id).catch(()=>null));
 const company=await companyReads.get(row.company_id);
  return !!company && row.code_hash === await digest(company.access_code || '');
}
// Which companies this person may answer for; null means every company.
async function answerableCompanies(base44, user) {
  if (user.role === 'admin') return null;
  if (user.role !== 'company') fail(403, 'Administrators only');
  const rows = await base44.asServiceRole.entities.CompanyMembership.filter({ user_id: user.id, active: true }, '-updated_date', 100);
  const ids = [];
  const companyReads=new Map();for (const row of rows) if (row.scope === 'manager' && await liveMembership(base44,row,companyReads)) ids.push(row.company_id);
  if (!ids.length) fail(403, 'Approved company membership required');
  return ids;
}
const summary = (r) => ({
  id: r.id, company_id: r.company_id, company_name: sanitize(r.company_name), driver_id: r.driver_id, driver_name: sanitize(r.driver_name),
  kind: r.kind, start_date: r.start_date, end_date: r.end_date || r.start_date, swap_with_name: sanitize(r.swap_with_name),
  note: sanitize(r.note), status: r.status || 'pending', decided_by_name: sanitize(r.decided_by_name), decided_at: r.decided_at || null,
  decision_note: sanitize(r.decision_note), created_date: r.created_date || null,
});

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const session = await base44.auth.me().catch(() => null);
    if (!session) return Response.json({ error: 'Sign in required' }, { status: 401 });
    // Current role from the stored record, not from the session token.
    const user = await base44.asServiceRole.entities.User.get(session.id).catch(() => null);
    if (!user) return Response.json({ error: 'Sign in required' }, { status: 401 });
    const companies = await answerableCompanies(base44, user);
    // An admin answers their own operator's drivers only (shared/operators.ts).
    const db = forOperator(base44.asServiceRole.entities, user);
    const body = await req.json().catch(() => ({}));
    const allowed = (r) => companies === null || companies.includes(r.company_id);

    if (body.action === 'list') {
      const rows = await db.DriverRequest.list('-created_date', 300);
      return Response.json({ requests: rows.filter(allowed).map(summary) });
    }

    if (body.action === 'decide') {
      const decision = body.decision === 'approved' ? 'approved' : body.decision === 'declined' ? 'declined' : '';
      if (!decision) fail(400, 'Approve or decline');
      const row = typeof body.request_id === 'string' ? await db.DriverRequest.get(body.request_id).catch(() => null) : null;
      if (!row || !allowed(row)) fail(404, 'Request not found');
      if (row.status !== 'pending') fail(409, row.status === 'cancelled' ? 'The driver cancelled this request' : 'This request was already answered');
      const note = sanitize(body.note).slice(0, 500);
      const updated = await db.DriverRequest.update(row.id, {
        status: decision, decided_by_name: sanitize(user.full_name || user.email), decided_at: new Date().toISOString(), decision_note: note,
      });
      try {
        const serviceAccountJson = secrets.get('FIREBASE_SERVICE_ACCOUNT');
        const driver = await db.Driver.get(row.driver_id).catch(() => null);
        if (serviceAccountJson && driver && driver.company_id === row.company_id) {
          const when = row.start_date === (row.end_date || row.start_date) ? row.start_date : `${row.start_date} to ${row.end_date}`;
          const payload = {
            title: `${row.kind === 'swap' ? 'Swap' : 'Day off'} ${decision === 'approved' ? 'approved' : 'declined'}`,
            body: `${when}${note ? `: ${note.slice(0, 160)}` : ''}`,
            data: { type: 'driver_request', request_id: row.id, status: decision },
          };
          await pushWithPolicy(base44, 'request_decision', await phoneTokensForDriver(base44, driver), payload,
            (list) => sendPushToTokens(serviceAccountJson, list, payload, '/driver-phone/me'), { companyId: row.company_id });
        }
      } catch { /* the answer is saved; the alert is best effort */ }
      return Response.json({ ok: true, request: summary({ ...row, ...updated }) });
    }

    if (body.action === 'expenses') {
      const rows = await db.DriverExpense.list('-created_date', 300).catch(() => []);
      return Response.json({ expenses: rows.filter(allowed).map(expenseSummary) });
    }

    if (body.action === 'expense_receipt') {
      const row = typeof body.expense_id === 'string' ? await db.DriverExpense.get(body.expense_id).catch(() => null) : null;
      if (!row || !allowed(row)) fail(404, 'Expense not found');
      if (!row.receipt_uri) fail(404, 'No receipt photo');
      const signed = await base44.asServiceRole.integrations.Core.CreateFileSignedUrl({ file_uri: row.receipt_uri, expires_in: 60 });
      if (!signed?.signed_url) fail(502, 'The receipt could not be opened');
      return Response.json({ url: signed.signed_url });
    }

    if (body.action === 'decide_expense') {
      const decision = body.decision === 'approved' ? 'approved' : body.decision === 'declined' ? 'declined' : '';
      if (!decision) fail(400, 'Approve or decline');
      const row = typeof body.expense_id === 'string' ? await db.DriverExpense.get(body.expense_id).catch(() => null) : null;
      if (!row || !allowed(row)) fail(404, 'Expense not found');
      if (row.status !== 'pending') fail(409, row.status === 'cancelled' ? 'The driver cancelled this expense' : 'This expense was already answered');
      const note = sanitize(body.note).slice(0, 300);
      const updated = await db.DriverExpense.update(row.id, { status: decision, decided_by_name: sanitize(user.full_name || user.email), decided_at: new Date().toISOString(), decision_note: note });
      try {
        const serviceAccountJson = secrets.get('FIREBASE_SERVICE_ACCOUNT');
        const driver = await db.Driver.get(row.driver_id).catch(() => null);
        if (serviceAccountJson && driver && driver.company_id === row.company_id) {
          const payload = {
            title: `Expense ${decision}`,
            body: `${expenseLabel(row.kind)} ${row.currency || 'XCD'} ${Number(row.amount).toFixed(2)}${note ? `: ${note.slice(0, 160)}` : ''}`,
            data: { type: 'driver_expense', expense_id: row.id, status: decision },
          };
          await pushWithPolicy(base44, 'expense_decision', await phoneTokensForDriver(base44, driver), payload,
            (list) => sendPushToTokens(serviceAccountJson, list, payload, '/driver-phone/expenses'), { companyId: row.company_id });
        }
      } catch { /* the answer is saved; the alert is best effort */ }
      return Response.json({ ok: true, expense: expenseSummary({ ...row, ...updated }) });
    }

    if (body.action === 'cover') {
      const row = typeof body.request_id === 'string' ? await db.DriverRequest.get(body.request_id).catch(() => null) : null;
      if (!row || !allowed(row)) fail(404, 'Request not found');
      if (row.kind !== 'day_off') fail(400, 'Cover is for day-off requests');
      const dates = coverDates(row.start_date, row.end_date || row.start_date);
      if (!dates.length) fail(400, 'This request has no dates');
      const companyId = row.company_id;
      const [drivers, vehicles, rows, offs, trips] = await Promise.all([
        db.Driver.filter({ company_id: companyId }, 'full_name', 500),
        db.Vehicle.filter({ company_id: companyId }, 'name', 500),
        scheduleRows(db, companyId),
        db.DriverRequest.filter({ company_id: companyId, kind: 'day_off', status: 'approved' }, '-created_date', 500).catch(() => []),
        db.Trip.filter({ company_id: companyId, scheduled_time: { $gte: `${dates[0]}T04:00:00Z`, $lt: new Date(Date.parse(`${dates[dates.length - 1]}T04:00:00Z`) + 86_400_000).toISOString() } }, 'scheduled_time', 1000).catch(() => []),
      ]);
      const norm = (v) => String(v || '').trim().toLowerCase();
      const busesOf = (d) => vehicles.filter((v) => v.company_id === companyId && (v.driver_id === d.id || (!v.driver_id && v.driver_email && norm(v.driver_email) === norm(d.email))));
      const workOn = (buses, date) => {
        const out = [];
        for (const bus of buses) {
          for (const r of busRunsOn({ shifts: rows.shifts, date, changes: rows.changes, busId: bus.id, roadStops: null })) {
            if (r.depart == null) continue;
            out.push({ label: `${bus.name || 'Bus'} ${r.direction === 'to_work' ? 'pickup' : 'drop-off'} run ${clockText(r.depart)}`, start: r.depart, end: (r.arrive ?? r.depart + 60) });
          }
          for (const t of trips) {
            if (t.vehicle_id !== bus.id || ['cancelled', 'completed'].includes(t.status)) continue;
            const start = grenadaMinute(t.scheduled_time, date);
            if (start == null) continue;
            const endAt = grenadaMinute(t.end_time, date);
            out.push({ label: `${bus.name || 'Bus'} job ${clockText(start)}${t.client_name ? ` (${sanitize(t.client_name).slice(0, 40)})` : ''}`, start, end: endAt != null && endAt > start ? endAt : start + (t.job_type === 'hotel_tour' ? 240 : t.job_type?.startsWith('airport') ? 90 : 60) });
          }
        }
        return out.sort((a, b) => a.start - b.start);
      };
      const offOn = (d, date) => offs.some((o) => o.id !== row.id && o.driver_id === d.id && o.start_date <= date && (o.end_date || o.start_date) >= date);
      const off = drivers.find((d) => d.id === row.driver_id);
      const myBuses = off ? busesOf(off) : [];
      const others = drivers.filter((d) => d.id !== row.driver_id && d.company_id === companyId);
      const days = dates.map((date) => {
        const work = workOn(myBuses, date);
        const choices = work.length ? coverChoices(work, others.map((d) => ({ id: d.id, name: sanitize(d.full_name) || 'Driver', phone: sanitize(d.phone), off: offOn(d, date), work: workOn(busesOf(d), date) }))) : { free: [], busy: [] };
        return { date, work, ...choices };
      });
      return Response.json({ driver_name: sanitize(row.driver_name), buses: myBuses.map((b) => sanitize(b.name) || 'Bus'), days });
    }

    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    const status = error?.status && error.status >= 400 && error.status < 600 ? error.status : 500;
    return Response.json({ error: status === 500 ? 'Something went wrong. Try again.' : error.message }, { status });
  }
}
