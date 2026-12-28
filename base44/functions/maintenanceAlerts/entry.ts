import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { forOperator, inOperatorOffice } from '../../shared/operators.ts';
import { emailWithPolicy } from '../../shared/notificationPolicy.ts';
import { remindExpiringCards } from '../../shared/cardExpiry.ts';
import { remindExpiringDocuments } from '../../shared/documentReminders.ts';

// These jobs can be reached over plain HTTP with no login (that's how the
// scheduler calls them), so outside an admin each one may only run once per
// period; otherwise anyone could spam admin inboxes by hitting the URL.
async function claimRun(base44, job, minGapMs, isAdmin) {
  const db = base44.asServiceRole.entities.JobRun;
  const last = (await db.filter({ job }, '-ran_at', 1))[0];
  if (!isAdmin && last && Date.now() - new Date(last.ran_at).getTime() < minGapMs) return false;
  await db.create({ job, ran_at: new Date().toISOString(), trigger: isAdmin ? 'admin' : 'schedule' });
  return true;
}

async function liveMembership(db, row, companyReads = new Map()) {
 if (!row.expires_at && !row.code_hash) return true; // Explicit admin approval.
 if (!row.code_hash || (row.scope !== 'passenger' && !(Date.parse(row.expires_at) > Date.now()))) return false;
 if (!companyReads.has(row.company_id)) companyReads.set(row.company_id, db.Company.get(row.company_id).catch(()=>null));
 const company=await companyReads.get(row.company_id);
 if(!company) return false;
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(company.access_code || ''));
 const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 return row.code_hash===hash;
}


const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MILEAGE_THRESHOLD_KM = 500;

function fmtDate(d) {
  return d ? d.toISOString().split('T')[0] : '—';
}

function formatItem(d) {
  const sev = d.isOverdue ? 'OVERDUE' : 'DUE SOON';
  return `• [${sev}] ${d.schedule.vehicle_name || d.schedule.vehicle_id} — ${d.schedule.service_type}\n   ${d.dueLabel}`;
}

function buildEmail(name, isAdmin, items) {
  const intro = isAdmin
    ? `Hi ${name},\n\nThe following maintenance services in your fleet are due soon or overdue:`
    : `Hi ${name},\n\nThe following maintenance services assigned to you are due soon or overdue:`;
  return `${intro}\n\n${items.join('\n\n')}\n\nPlease schedule the service at your earliest convenience.\n\n— McSween Transport`;
}

