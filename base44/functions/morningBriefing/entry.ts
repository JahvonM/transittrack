import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { emailWithPolicy } from '../../shared/notificationPolicy.ts';
import { forOperatorId, operatorAdmins, operatorsToRun } from '../../shared/operators.ts';
import { busLoads } from '../../shared/staffScheduleData.ts';
import { clockText } from '../../shared/staffSchedule.ts';
import {
  briefingEmail, feedAlerts, feedBookings, feedBriefing, feedCheckins, feedExpiry, feedJobs, feedVehicles, localDayStart, upcomingDates,
} from '../../shared/officeDisplay.ts';

// The morning briefing email: at 6:30 in Grenada (pg_cron at 10:30 UTC, and
// Base44's "Morning briefing" workflow) each operator's admins get the day
// at a glance, worked out the same way as the office TV's Briefing screen.
// Admins can switch it off in Admin → Notifications ("Morning briefing").
//
// The scheduler calls it over HTTP with its own token; outside an admin it
// may only run once in 20 hours, so hitting the URL can't spam inboxes. An
// admin can run it by hand (it then goes to that operator's admins).

const BRIEFING_DAY_MS = 86_400_000;
const isoAt = (t: number) => new Date(t).toISOString();

async function claimRun(base44: any, isAdmin: boolean) {
  const db = base44.asServiceRole.entities.JobRun;
  const last = (await db.filter({ job: 'morningBriefing' }, '-ran_at', 1))[0];
  if (!isAdmin && last && Date.now() - new Date(last.ran_at).getTime() < 20 * 60 * 60 * 1000) return false;
  await db.create({ job: 'morningBriefing', ran_at: new Date().toISOString(), trigger: isAdmin ? 'admin' : 'schedule' });
  return true;
}

// The day's figures for one operator, from its own records.
export async function operatorBriefing(db: any, now = Date.now()) {
  const from = localDayStart(now);
  const safe = async (run: () => Promise<any[]>) => { try { const r = await run(); return Array.isArray(r) ? r : []; } catch { return []; } };
  const companies = await safe(() => db.Company.list('name', 200));
  const d = { company_ids: companies.map((c: any) => c.id), vehicle_ids: [], show_driver_names: true, show_client_names: true, show_guest_names: false, show_alerts: true };
  const inCompanies = { company_id: { $in: d.company_ids } };
  const [vehicles, trips, shifts, drivers, schedules, inspections, requests, docs, events, holidays, todos] = await Promise.all([
    safe(() => db.Vehicle.filter(inCompanies, 'name', 200)),
    safe(() => db.Trip.filter({ ...inCompanies, scheduled_time: { $gte: isoAt(from), $lt: isoAt(from + BRIEFING_DAY_MS) } }, 'scheduled_time', 300)),
    safe(() => db.DriverShift.filter(inCompanies, '-started_at', 150)),
    safe(() => db.Driver.filter(inCompanies, 'full_name', 300)),
    safe(() => db.MaintenanceSchedule.filter({ ...inCompanies, status: { $in: ['due', 'overdue'] } }, '-updated_date', 200)),
    safe(() => db.Inspection.filter({ ...inCompanies, status: 'failed' }, '-date', 100)),
    safe(() => db.BookingRequest.filter({ ...inCompanies, status: 'new' }, 'requested_time', 60)),
    safe(() => db.DriverDocument.filter(inCompanies, 'expiry_date', 500)),
    safe(() => db.OfficeNote.filter({ kind: 'event' }, 'date', 300)),
    safe(() => db.ScheduleHoliday.filter({ ...inCompanies, date: { $gte: new Date(from).toISOString().slice(0, 10) } }, 'date', 100)),
    safe(() => db.OfficeNote.filter({ kind: 'todo', done: false }, '-created_date', 100)),
  ]);
  const jobs = feedJobs(d, trips, now);
  const alerts = feedAlerts(d, { vehicles: feedVehicles(d, vehicles), jobs, bookings: feedBookings(d, requests, now), schedules, inspections }, now);
  const checkins = feedCheckins(d, { drivers, shifts, trips, vehicles }, now);
  const dates = upcomingDates({ events, holidays }, now, 30);
  const expiry = feedExpiry(d, { docs, schedules, inspections }, now);
  // Staff runs today with more people booked than seats (or exactly full).
  const fullRuns: string[] = [];
  const withShifts = new Set((await safe(() => db.StaffShift.filter(inCompanies, 'created_date', 500))).filter((s: any) => s.active !== false).map((s: any) => s.company_id));
  for (const company of companies.filter((c: any) => withShifts.has(c.id)).slice(0, 20)) {
    const loads = await busLoads(db, company, { days: 1 }).catch(() => null);
    for (const r of loads?.runs || []) if (r.level !== 'nearly') fullRuns.push(`${r.bus_name} ${r.depart == null ? '' : clockText(r.depart) + ' '}${r.direction === 'to_work' ? 'pickup' : 'drop-off'} run: ${r.booked} booked, ${r.seats} seats`);
  }
  return { briefing: { ...feedBriefing({ jobs, checkins, alerts, dates, expiry, todos: todos.length }, now), full_runs: fullRuns }, jobs };
}

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const me = await base44.auth.me().catch(() => null);
    if (!me || me.role !== 'admin') return Response.json({ error: 'Authorized account required; anonymous scheduling disabled' }, { status: 401 });
    const isAdmin = me.id !== 'scheduler';
    if (!(await claimRun(base44, isAdmin))) return Response.json({ ok: true, skipped: 'already ran today' });
    const all = base44.asServiceRole.entities;
    const now = Date.now();
    let sent = 0;
    for (const operator of await operatorsToRun(all, me)) {
      const db = forOperatorId(all, operator);
      const { briefing, jobs } = await operatorBriefing(db, now);
      const { subject, text } = briefingEmail(briefing, jobs, now);
      const admins = (await operatorAdmins(all, operator, 200)).filter((a: any) => a.email);
      const result = await emailWithPolicy(base44, 'morning_briefing', admins,
        (a: any) => base44.asServiceRole.integrations.Core.SendEmail({ to: a.email, subject, body: text }), { title: subject });
      sent += result?.sent || 0;
    }
    return Response.json({ ok: true, sent });
  } catch (e) {
    console.error('[morningBriefing]', (e as Error)?.message || 'failed');
    return Response.json({ error: 'Could not send the morning briefing' }, { status: 500 });
  }
}
