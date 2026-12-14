import { createClientFromRequest } from '../_shared/base44-compat.ts';
import { operatorOf } from '../_shared/operators.ts';

// Supabase implements this extension as one database transaction. Base44 has
// no equivalent transaction API: never fall back to sequential entity writes.
export default async function(req: Request) {
  try {
    if (req.method !== 'POST') return Response.json({error:'POST required'}, {status:405});
    const api = createClientFromRequest(req);
    const actor = await api.auth.me();
    if (!actor || actor.role !== 'admin' || actor.disabled) return Response.json({error:'Admin required'}, {status:403});
    const body = await req.json();
    const {company_id, action = 'delete'} = body;
    if (typeof company_id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(company_id) || !['delete','recover'].includes(action))
      return Response.json({error:'Valid company_id and action required'}, {status:400});
    // Only a company of the admin's own operator (shared/operators.ts): one that
    // exists, or the records a removed one left behind.
    const op = operatorOf(actor);
    if (op) {
      const db = (api.asServiceRole as any).entities;
      const company = await db.Company.get(company_id).catch(() => null);
      const theirs = (row: any) => !row?.operator_id || row.operator_id === op;
      if (company && !theirs(company)) return Response.json({error:'Company not found'}, {status:404});
      if (!company) for (const name of ['Vehicle','Route','Driver','Contact','CompanyMembership','KioskDevice','NfcCard','CardHolder']) {
        const rows = await db[name].filter({company_id}, '-created_date', 200).catch(() => []);
        if (rows.some((row: any) => !theirs(row))) return Response.json({error:'Company not found'}, {status:404});
      }
    }
    const lifecycle = (api.asServiceRole as any).companyLifecycle;
    if (typeof lifecycle !== 'function') return Response.json({error:'Transactional company cleanup is unavailable on this backend'}, {status:503});
    return Response.json(await lifecycle(actor.id, company_id, action));
  } catch (error) {
    const status = Number((error as any)?.status) || 500;
    return Response.json({error:status < 500 ? (error as Error).message : 'Company cleanup was not confirmed. Refresh and retry; no partial cleanup is committed.'}, {status});
  }
}
