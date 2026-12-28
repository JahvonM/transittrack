import { createClientFromRequest } from '../_shared/base44-compat.ts';
import { secrets } from '../_shared/base44-compat.ts';
import { pushWithPolicy } from '../_shared/notificationPolicy.ts';
import { sendPushToTokens } from '../_shared/fcm.ts';
import { reserveAttempt } from '../_shared/atomicOps.ts';
import { busSchedule } from '../_shared/staffScheduleData.ts';
import { lateRunMessage, lateRuns } from '../_shared/lateRuns.ts';

// Late-bus alerts (pg_cron every 5 minutes, and Base44's "Late bus alerts"
// workflow): when a staff run is 10+ minutes past its time and its bus has no
// driver shift open, the passengers booked on that run get one phone alert.
// Passengers can switch it off (Notifications: "My bus is running late").
// Outside an admin it runs at most once every 4 minutes.

async function claimLateRun(base44: any, isAdmin: boolean) {
  const db = base44.asServiceRole.entities.JobRun;
  const last = (await db.filter({ job: 'lateBusAlerts' }, '-ran_at', 1))[0];
  if (!isAdmin && last && Date.now() - new Date(last.ran_at).getTime() < 4 * 60_000) return false;
  await db.create({ job: 'lateBusAlerts', ran_at: new Date().toISOString(), trigger: isAdmin ? 'admin' : 'schedule' });
  return true;
}

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const me = await base44.auth.me().catch(() => null);
    if (!me || me.role !== 'admin') return Response.json({ error: 'Authorized account required; anonymous scheduling disabled' }, { status: 401 });
    if (!(await claimLateRun(base44, me.id !== 'scheduler'))) return Response.json({ ok: true, skipped: 'ran a moment ago' });
    const db = base44.asServiceRole.entities;
    const serviceAccountJson = secrets.get('FIREBASE_SERVICE_ACCOUNT');
    const now = Date.now();
    const buses = (await db.Vehicle.list('name', 500)).filter((v: any) => v.in_service !== false && v.company_id);
    let told = 0, late = 0;
    for (const bus of buses) {
      const schedule = await busSchedule(db, bus, now).catch(() => null);
      if (!schedule?.runs?.length) continue;
      const open = (await db.DriverShift.filter({ vehicle_id: bus.id }, '-started_at', 5).catch(() => [])).filter((s: any) => !s.ended_at);
      for (const run of lateRuns(schedule.runs, { busOnRoad: open.length > 0, now })) {
        // Once a day per run.
        if (!(await reserveAttempt(base44, `late-run:${bus.id}:${schedule.date}:${run.id}`, 1, 24 * 3_600_000))) continue;
        late++;
        const users = (await Promise.all((run.refs || []).slice(0, 200).map((id: string) => db.User.get(id).catch(() => null))))
          .filter((u: any) => u?.email && u.disabled !== true && u.company_id === bus.company_id);
        const emails = [...new Set(users.map((u: any) => String(u.email).toLowerCase()))];
        if (!emails.length || !serviceAccountJson) continue;
        const tokens = (await db.PushToken.filter({ email: { $in: emails } }, '-created_date', 500).catch(() => []))
          .map((t: any) => t.token).filter((t: unknown) => typeof t === 'string' && t);
        if (!tokens.length) continue;
        const payload = lateRunMessage(bus.name, run);
        const r = await pushWithPolicy(base44, 'bus_late', tokens, payload, (list) => sendPushToTokens(serviceAccountJson, list, payload, '/rides'), { companyId: bus.company_id }).catch(() => null);
        told += r?.sent || 0;
      }
    }
    return Response.json({ ok: true, late_runs: late, told });
  } catch (e) {
    console.error('[lateBusAlerts]', (e as Error)?.message || 'failed');
    return Response.json({ error: 'Could not check for late buses' }, { status: 500 });
  }
}
