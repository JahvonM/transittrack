import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { hasMainAdminSwitch, isMainAdmin, MAIN_ADMINS_ONLY } from '../../shared/mainAdmin.ts';
import { operatorOf, viewingOperator } from '../../shared/operators.ts';
import { ACCESS_ROLES, accessGivenEmail, sendAccountEmail } from '../../shared/accountEmails.ts';
import { billingState, grenadaToday, isDay, monthStart, paidUntilAfter } from '../../shared/operatorBilling.ts';
import { cleanAccent, cleanDashboard, cleanPicture, cleanTheme } from '../../shared/dashboardLayout.ts';
import { ownerCodeIsSet, requireOwnerCode, setOwnerCode } from '../../shared/ownerCode.ts';
import { cleanCustomFields } from '../../shared/customFields.ts';

// Transport operators (docs/operators.md), Admin → Transport operators.
//
//   current                    anyone signed in: the operator they work in (for
//                              a main admin, the one they are looking at) and,
//                              for a main admin, every operator to switch to
//   list                       main admins: every operator with its counts
//   create { name, logo_url, accent_color, app_theme }
//                              main admins: a new operator, with its own
//                              colour and whole-app theme if given
//   update { operator_id, name, logo_url, status, accent_color, app_theme }
//   switch { operator_id, code }
//                              main admins: look at another operator, with
//                              the removal code every time ('' = back to
//                              their own, which never asks)
//   save_look { accent_color, app_theme, banner_url, dashboard, email_footer }
//   save_fields { fields }: the operator's own fields on jobs and passengers
//                              an admin of the operator (or a main admin
//                              looking at it): its colour, whole-app theme,
//                              dashboard picture and the office's dashboard
//                              layout
//   save_my_dashboard { dashboard | null }
//                              any admin: their own dashboard layout (null =
//                              back to the office's)
//   save_my_picture { banner_url }
//                              anyone signed in: their own dashboard picture,
//                              seen only by them ('' = back to the office's)
//   make_admin { operator_id, email }
//                              main admins: an existing account becomes an
//                              admin of that operator
//   update { …, plan_name, monthly_price, currency, billing_email, billing_note }
//   mark_paid { operator_id, months }
//                              main admins: billing (payments are taken
//                              outside the app; this records them)
//   code_status                main admins: whether the removal code is set
//   set_code { code, current_code }
//                              main admins: set the removal code, or change it
//                              with the current one (shared/ownerCode.ts)
//   close { operator_id, code }
//                              main admins, with the removal code: switch off
//                              its accounts, tablets and office displays and
//                              keep its records (tt_close_operator)
//   reopen { operator_id, code }
//                              switch back on what closing switched off
//   delete { operator_id, code, confirm_name }
//                              a closed operator, with the removal code and its
//                              name typed: everything of it, and its people's
//                              sign-ins (tt_delete_operator)
//
// McSween Transport, the default operator, can't be paused. A main admin's own
// account stays where it is: switching only changes what they look at.

