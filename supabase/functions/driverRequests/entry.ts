import { createClientFromRequest } from '../_shared/base44-compat.ts';
import { forOperator } from '../_shared/operators.ts';
import { secrets } from '../_shared/base44-compat.ts';
import { phoneTokensForDriver } from '../_shared/driverPhone.ts';
import { sendPushToTokens } from '../_shared/fcm.ts';
import { pushWithPolicy } from '../_shared/notificationPolicy.ts';
import { expenseLabel, expenseSummary } from '../_shared/driverExpenses.ts';

// Day-off and swap requests from the driver phone app: administrators (and a
// company's own approved manager, for that company only) see them and answer.
// The driver hears the answer on their phone.
//   action 'expenses': drivers' expenses (shared/driverExpenses.ts);
//   'decide_expense' { expense_id, decision, note }; 'expense_receipt'
//   { expense_id }: a one-minute link to the receipt photo.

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

    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    const status = error?.status && error.status >= 400 && error.status < 600 ? error.status : 500;
    return Response.json({ error: status === 500 ? 'Something went wrong. Try again.' : error.message }, { status });
  }
}