// Scans every company's MaintenanceSchedule for items due soon/overdue and
// emails that company's admins/managers/mechanics — same idea as FleetPilot's
// original maintenanceAlerts, but scoped per company_id since this app is
// multi-tenant (FleetPilot managed a single global fleet, no company concept).
// Mileage-based schedules read Vehicle.current_odometer (the field this app
// already uses everywhere else) rather than a separate 'mileage' field. The
// reminder-days threshold itself is a single global value in the
// MaintenanceSettings singleton, controlled only by the mechanic team —
// maintenance is a shared/central team here, not per-company.
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);

    // Soft guard for direct HTTP invocation; scheduled runs have no user.
    const currentUser = await base44.auth.me().catch(() => null);
    if (!currentUser || !['admin', 'mechanic'].includes(currentUser.role)) return Response.json({ error: 'Authorized account required; anonymous scheduling disabled' }, { status: 401 });
    const isAdmin = currentUser.role === 'admin';
    if (!(await claimRun(base44, 'maintenanceAlerts', 20 * 60 * 60 * 1000, isAdmin))) {
      return Response.json({ ok: true, skipped: 'already ran recently' });
    }

    // Also each morning: bus cards ending in the next 14 days (their holders
    // get one email each). It never holds up the maintenance reminders.
    const cards = await remindExpiringCards(base44).catch(() => ({ due: 0, sent: 0 }));
    // And drivers' and buses' papers reaching 30 days, 7 days or their date
    // (shared/documentExpiry.ts): one email to each operator's admins.
    const documents = await remindExpiringDocuments(base44).catch(() => ({ due: 0, sent: 0 }));

    // The scheduler covers every operator; an admin or mechanic running it by
    // hand covers their own operator only (shared/operators.ts).
    const db = forOperator(base44.asServiceRole.entities, currentUser);
    const [schedules, vehicles, users, settingsList] = await Promise.all([
      db.MaintenanceSchedule.list(),
      db.Vehicle.list(),
      db.User.list(),
      db.MaintenanceSettings.list(),
    ]);

    const vehicleById = new Map(vehicles.map((v) => [v.id, v]));
    const userById = new Map(users.map((u) => [u.id, u]));
    // Global, fleet-wide — only the mechanic team controls this (not
    // per-company), since maintenance is a shared/central team here.
    const reminderDays = settingsList[0]?.maintenance_reminder_days || 14;
    const today = new Date();

    const dueByCompany = new Map(); // company_id -> [{ schedule, isOverdue, dueLabel }]
    const statusUpdates = [];

    for (const s of schedules) {
      if (s.status === 'completed') continue;
      const vehicle = vehicleById.get(s.vehicle_id);
      // Every interval a service has counts, whichever comes first (the
      // makers give oil changes as "10,000 km or 6 months"). The Workshop
      // shows the same rules (src/lib/serviceDue.js). A service kept by date
      // counts its km too once a last km is recorded.
      const checks = [];
      const days = s.interval_days || 0;
      if (days > 0 && s.last_service_date) {
        const next = new Date(new Date(s.last_service_date).getTime() + days * DAY_MS);
        const diffDays = Math.ceil((next.getTime() - today.getTime()) / DAY_MS);
        checks.push({ isOverdue: diffDays < 0, isDue: diffDays >= 0 && diffDays <= reminderDays, label: `Due ${fmtDate(next)}` });
      }
      const interval = s.interval_km || 0;
      const lastMileage = s.last_service_mileage || 0;
      if (interval > 0 && (s.due_type !== 'days' || lastMileage > 0)) {
        const currentMileage = vehicle?.current_odometer || 0;
        const nextDueKm = lastMileage + interval;
        const remaining = nextDueKm - currentMileage;
        checks.push({ isOverdue: remaining <= 0, isDue: remaining > 0 && remaining <= DEFAULT_MILEAGE_THRESHOLD_KM, label: `Due at ${nextDueKm.toLocaleString()} km (current ${currentMileage.toLocaleString()} km)` });
      }
      const isOverdue = checks.some((c) => c.isOverdue);
      const isDue = !isOverdue && checks.some((c) => c.isDue);

      if (isDue || isOverdue) {
        const dueLabel = checks.filter((c) => c.isOverdue || c.isDue).map((c) => c.label).join('; ');
        const list = dueByCompany.get(s.company_id) || [];
        list.push({ schedule: s, isOverdue, dueLabel });
        dueByCompany.set(s.company_id, list);
        const newStatus = isOverdue ? 'overdue' : 'due';
        if (s.status !== newStatus) statusUpdates.push({ id: s.id, status: newStatus });
      } else if (s.status === 'due' || s.status === 'overdue') {
        // No longer due (its interval or odometer changed): the screens that
        // read the saved status show it as upcoming again.
        statusUpdates.push({ id: s.id, status: 'upcoming' });
      }
    }

    // Saved first, so a schedule no longer due is shown as upcoming even on a
    // day with nothing to email.
    if (statusUpdates.length) {
      for (const u of statusUpdates) {
        try { await db.MaintenanceSchedule.update(u.id, { status: u.status }); }
        catch { /* best-effort */ }
      }
    }

    if (dueByCompany.size === 0) {
      return Response.json({ alerted: false, count: 0, message: 'No maintenance due soon.', cards, documents });
    }

    const sendResults = [];
    for (const [companyId, items] of dueByCompany) {
      const recipients = new Map();
      // The admins of the operator these services belong to.
      const operator = items[0]?.schedule?.operator_id || '';
      users.filter((u) => u.role === 'admin' && u.email && u.disabled !== true && inOperatorOffice(u, operator))
        .forEach((u) => recipients.set(u.email, { email: u.email, name: u.full_name || u.email, isAdmin: true }));
      const memberships=await base44.asServiceRole.entities.CompanyMembership.filter({company_id:companyId,scope:'manager',active:true},'-updated_date',1000);
      const approvedManagers=new Set();
      const companyReads=new Map();for(const membership of memberships) if(await liveMembership(base44.asServiceRole.entities,membership,companyReads)) approvedManagers.add(membership.user_id);
      users.filter((u) => u.role === 'company' && approvedManagers.has(u.id) && u.email)
        .forEach((u) => recipients.set(u.email, { email: u.email, name: u.full_name || u.email, isAdmin: true }));

      const perMechanicItems = new Map();
      for (const d of items) {
        const mechId = d.schedule.assigned_mechanic_id;
        if (!mechId) continue;
        const mech = userById.get(mechId);
        if (!mech?.email) continue;
        recipients.set(mech.email, { email: mech.email, name: mech.full_name || mech.email, isAdmin: false });
        if (!perMechanicItems.has(mech.email)) perMechanicItems.set(mech.email, []);
        perMechanicItems.get(mech.email).push(formatItem(d));
      }

      const adminItems = items.map(formatItem);
      const listFor = (r) => (r.isAdmin ? adminItems : (perMechanicItems.get(r.email) || []));
      const { results } = await emailWithPolicy(base44, 'maintenance_due', [...recipients.values()].filter((r) => listFor(r).length), (r) => {
        const list = listFor(r);
        return base44.asServiceRole.integrations.Core.SendEmail({
          to: r.email,
          subject: `Maintenance Alert — ${list.length} service(s) due`,
          body: buildEmail(r.name, r.isAdmin, list),
        });
      }, { title: `Maintenance Alert — ${items.length} service(s) due`, companyId });
      sendResults.push(...results);
    }

    return Response.json({
      alerted: true,
      dueCount: [...dueByCompany.values()].reduce((n, l) => n + l.length, 0),
      recipients: sendResults,
      cards,
      documents,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}