const json = (body: unknown, status = 200) => Response.json(body, { status });
const fail = (status: number, message: string) => { throw Object.assign(new Error(message), { status }); };
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const clean = (value: unknown, max: number) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const emailOf = (value: unknown) => String(value ?? '').trim().toLowerCase();
// The account with this email, whatever its letter case.
const anyCase = (email: string) => ({ $regex: '^' + email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', $options: 'i' });

function logoOf(value: unknown) {
  const url = String(value ?? '').trim();
  if (!url) return '';
  if (url.length > 1000 || !/^https:\/\/[^\s"'<>]+$/i.test(url)) fail(400, 'That logo picture can’t be used. Upload it again.');
  return url;
}
const slugOf = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'operator';
const publicOperator = (o: any) => o ? { id: o.id, name: o.name || '', slug: o.slug || '', logo_url: o.logo_url || '', status: o.status || 'active', is_default: o.is_default === true, accent_color: o.accent_color || '', app_theme: o.app_theme || '', closed_at: o.status === 'closed' ? o.closed_at || '' : '' } : null;
// What anyone may know of their own operator: its name and logo for the app's
// logo spots, its colour and dashboard picture, the office's dashboard layout,
// and whether it is paused.
const brandOf = (o: any) => o ? {
  id: o.id, name: o.name || '', logo_url: o.logo_url || '', status: o.status || 'active', is_default: o.is_default === true,
  accent_color: o.accent_color || '', app_theme: o.app_theme || '', banner_url: o.banner_url || '', dashboard: cleanDashboard(o.dashboard),
  email_footer: o.email_footer || '',
} : null;
// What main admins see of an operator's billing.
const billingOf = (o: any, today: string) => ({
  plan_name: o.plan_name || '', monthly_price: typeof o.monthly_price === 'number' ? o.monthly_price : null,
  currency: o.currency || 'XCD', billing_email: o.billing_email || '', billing_note: o.billing_note || '',
  paid_until: isDay(o.paid_until) ? o.paid_until : '', billing_state: o.is_default === true ? 'none' : billingState(o.paid_until, today),
});

async function count(db: any, entity: string, query: any) {
  let n = 0;
  for (let skip = 0; skip < 20000; skip += 500) {
    const rows = await db[entity].filter(query, '-created_date', 500, skip).catch(() => []);
    n += rows.length;
    if (rows.length < 500) break;
  }
  return n;
}

export default async function (req: Request) {
  try {
    if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
    const base44 = createClientFromRequest(req), db = base44.asServiceRole.entities;
    const session = await base44.auth.me().catch(() => null);
    if (!session) return json({ error: 'Sign in required' }, 401);
    const user = await db.User.get(session.id).catch(() => null);
    if (!user || user.id !== session.id || user.disabled === true) return json({ error: 'Sign in required' }, 401);
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');
    const all = async () => (await db.TransportOperator.list('created_date', 500)).filter((o: any) => o?.id);
    const load = async (id: unknown) => {
      if (typeof id !== 'string' || !ID.test(id)) fail(400, 'Choose an operator');
      const row = await db.TransportOperator.get(id).catch(() => null);
      if (!row) fail(404, 'Operator not found');
      return row;
    };
    const audit = (summary: string, recordId = '') => db.AuditLog.create({
      action: 'update', entity: 'TransportOperator', record_id: recordId, page: '/admin/operators',
      actor_email: user.email || '', actor_name: user.display_name || user.full_name || '', actor_role: user.role, summary,
    }).catch(() => {});

    if (action === 'current') {
      const id = operatorOf(user) || (typeof user.operator_id === 'string' ? user.operator_id : '');
      let mine = id ? await db.TransportOperator.get(id).catch(() => null) : null;
      if (!mine) mine = (await all()).find((o: any) => o.is_default === true) || null;
      const result: any = { operator: brandOf(mine), main_admin: isMainAdmin(user), my_banner: user.my_banner_url || '' };
      if (user.role === 'admin') {
        result.my_dashboard = cleanDashboard(user.dashboard_layout);
        result.custom_fields = cleanCustomFields(mine?.custom_fields);
        result.can_edit_look = !!mine && (operatorOf(user) === mine.id || (isMainAdmin(user) && !operatorOf(user)));
      }
      if (isMainAdmin(user)) {
        result.viewing = viewingOperator(user) || '';
        result.home = user.operator_id || '';
        result.operators = (await all()).map(publicOperator);
      }
      return json(result);
    }

    if (action === 'save_my_dashboard') {
      if (user.role !== 'admin') return json({ error: 'Administrators only' }, 403);
      const dashboard = body.dashboard == null ? null : cleanDashboard(body.dashboard);
      if (body.dashboard != null && !dashboard) fail(400, 'Send the dashboard sections');
      await db.User.update(user.id, { dashboard_layout: dashboard });
      return json({ my_dashboard: dashboard });
    }

    if (action === 'save_my_picture') {
      const banner = cleanPicture(body.banner_url);
      await db.User.update(user.id, { my_banner_url: banner });
      return json({ my_banner: banner });
    }

    // The operator's own fields on jobs and passengers (shared/customFields.ts).
    if (action === 'save_fields') {
      if (user.role !== 'admin') return json({ error: 'Administrators only' }, 403);
      const id = operatorOf(user) || (isMainAdmin(user) ? (await all()).find((o: any) => o.is_default === true)?.id : '');
      if (!id) fail(403, 'Your account has no transport operator');
      const row = await load(id);
      if (!Array.isArray(body.fields)) fail(400, 'Send the fields');
      const fields = cleanCustomFields(body.fields);
      if (body.fields.length && fields.length < body.fields.filter((f: any) => f && typeof f === 'object').length) fail(400, 'Each field needs a name, and a list needs at least one choice');
      await db.TransportOperator.update(row.id, { custom_fields: fields });
      await audit(`Changed ${row.name}'s custom fields: ${fields.map((f) => f.label).join(', ') || 'none'}`, row.id);
      return json({ custom_fields: fields });
    }

    if (action === 'save_look') {
      if (user.role !== 'admin') return json({ error: 'Administrators only' }, 403);
      const id = operatorOf(user) || (isMainAdmin(user) ? (await all()).find((o: any) => o.is_default === true)?.id : '');
      if (!id) fail(403, 'Your account has no transport operator');
      const row = await load(id);
      const patch: any = {};
      if (body.accent_color !== undefined) patch.accent_color = cleanAccent(body.accent_color);
      if (body.app_theme !== undefined) patch.app_theme = cleanTheme(body.app_theme);
      if (body.banner_url !== undefined) patch.banner_url = cleanPicture(body.banner_url);
      // One line under every account email (shared/emailBrand.ts), e.g. a phone number.
      if (body.email_footer !== undefined) patch.email_footer = String(body.email_footer ?? '').replace(/[\u0000-\u001F\u007F<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
      if (body.dashboard !== undefined) {
        patch.dashboard = body.dashboard == null ? null : cleanDashboard(body.dashboard);
        if (body.dashboard != null && !patch.dashboard) fail(400, 'Send the dashboard sections');
      }
      if (!Object.keys(patch).length) return json({ operator: brandOf(row) });
      const saved = await db.TransportOperator.update(row.id, patch);
      const what = [patch.accent_color !== undefined && 'colour', patch.app_theme !== undefined && 'theme', patch.banner_url !== undefined && 'dashboard picture', patch.dashboard !== undefined && 'dashboard layout', patch.email_footer !== undefined && 'email footer'].filter(Boolean).join(', ');
      await audit(`Changed ${saved.name || row.name}'s look: ${what}`, row.id);
      return json({ operator: brandOf(saved) });
    }

    if (!isMainAdmin(user)) return json({ error: MAIN_ADMINS_ONLY }, 403);

    if (action === 'list') {
      const rows = await all();
      const today = grenadaToday(), since = monthStart(today);
      const operators = [];
      for (const o of rows) {
        // Trips this month, counted from the newest back to the 1st.
        let trips = 0;
        for (let skip = 0; skip < 20000; skip += 500) {
          const page = await db.Trip.filter({ operator_id: o.id }, '-created_date', 500, skip).catch(() => []);
          const recent = page.filter((t: any) => String(t.created_date || '').slice(0, 10) >= since);
          trips += recent.length;
          if (page.length < 500 || recent.length < page.length) break;
        }
        operators.push({
          ...publicOperator(o),
          ...billingOf(o, today),
          admins: await count(db, 'User', { role: 'admin', operator_id: o.id }),
          companies: await count(db, 'Company', { operator_id: o.id }),
          buses: await count(db, 'Vehicle', { operator_id: o.id }),
          drivers: await count(db, 'Driver', { operator_id: o.id }),
          passengers: await count(db, 'CompanyMembership', { operator_id: o.id, scope: 'passenger', active: true }),
          trips_this_month: trips,
        });
      }
      return json({ operators, viewing: viewingOperator(user) || '', home: user.operator_id || '' });
    }

    if (action === 'create') {
      const name = clean(body.name, 80);
      if (name.length < 2) fail(400, "Give the operator's name");
      const rows = await all();
      if (rows.some((o: any) => clean(o.name, 80).toLowerCase() === name.toLowerCase())) fail(409, 'An operator with that name already exists');
      const base = slugOf(name);
      let slug = base;
      for (let n = 2; rows.some((o: any) => o.slug === slug); n++) slug = `${base}-${n}`;
      // Its own colour and whole-app theme from the start, when given.
      const look: any = {};
      if (body.accent_color) look.accent_color = cleanAccent(body.accent_color);
      if (body.app_theme) look.app_theme = cleanTheme(body.app_theme);
      const created = await db.TransportOperator.create({ name, slug, logo_url: logoOf(body.logo_url), status: 'active', is_default: false, ...look });
      await audit(`Added transport operator: ${name}`, created.id);
      return json({ operator: publicOperator(created) });
    }

    if (action === 'update') {
      const row = await load(body.operator_id);
      const patch: any = {};
      if (body.name !== undefined) {
        const name = clean(body.name, 80);
        if (name.length < 2) fail(400, "Give the operator's name");
        if ((await all()).some((o: any) => o.id !== row.id && clean(o.name, 80).toLowerCase() === name.toLowerCase())) fail(409, 'An operator with that name already exists');
        patch.name = name;
      }
      if (body.logo_url !== undefined) patch.logo_url = logoOf(body.logo_url);
      if (body.accent_color !== undefined) patch.accent_color = cleanAccent(body.accent_color);
      if (body.app_theme !== undefined) patch.app_theme = cleanTheme(body.app_theme);
      if (body.status !== undefined) {
        if (!['active', 'suspended'].includes(body.status)) fail(400, 'Choose active or paused');
        if (row.status === 'closed') fail(409, 'That operator is closed. Reopen it first.');
        if (body.status === 'suspended' && row.is_default === true) fail(409, "McSween Transport can't be paused");
        patch.status = body.status;
      }
      // Billing details (not for McSween Transport, the platform owner).
      const billing = ['plan_name', 'monthly_price', 'currency', 'billing_email', 'billing_note'].some((k) => body[k] !== undefined);
      if (billing && row.is_default === true) fail(409, "McSween Transport doesn't have a plan");
      if (body.plan_name !== undefined) patch.plan_name = clean(body.plan_name, 60);
      if (body.monthly_price !== undefined) {
        const price = body.monthly_price === '' || body.monthly_price === null ? null : Number(body.monthly_price);
        if (price !== null && (!Number.isFinite(price) || price < 0 || price > 1_000_000)) fail(400, 'Enter a monthly price');
        // To the cent, rounding half up on the decimal digits (650.555 is 650.56).
        const cents = Math.round(Number(`${price}e2`));
        patch.monthly_price = price === null ? null : (Number.isFinite(cents) ? cents : Math.round(price * 100)) / 100;
      }
      if (body.currency !== undefined) {
        const currency = String(body.currency || '').trim().toUpperCase();
        if (!/^[A-Z]{3}$/.test(currency)) fail(400, 'Use a three-letter currency, like XCD or USD');
        patch.currency = currency;
      }
      if (body.billing_email !== undefined) {
        const email = emailOf(body.billing_email);
        if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200)) fail(400, 'Enter a billing email address');
        patch.billing_email = email;
      }
      if (body.billing_note !== undefined) patch.billing_note = clean(body.billing_note, 300);
      if (!Object.keys(patch).length) return json({ operator: publicOperator(row) });
      const saved = await db.TransportOperator.update(row.id, patch);
      const what = [patch.name !== undefined && 'name', patch.logo_url !== undefined && 'logo', patch.accent_color !== undefined && 'colour', patch.app_theme !== undefined && 'theme', patch.status !== undefined && (patch.status === 'suspended' ? 'paused' : 'active'), billing && 'billing'].filter(Boolean).join(', ');
      await audit(`Changed transport operator ${saved.name || row.name}: ${what}`, row.id);
      return json({ operator: publicOperator(saved) });
    }

    if (action === 'mark_paid') {
      const row = await load(body.operator_id);
      if (row.is_default === true) fail(409, "McSween Transport doesn't have a plan");
      const months = Number(body.months ?? 1);
      if (!Number.isInteger(months) || months < 1 || months > 12) fail(400, 'Choose 1 to 12 months');
      const paidUntil = paidUntilAfter(row.paid_until, months, grenadaToday());
      const saved = await db.TransportOperator.update(row.id, { paid_until: paidUntil });
      await audit(`Recorded ${months} month${months === 1 ? '' : 's'} paid for ${row.name}: paid until ${paidUntil}`, row.id);
      return json({ operator: { ...publicOperator(saved), ...billingOf(saved, grenadaToday()) } });
    }

    if (action === 'code_status') return json({ set: await ownerCodeIsSet(db) });

    if (action === 'set_code') {
      const result = await setOwnerCode(db, { code: body.code, current: body.current_code, by: user.display_name || user.full_name || '' });
      await audit(result === 'set' ? 'Set the removal code for transport operators' : 'Changed the removal code for transport operators');
      return json({ ok: true, set: true });
    }

    if (action === 'close' || action === 'reopen' || action === 'delete') {
      const row = await load(body.operator_id);
      if (row.is_default === true) fail(409, `McSween Transport can’t be ${action === 'delete' ? 'deleted' : 'closed'}`);
      if (action === 'close' && row.status === 'closed') fail(409, 'That operator is already closed');
      if (action === 'reopen' && row.status !== 'closed') fail(409, 'That operator isn’t closed');
      if (action === 'delete') {
        if (row.status !== 'closed') fail(409, 'Close the operator first');
        if (clean(body.confirm_name, 80).toLowerCase() !== clean(row.name, 80).toLowerCase()) fail(400, `Type the operator’s name, ${row.name}, to delete it`);
      }
      await requireOwnerCode(db, body.code);
      const by = user.display_name || user.full_name || '';
      const result = await base44.asServiceRole.operatorLifecycle(row.id, action, by);
      if (action === 'close') {
        await audit(`Closed transport operator ${row.name}: ${result.accounts} accounts and ${result.devices} tablets or displays switched off, records kept`, row.id);
        return json({ ok: true, accounts: result.accounts, devices: result.devices });
      }
      if (action === 'reopen') {
        await audit(`Reopened transport operator ${row.name}: ${result.accounts} accounts and ${result.devices} tablets or displays switched back on`, row.id);
        return json({ ok: true, accounts: result.accounts, devices: result.devices });
      }
      // Deleted: now its people's sign-ins, so their emails can sign up again.
      let signInsLeft = 0;
      for (const id of Array.isArray(result.sign_ins) ? result.sign_ins : []) {
        if (!(await base44.asServiceRole.deleteSignIn(String(id)).catch(() => false))) signInsLeft++;
      }
      await audit(`Deleted transport operator ${row.name} and everything of it: ${result.total} records${signInsLeft ? `, ${signInsLeft} sign-ins left to remove` : ''}`, row.id);
      return json({ ok: true, deleted: result.total || 0, sign_ins_left: signInsLeft });
    }

    if (action === 'switch') {
      const looked = body.operator_id === '' || body.operator_id === null || body.operator_id === user.operator_id ? null : await load(body.operator_id);
      if (looked?.status === 'closed') fail(409, 'That operator is closed. Reopen it to look at it.');
      const target = looked ? looked.id : '';
      // Each move to another operator's records takes the owner's removal
      // code (the same wrong-try limit as closing one); going back doesn't.
      if (target && target !== (user.viewing_operator_id || '')) await requireOwnerCode(db, body.code);
      if ((user.viewing_operator_id || '') !== target) await db.User.update(user.id, { viewing_operator_id: target || null });
      await audit(target ? `Looking at another transport operator` : 'Back to their own transport operator', target);
      return json({ ok: true, viewing: target });
    }

    if (action === 'make_admin') {
      const row = await load(body.operator_id);
      if (row.status === 'closed') fail(409, 'That operator is closed. Reopen it first.');
      const email = emailOf(body.email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) fail(400, 'Enter their email address');
      const people = (await db.User.filter({ email: anyCase(email) }, '-updated_date', 5)).filter((u: any) => emailOf(u.email) === email);
      // Accounts can carry the same email in another case; the newest wins.
      const target = people[0];
      if (!target) fail(404, 'No account with that email yet. Look at that operator, then create it in Users.');
      if (hasMainAdminSwitch(target)) fail(409, 'That is a main admin. Main admins stay with McSween Transport and switch to look at an operator.');
      if (target.disabled === true) fail(409, 'That account is switched off');
      const wasAdmin = target.role === 'admin';
      if (target.id === user.id) fail(409, 'Choose someone else');
      await db.User.update(target.id, { role: 'admin', operator_id: row.id, viewing_operator_id: null });
      await audit(`Made ${target.display_name || target.full_name || 'an account'} an admin of ${row.name}`, row.id);
      let emailed = false;
      if ((!wasAdmin || target.operator_id !== row.id) && ACCESS_ROLES.includes('admin')) {
        const sent = await sendAccountEmail(base44, 'access_given', target.email, accessGivenEmail({ name: target.display_name || target.full_name, role: 'admin' }));
        emailed = sent.sent > 0;
      }
      return json({ ok: true, emailed, user_id: target.id });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (error) {
    const status = Number((error as any)?.status ?? (error as any)?.response?.status) || 500;
    return json({ error: status < 500 ? (error as Error).message : 'Could not complete that. Try again.' }, status >= 400 && status <= 599 ? status : 500);
  }
}
