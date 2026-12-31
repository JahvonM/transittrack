import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { forOperator } from '../../shared/operators.ts';
import { riderMembershipLive } from '../../shared/routeRiders.ts';
import { addDays, clockText, cleanDates, cleanDays, cleanShift, cleanWarnPct, DAY_TYPES, DIRECTIONS, grenadaHolidays, holidaysFor, scheduleToday, validDate } from '../../shared/staffSchedule.ts';
import { busLoads, busRoad, busSchedule, busWeek, changedDays, changeLine, daySignature, NOTICE_DAYS, riderDays, riderWeek, scheduleRows, shiftPreviews, suggestStopTimes } from '../../shared/staffScheduleData.ts';
import { sendPushToTokens } from '../../shared/fcm.ts';
import { pushWithPolicy } from '../../shared/notificationPolicy.ts';
import { secrets } from 'base44:runtime';
import { validMonth } from '../../shared/hotelReport.ts';
import { hotelReportSettings, monthReport } from '../../shared/hotelReportData.ts';
import { hotelReportEmail, sendAccountEmail } from '../../shared/accountEmails.ts';
import { cleanStaffHome } from '../../shared/staffHome.ts';

// Staff shift schedule (see shared/staffSchedule.ts).
//
//  action 'load' (admin, or a company manager for their own company):
//    the company's shifts with each run's stop times per kind of day, its
//    staff with the shift they work each weekday, its buses and workplaces,
//    and this year's and next year's holidays with the company's changes.
//    Admins get the list of their operator's companies too.
//  action 'save_shift' / 'delete_shift', 'save_assignment', 'save_date',
//    'save_holiday' / 'delete_holiday' (same people): change those.
//  action 'notify_staff': phone alert to each staff member whose next 14
//    days changed since they were last told (load lists them as `notices`).
//  action 'bus_week' { bus_id, from }: a bus's 7 days of runs, to print.
//  action 'suggest' { shift_id, direction, day_type }: stop times from
//    riders' real taps over the last 4 weeks.
//  action 'month_report' { month: 'YYYY-MM' }: the hotel's month of staff
//    transport (shared/hotelReport.ts): rides, each bus and run against the
//    timetable, no-shows, SOS and problems.
//  action 'email_month_report' { month, to }: that report by email.
//  action 'report_settings' { email, auto }: send last month's report to that
//    address on the 1st of every month (functions hotelReports).
//  action 'home_layout' { sections }: the cards on this hotel's staff app
//    home, in order, each shown or hidden (shared/staffHome.ts).
//  action 'load_settings' { warn_pct }: when a run counts as nearly full.
//  action 'bus_loads' { days }: full and nearly full runs across the companies
//    this person manages (Admin → Overview's Needs attention).
//    load, save_assignment and save_date also return the company's `loads`.
//  action 'mine' (staff / passenger): their next 7 days: shift, pickup time
//    and stop, drop-off time. Only their own stop, never anyone else's.

function fail(status, message) { throw Object.assign(new Error(message), { status }); }
const norm = (v) => String(v || '').trim().toLowerCase();
const idOk = (v) => typeof v === 'string' && v.length > 0 && v.length <= 200;

async function managedCompanies(db, user) {
  if (user.role === 'admin') return null; // all
  if (user.role !== 'company') return [];
  const rows = await db.CompanyMembership.filter({ user_id: user.id, active: true, scope: 'manager' }, '-updated_date', 100);
  const ids = [];
  const codes = new Map();
  for (const row of rows) if (row.user_id === user.id && row.scope === 'manager' && await riderMembershipLive(db, row, codes)) ids.push(row.company_id);
  return ids;
}

