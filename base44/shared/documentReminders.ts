import { accountEmailHtml } from './accountEmails.ts';
import { emailWithPolicy } from './notificationPolicy.ts';
import { inOperatorOffice } from './operators.ts';
import { daysUntil, docLabel, expiryState, grenadaDay, warningDue } from './documentExpiry.ts';

// The server side of document expiry (shared/documentExpiry.ts has the rules):
// the morning email (maintenanceAlerts) and the warning when a shift starts
// (driverSession).

const docWhenText = (n: number) => (n < 0 ? `expired ${-n} day${n === -1 ? '' : 's'} ago` : n === 0 ? 'expires today' : `expires in ${n} day${n === 1 ? '' : 's'}`);

// The daily email. Returns how many papers were due and how many emails went.
export async function remindExpiringDocuments(base44: any, now = Date.now()) {
  const sr = base44.asServiceRole.entities;
  const today = grenadaDay(now);
  const [driverDocs, vehicleDocs] = await Promise.all([
    sr.DriverDocument.list('-updated_date', 5000).catch(() => []),
    sr.VehicleDocument.list('-updated_date', 5000).catch(() => []),
  ]);
  const due: any[] = [];
  for (const doc of driverDocs) { const stage = warningDue(doc, today); if (stage) due.push({ entity: 'DriverDocument', doc, stage, name: doc.driver_name || 'A driver', label: docLabel('driver', doc.kind) }); }
  for (const doc of vehicleDocs) { const stage = warningDue(doc, today); if (stage) due.push({ entity: 'VehicleDocument', doc, stage, name: doc.vehicle_name || 'A bus', label: docLabel('vehicle', doc.kind) }); }
  if (!due.length) return { due: 0, sent: 0 };

  const users = await sr.User.filter({ role: 'admin' }, '-updated_date', 1000).catch(() => []);
  const byOperator = new Map<string, any[]>();
  for (const d of due) {
    const op = d.doc.operator_id || '';
    if (!byOperator.has(op)) byOperator.set(op, []);
    byOperator.get(op)!.push(d);
  }
  let sent = 0;
  for (const [op, items] of byOperator) {
    items.sort((a, b) => (daysUntil(a.doc.expiry_date, today) ?? 0) - (daysUntil(b.doc.expiry_date, today) ?? 0));
    const admins = users.filter((u: any) => u.role === 'admin' && u.email && u.disabled !== true && inOperatorOffice(u, op)).map((u: any) => ({ email: u.email, name: u.full_name || u.email }));
    const expired = items.filter((d) => d.stage === 'expired').length;
    const subject = expired ? `${expired} document${expired === 1 ? '' : 's'} expired, ${items.length - expired} ending soon` : `${items.length} document${items.length === 1 ? '' : 's'} ending soon`;
    const body = accountEmailHtml({
      heading: 'Documents to renew',
      lines: ['These papers have expired or end soon. Renew them, then put the new expiry date in Admin → Vehicles & drivers → Documents.'],
      rows: items.slice(0, 40).map((d) => [`${d.name} · ${d.label}`, `${docWhenText(daysUntil(d.doc.expiry_date, today) ?? 0)} (${d.doc.expiry_date})`] as [string, string]),
      note: items.length > 40 ? `And ${items.length - 40} more on the Documents page.` : '',
    });
    let ok = false;
    if (admins.length) {
      const result = await emailWithPolicy(base44, 'document_expiry', admins, (r: any) => base44.asServiceRole.integrations.Core.SendEmail({ to: r.email, subject, body, from_name: 'McSween Transport' }), { title: subject }).catch(() => null);
      const n = result?.sent || 0;
      sent += n;
      ok = n > 0 || result?.enabled === false;
    }
    // Told (or switched off): not again until the next stage or a new date.
    if (ok) for (const d of items) await sr[d.entity].update(d.doc.id, { alert_stage: d.stage, alert_for: String(d.doc.expiry_date).slice(0, 10) }).catch(() => {});
  }
  return { due: due.length, sent };
}

// For a driver starting a shift: the bus's and the driver's papers that have
// expired or end within 7 days. It warns; it never stops the shift.
export async function shiftPaperWarnings(sr: any, { vehicle, driverId = '' }: { vehicle: any; driverId?: string }, today = grenadaDay()) {
  const out: { who: 'bus' | 'driver'; label: string; state: string; expiry_date: string }[] = [];
  const add = (who: 'bus' | 'driver', docs: any[], subject: 'driver' | 'vehicle') => {
    for (const d of docs) {
      const state = expiryState(d.expiry_date, today);
      if (state === 'expired' || state === 'urgent') out.push({ who, label: docLabel(subject, d.kind), state, expiry_date: String(d.expiry_date).slice(0, 10) });
    }
  };
  if (vehicle?.id) add('bus', (await sr.VehicleDocument.filter({ vehicle_id: vehicle.id }, '-updated_date', 20).catch(() => [])).filter((d: any) => d.vehicle_id === vehicle.id && d.company_id === vehicle.company_id), 'vehicle');
  const driver = driverId || vehicle?.driver_id || '';
  if (driver) add('driver', (await sr.DriverDocument.filter({ driver_id: driver }, '-updated_date', 20).catch(() => [])).filter((d: any) => d.driver_id === driver && d.company_id === vehicle?.company_id), 'driver');
  return out.sort((a, b) => a.expiry_date.localeCompare(b.expiry_date));
}