// Everyone who rides with the company: app accounts (with their directory
// card when there is one) and directory cards on their own.
async function companyPeople(db, companyId, buses) {
  const [memberships, contacts] = await Promise.all([
    db.CompanyMembership.filter({ company_id: companyId, scope: 'passenger', active: true }, '-updated_date', 5000),
    db.Contact.filter({ company_id: companyId }, '-updated_date', 5000),
  ]);
  const codes = new Map();
  const live = [];
  for (const row of memberships) if (row.company_id === companyId && row.user_id && await riderMembershipLive(db, row, codes)) live.push(row);
  const ids = [...new Set(live.map((m) => m.user_id))];
  const users = ids.length ? await db.User.filter({ id: { $in: ids } }, '-updated_date', 5000) : [];
  const cards = contacts.filter((c) => c.company_id === companyId && (!c.type || ['staff', 'passenger'].includes(c.type)));
  const cardByEmail = new Map(cards.filter((c) => c.email).map((c) => [norm(c.email), c]));
  const busName = new Map(buses.map((b) => [b.id, b.name || 'Bus']));
  const out = [];
  const used = new Set();
  for (const u of users) {
    if (!['staff', 'passenger'].includes(u.role)) continue;
    const card = u.email ? cardByEmail.get(norm(u.email)) : null;
    if (card) used.add(card.id);
    const bus = card?.vehicle_id || live.find((m) => m.user_id === u.id)?.vehicle_id || '';
    out.push({ key: 'user:' + u.id, user_id: u.id, contact_id: card?.id || '', name: u.display_name || u.full_name || card?.name || 'Staff member', bus_id: bus, bus_name: busName.get(bus) || '', has_pickup: u.pickup_lat != null || card?.pickup_lat != null });
  }
  for (const c of cards) {
    if (used.has(c.id)) continue;
    out.push({ key: 'contact:' + c.id, user_id: '', contact_id: c.id, name: c.name || 'Staff member', bus_id: c.vehicle_id || '', bus_name: busName.get(c.vehicle_id) || '', has_pickup: c.pickup_lat != null });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// Staff with an app account whose bus times changed since they were last
// told. Only people the schedule covers (they have an assignment row).
async function pendingNotices(db, companyId, people, rows) {
  const covered = people.filter((p) => p.user_id && rows.assignments.some((a) => a.person_key === p.key || a.user_id === p.user_id || (p.contact_id && a.contact_id === p.contact_id)));
  if (!covered.length) return [];
  const weeks = await riderDays(db, companyId, covered, { days: NOTICE_DAYS, rows });
  const out = [];
  covered.forEach((p, i) => {
    const row = rows.assignments.find((a) => a.person_key === p.key || a.user_id === p.user_id || (p.contact_id && a.contact_id === p.contact_id));
    const changed = changedDays(weeks[i], row?.notified_days || null);
    if (changed.length) out.push({ person: p, row, days: weeks[i], changed, first: !row?.notified_days });
  });
  return out;
}

const noticeList = (pending) => pending.map((n) => ({ key: n.person.key, name: n.person.name, first: n.first, changes: n.changed.slice(0, 3).map((d) => changeLine(d, clockText)), count: n.changed.length }));

async function load(db, companyId) {
  const [company, buses, workplaces, rows] = await Promise.all([
    db.Company.get(companyId).catch(() => null),
    db.Vehicle.filter({ company_id: companyId }, 'name', 500),
    db.Workplace.filter({ company_id: companyId }, '-updated_date', 20).catch(() => []),
    scheduleRows(db, companyId),
  ]);
  if (!company) fail(404, 'Company not found');
  const myBuses = buses.filter((b) => b.company_id === companyId);
  const people = await companyPeople(db, companyId, myBuses);
  const year = Number(scheduleToday().slice(0, 4));
  const shiftIds = new Set(rows.shifts.map((s) => s.id));
  return {
    company: { id: company.id, name: company.name || 'Company', staff_home: cleanStaffHome(company.staff_home), load_warn_pct: cleanWarnPct(company.load_warn_pct) },
    loads: await busLoads(db, company, { rows }).catch(() => null),
    shifts: rows.shifts,
    previews: await shiftPreviews(db, rows.shifts, myBuses),
    people: people.map((p) => {
      const row = rows.assignments.find((a) => a.person_key === p.key || (p.user_id && a.user_id === p.user_id) || (p.contact_id && a.contact_id === p.contact_id));
      return { ...p, days: row?.days || {}, dates: cleanDates(row?.dates, shiftIds, scheduleToday()) };
    }),
    buses: myBuses.map((b) => ({ id: b.id, name: b.name || 'Bus', route_id: b.route_id || '' })),
    workplaces: workplaces.filter((w) => w.company_id === companyId).map((w) => ({ id: w.id, name: w.name || 'Workplace' })),
    notices: noticeList(await pendingNotices(db, companyId, people, rows)),
    holidays: { changes: rows.changes, years: [year, year + 1].map((y) => ({ year: y, built_in: grenadaHolidays(y), effective: holidaysFor(y, rows.changes) })) },
  };
}

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const session = await base44.auth.me().catch((e) => { const s = e?.status ?? e?.response?.status; if (s === 401 || s === 403) return null; throw e; });
    if (!session) return Response.json({ error: 'Sign in required' }, { status: 401 });
    const all = base44.asServiceRole.entities;
    const user = await all.User.get(session.id).catch(() => null);
    if (!user || user.id !== session.id) return Response.json({ error: 'Sign in required' }, { status: 401 });
    // An admin sees and changes only their own operator's companies
    // (shared/operators.ts): another operator's company is "not found".
    const db = forOperator(all, user);
    const body = await req.json().catch(() => ({}));

    if (body.action === 'mine') {
      if (!['staff', 'passenger'].includes(user.role)) fail(403, 'For staff only');
      const rows = await db.CompanyMembership.filter({ user_id: user.id, scope: 'passenger', active: true }, '-updated_date', 20);
      const live = [];
      for (const row of rows) if (row.user_id === user.id && await riderMembershipLive(db, row)) live.push(row);
      if (!live.length) return Response.json({ days: [] });
      const companyId = live[0].company_id;
      const card = user.email ? (await db.Contact.filter({ company_id: companyId, email: user.email }, '-updated_date', 5)).find((c) => c.company_id === companyId) : null;
      return Response.json({ days: await riderWeek(db, companyId, { user_id: user.id, contact_id: card?.id || '' }) });
    }

    const allowed = await managedCompanies(db, user);
    if (allowed && !allowed.length) fail(403, 'Administrators and company managers only');
    if (body.company_id !== undefined && !idOk(body.company_id)) fail(400, 'Invalid company');

    // Today's runs on every bus (Admin → Overview's "Today's staff runs").
    if (body.action === 'today_runs') {
      const ids = allowed || (await db.Company.list('name', 1000)).map((c) => c.id);
      const wanted = body.company_id ? ids.filter((id) => id === body.company_id) : ids;
      const shifts = (await db.StaffShift.list('created_date', 1000).catch(() => [])).filter((s) => wanted.includes(s.company_id) && s.active !== false);
      const busIds = [...new Set(shifts.flatMap((s) => DIRECTIONS.map((d) => s.runs?.[d]?.vehicle_id)).filter(Boolean))].slice(0, 30);
      const out = [];
      for (const id of busIds) {
        const bus = await db.Vehicle.get(id).catch(() => null);
        if (!bus || !wanted.includes(bus.company_id)) continue;
        const day = await busSchedule(db, bus).catch(() => null);
        if (!day?.runs?.length) continue;
        out.push({ bus_id: bus.id, bus_name: bus.name || 'Bus', company_id: bus.company_id, seats: Number(bus.capacity) > 0 ? Number(bus.capacity) : null, runs: day.runs.map((r) => ({ id: r.id, direction: r.direction, depart: r.depart, arrive: r.arrive, shift_name: r.shift_name, shift_ids: r.shift_ids, riders: r.refs.length })) });
      }
      return Response.json({ date: scheduleToday(), buses: out.sort((a, b) => a.bus_name.localeCompare(b.bus_name)) });
    }

    // Full and nearly full runs in every company this person manages.
    if (body.action === 'bus_loads') {
      const days = Math.min(14, Math.max(1, Math.round(Number(body.days) || 7)));
      const ids = allowed || (await db.Company.list('name', 1000)).map((c) => c.id);
      const shifts = (await db.StaffShift.list('created_date', 1000).catch(() => [])).filter((s) => ids.includes(s.company_id) && s.active !== false);
      const out = [];
      for (const id of [...new Set(shifts.map((s) => s.company_id))].slice(0, 20)) {
        const company = await db.Company.get(id).catch(() => null);
        if (!company) continue;
        const loads = await busLoads(db, company, { days }).catch(() => null);
        if (loads) out.push({ company_id: id, company_name: company.name || 'Company', ...loads });
      }
      return Response.json({ companies: out });
    }

    let companyId = body.company_id || '';
    let companies = null;
    if (!allowed) {
      if (body.action === 'load') companies = (await db.Company.list('name', 1000)).map((c) => ({ id: c.id, name: c.name || 'Company' }));
      if (!companyId) companyId = companies?.[0]?.id || '';
    } else {
      if (!companyId) companyId = allowed[0];
      if (!allowed.includes(companyId)) fail(403, 'Not your company');
      if (body.action === 'load') companies = await Promise.all(allowed.map(async (id) => ({ id, name: (await db.Company.get(id).catch(() => null))?.name || 'Company' })));
    }
    if (!companyId) return Response.json({ companies: companies || [], company: null });
    const company = await db.Company.get(companyId).catch(() => null);
    if (!company) fail(404, 'Company not found');

    if (body.action === 'load') return Response.json({ companies, ...(await load(db, companyId)) });

    if (body.action === 'save_shift') {
      const { shift, error } = cleanShift(body.shift);
      if (error) fail(400, error);
      const buses = await db.Vehicle.filter({ company_id: companyId }, 'name', 500);
      for (const dir of ['to_work', 'to_home']) {
        const id = shift.runs[dir].vehicle_id;
        if (!id) continue;
        const bus = buses.find((b) => b.id === id && b.company_id === companyId);
        if (!bus) fail(400, 'Choose one of this company’s buses.');
        shift.runs[dir].vehicle_name = bus.name || 'Bus';
      }
      if (shift.workplace_id) {
        const wp = await db.Workplace.get(shift.workplace_id).catch(() => null);
        if (!wp || wp.company_id !== companyId) fail(400, 'Choose one of this company’s workplaces.');
        shift.workplace_name = wp.name || 'Workplace';
      }
      const row = { ...shift, company_id: companyId, company_name: company.name || '' };
      if (body.shift?.id) {
        if (!idOk(body.shift.id)) fail(400, 'Invalid shift');
        const existing = await db.StaffShift.get(body.shift.id).catch(() => null);
        if (!existing || existing.company_id !== companyId) fail(404, 'Shift not found');
        await db.StaffShift.update(existing.id, row);
      } else {
        const count = (await db.StaffShift.filter({ company_id: companyId }, 'created_date', 200)).length;
        if (count >= 50) fail(400, 'A company can have up to 50 shifts.');
        await db.StaffShift.create(row);
      }
      return Response.json({ ok: true, ...(await load(db, companyId)) });
    }

    if (body.action === 'delete_shift') {
      if (!idOk(body.id)) fail(400, 'Invalid shift');
      const existing = await db.StaffShift.get(body.id).catch(() => null);
      if (!existing || existing.company_id !== companyId) fail(404, 'Shift not found');
      await db.StaffShift.delete(existing.id);
      // Nobody stays on a shift that's gone.
      const { assignments } = await scheduleRows(db, companyId);
      for (const a of assignments) {
        const inWeek = Object.values(a.days || {}).includes(existing.id);
        const inDates = Object.values(a.dates || {}).includes(existing.id);
        if (!inWeek && !inDates) continue;
        await db.StaffShiftAssignment.update(a.id, {
          days: Object.fromEntries(Object.entries(a.days || {}).map(([d, s]) => [d, s === existing.id ? '' : s])),
          dates: Object.fromEntries(Object.entries(a.dates || {}).filter(([, s]) => s !== existing.id)),
        });
      }
      return Response.json({ ok: true, ...(await load(db, companyId)) });
    }

    if (body.action === 'save_assignment' || body.action === 'save_date') {
      if (typeof body.person_key !== 'string' || !/^(user|contact):[A-Za-z0-9_-]{1,100}$/.test(body.person_key)) fail(400, 'Choose a staff member');
      const { shifts, assignments } = await scheduleRows(db, companyId);
      const buses = await db.Vehicle.filter({ company_id: companyId }, 'name', 500);
      const person = (await companyPeople(db, companyId, buses)).find((p) => p.key === body.person_key);
      if (!person) fail(404, 'Staff member not found in this company');
      const shiftIds = new Set(shifts.map((s) => s.id));
      const today = scheduleToday();
      const existing = assignments.find((a) => a.person_key === person.key || (person.user_id && a.user_id === person.user_id) || (person.contact_id && a.contact_id === person.contact_id));
      let days = cleanDays(existing?.days || {}, shiftIds);
      let dates = cleanDates(existing?.dates, shiftIds, today);
      if (body.action === 'save_assignment') days = cleanDays(body.days, shiftIds);
      else {
        // One date: a shift id, 'off', or '' to go back to the usual week.
        if (!validDate(body.date) || body.date < today) fail(400, 'Choose today or a later date');
        const value = body.shift_id;
        if (value !== '' && value !== 'off' && !shiftIds.has(value)) fail(400, 'Choose a shift');
        const next = { ...dates };
        if (value) next[body.date] = value; else delete next[body.date];
        dates = cleanDates(next, shiftIds, today);
        if (value && dates[body.date] !== value) fail(400, 'Choose a date within the next year (up to 100 changes)');
      }
      const row = { company_id: companyId, person_key: person.key, user_id: person.user_id, contact_id: person.contact_id, person_name: person.name, days, dates };
      if (existing) await db.StaffShiftAssignment.update(existing.id, row);
      else await db.StaffShiftAssignment.create(row);
      const after = await scheduleRows(db, companyId);
      const everyone = await companyPeople(db, companyId, buses.filter((b) => b.company_id === companyId));
      return Response.json({ ok: true, days, dates, notices: noticeList(await pendingNotices(db, companyId, everyone, after)), loads: await busLoads(db, company, { rows: after }).catch(() => null) });
    }

    if (body.action === 'notify_staff') {
      const rows = await scheduleRows(db, companyId);
      const buses = await db.Vehicle.filter({ company_id: companyId }, 'name', 500);
      const people = await companyPeople(db, companyId, buses.filter((b) => b.company_id === companyId));
      const pending = await pendingNotices(db, companyId, people, rows);
      const serviceAccountJson = secrets.get('FIREBASE_SERVICE_ACCOUNT');
      let sent = 0, noPhone = 0;
      for (const n of pending.slice(0, 300)) {
        const account = await db.User.get(n.person.user_id).catch(() => null);
        const tokens = account?.email ? (await db.PushToken.filter({ email: account.email }, '-created_date', 20).catch(() => [])).map((t) => t.token).filter((t) => typeof t === 'string' && t) : [];
        const lines = n.changed.slice(0, 3).map((d) => changeLine(d, clockText));
        const more = n.changed.length > 3 ? ` and ${n.changed.length - 3} more day${n.changed.length - 3 === 1 ? '' : 's'}` : '';
        const payload = {
          title: n.first ? 'Your bus times are ready' : 'Your bus times have changed',
          body: n.first ? 'Open My rides to see your shifts and bus times for the week.' : lines.join('. ') + more + '. Open My rides for your times.',
          data: { type: 'schedule_changed' },
        };
        let delivered = 0;
        if (serviceAccountJson && tokens.length) {
          const r = await pushWithPolicy(base44, 'schedule_changed', tokens, payload, (list) => sendPushToTokens(serviceAccountJson, list, payload, '/rides'), { companyId }).catch(() => null);
          delivered = r?.sent || 0;
        }
        if (delivered) sent++; else noPhone++;
        // Told (or tried): these days are now what they know.
        const told = Object.fromEntries(n.days.map((d) => [d.date, daySignature(d)]));
        if (n.row) await db.StaffShiftAssignment.update(n.row.id, { notified_days: told, notified_at: new Date().toISOString() });
      }
      return Response.json({ ok: true, sent, no_phone: noPhone, ...(await load(db, companyId)) });
    }

    if (body.action === 'bus_week') {
      if (!idOk(body.bus_id)) fail(400, 'Choose a bus');
      const bus = await db.Vehicle.get(body.bus_id).catch(() => null);
      if (!bus || bus.company_id !== companyId) fail(404, 'Bus not found');
      const today = scheduleToday();
      const from = validDate(body.from) && body.from >= addDays(today, -7) && body.from <= addDays(today, 366) ? body.from : today;
      return Response.json(await busWeek(db, bus, from));
    }

    if (body.action === 'suggest') {
      if (!idOk(body.shift_id)) fail(400, 'Choose a shift');
      if (!DIRECTIONS.includes(body.direction)) fail(400, 'Choose a run');
      if (!DAY_TYPES.includes(body.day_type)) fail(400, 'Choose a kind of day');
      const rows = await scheduleRows(db, companyId);
      const shift = rows.shifts.find((s) => s.id === body.shift_id);
      if (!shift) fail(404, 'Shift not found');
      const bus = shift.runs?.[body.direction]?.vehicle_id ? await db.Vehicle.get(shift.runs[body.direction].vehicle_id).catch(() => null) : null;
      if (!bus || bus.company_id !== companyId) return Response.json({ stops: [] });
      const road = await busRoad(db, bus);
      const since = new Date(Date.now() - 29 * 86400_000).toISOString();
      const taps = (await db.StaffCheckIn.filter({ vehicle_id: bus.id, boarded_at: { $gte: since } }, '-boarded_at', 5000).catch(() => [])).filter((t) => t.vehicle_id === bus.id);
      return Response.json({ stops: suggestStopTimes({ shift, direction: body.direction, dayType: body.day_type, road, taps, assignments: rows.assignments, changes: rows.changes }) });
    }

    if (body.action === 'report_settings') {
      const email = String(body.email || '').trim().toLowerCase().slice(0, 160);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'That email address looks wrong');
      const auto = body.auto === true;
      if (auto && !email) fail(400, 'Type the email address to send it to');
      const saved = await db.Company.update(company.id, { report_email: email, report_auto: auto });
      await db.AuditLog.create({ action: 'update', entity: 'Company', record_id: company.id, page: '/admin/staff-schedule', actor_email: user.email || '', actor_name: user.display_name || user.full_name || '', actor_role: user.role, summary: auto ? `${company.name || 'The company'}'s monthly transport report now goes to ${email}` : `Stopped ${company.name || 'the company'}'s monthly transport report email` }).catch(() => {});
      return Response.json({ settings: hotelReportSettings(saved) });
    }

    if (body.action === 'load_settings') {
      const pct = cleanWarnPct(body.warn_pct);
      if (Math.round(Number(body.warn_pct)) !== pct) fail(400, 'Choose a level between 50% and 100%');
      const saved = await db.Company.update(company.id, { load_warn_pct: pct });
      return Response.json({ warn_pct: pct, loads: await busLoads(db, { ...company, ...saved, load_warn_pct: pct }) });
    }

    if (body.action === 'home_layout') {
      if (!Array.isArray(body.sections)) fail(400, 'Send the home screen cards');
      const staffHome = cleanStaffHome(body.sections);
      if (staffHome.every((s) => s.hidden)) fail(400, 'Keep at least one card on the home screen');
      await db.Company.update(company.id, { staff_home: staffHome });
      await db.AuditLog.create({ action: 'update', entity: 'Company', record_id: company.id, page: '/admin/staff-schedule', actor_email: user.email || '', actor_name: user.display_name || user.full_name || '', actor_role: user.role, summary: `Changed ${company.name || 'the company'}'s staff app home screen` }).catch(() => {});
      return Response.json({ staff_home: staffHome });
    }

    if (body.action === 'month_report' || body.action === 'email_month_report') {
      if (!validMonth(body.month)) fail(400, 'Choose a month');
      if (body.month > scheduleToday().slice(0, 7)) fail(400, 'Choose this month or an earlier one');
      const report = await monthReport(db, company, body.month);
      if (body.action === 'month_report') return Response.json({ company: { id: company.id, name: company.name || '' }, report, settings: hotelReportSettings(company) });
      const to = String(body.to || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) fail(400, 'Type an email address');
      const sent = await sendAccountEmail(base44, 'hotel_report', to, hotelReportEmail({ hotel: company.name || '', report }), { companyId });
      if (!sent.sent) fail(502, sent.skipped ? 'This email is switched off in Admin → Notifications' : "The email didn't send. Try again.");
      await db.AuditLog.create({ action: 'create', entity: 'Company', record_id: company.id, page: '/admin/staff-schedule', actor_email: user.email || '', actor_name: user.display_name || user.full_name || '', actor_role: user.role, summary: `Emailed ${company.name || 'the company'}'s ${body.month} transport report to ${to}` }).catch(() => {});
      return Response.json({ ok: true });
    }

    if (body.action === 'save_holiday') {
      if (!validDate(body.date)) fail(400, 'Choose a date');
      const kind = body.kind === 'removed' ? 'removed' : 'extra';
      const name = String(body.name || '').trim().slice(0, 80);
      if (kind === 'extra' && !name) fail(400, 'Give the holiday a name');
      const { changes } = await scheduleRows(db, companyId);
      const same = changes.find((c) => c.date === body.date);
      const row = { company_id: companyId, date: body.date, kind, name };
      if (same) await db.ScheduleHoliday.update(same.id, row);
      else await db.ScheduleHoliday.create(row);
      return Response.json({ ok: true, ...(await load(db, companyId)) });
    }

    if (body.action === 'delete_holiday') {
      if (!idOk(body.id)) fail(400, 'Invalid holiday');
      const existing = await db.ScheduleHoliday.get(body.id).catch(() => null);
      if (!existing || existing.company_id !== companyId) fail(404, 'Holiday not found');
      await db.ScheduleHoliday.delete(existing.id);
      return Response.json({ ok: true, ...(await load(db, companyId)) });
    }

    fail(400, 'Unknown action');
  } catch (error) {
    return Response.json({ error: error.status ? error.message : 'Could not load the staff schedule' }, { status: error.status || 500 });
  }
}
