// Server-side data tracking for camera streaming: the plan that applies to a vehicle, its use this
// billing cycle, and what that means (restriction). Used by the vehicleData function and by tabletSupport.
import { resolvePlan, billingPeriodStart, usageTotals, restrictionFor, usedPct, projectPeriod, estimateCameraBytes, RESTRICTION_TEXT, streamingAllowance, type Restriction } from './dataPolicy.ts';
import { DEFAULT_PROFILE, getProfile, isProfileId } from './cameraProfiles.ts';

export const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const MAX_BYTES = 1e12;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_BYTES ? Math.round(v) : null);

/** Everything about one vehicle's data this cycle. `plans` are all plan rows already limited to the operator. */
export async function vehicleDataState(db: any, vehicle: any, plans: any[], now = Date.now(), preloaded?: any[]) {
 const plan = resolvePlan(plans, vehicle);
 const start = billingPeriodStart(now, plan.billingDay);
 // preloaded: this bus's rows already fetched (the admin summary loads everyone's in one query).
 const rows = preloaded ? preloaded.filter(r => r.day >= start) : vehicle?.id ? await db.VehicleDataUsage.filter({ vehicle_id: vehicle.id, day: { $gte: start } }, 'day', 100).catch(() => []) : [];
 const totals = usageTotals(rows);
 const restriction: Restriction = restrictionFor(totals.total, plan.policy);
 return {plan, start, totals, restriction, pct: usedPct(totals.total, plan.policy), projected: projectPeriod(totals.total, start, now), text: RESTRICTION_TEXT[restriction]};
}
export async function plansFor(db: any, operatorId?: string) {
 const q: any = operatorId ? {operator_id: operatorId} : {};
 return db.VehicleDataPlan.filter(q, 'created_date', 1000).catch(() => []);
}
/** The restriction for the vehicle a tablet belongs to. Fails open to 'normal' when nothing is configured. */
export async function restrictionForDevice(db: any, device: any, now = Date.now()): Promise<{restriction: Restriction; text: string; cap: ReturnType<typeof streamingAllowance>}> {
 try {
  const vehicle = device?.vehicle_id ? await db.Vehicle.get(device.vehicle_id).catch(() => null) : null;
  if (!vehicle) return {restriction: 'normal', text: '', cap: streamingAllowance('normal', DEFAULT_PROFILE)};
  const s = await vehicleDataState(db, vehicle, await plansFor(db, vehicle.operator_id), now);
  return {restriction: s.restriction, text: s.text, cap: streamingAllowance(s.restriction, isProfileId(s.plan.cameraProfile) ? s.plan.cameraProfile : DEFAULT_PROFILE)};
 } catch { return {restriction: 'normal', text: '', cap: streamingAllowance('normal', DEFAULT_PROFILE)}; }
}
/** Add the server's estimate for a finished camera view to today's row for that bus. Never throws. */
export async function addCameraEstimate(db: any, device: any, ms: number, bitrateKbps: number, now = Date.now()) {
 try {
  const bytes = estimateCameraBytes(Math.min(ms, 12 * 3600_000), bitrateKbps);
  if (!bytes || !device?.vehicle_id) return;
  const day = dayOf(now), row = (await db.VehicleDataUsage.filter({ vehicle_id: device.vehicle_id, day }, '-created_date', 1))[0];
  if (row) await db.VehicleDataUsage.update(row.id, {camera_estimated_bytes: (Number(row.camera_estimated_bytes) || 0) + bytes});
  else await db.VehicleDataUsage.create({vehicle_id: device.vehicle_id, company_id: device.company_id || '', device_id: device.id, day, camera_estimated_bytes: bytes});
 } catch { /* an estimate must never stop a session from ending */ }
}
/** A tablet's own counters for today (cumulative since midnight). Larger value wins, so a repeat or an out-of-order report cannot lower it. */
export async function recordTabletReport(db: any, device: any, report: any, now = Date.now()) {
  const day = typeof report.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(report.day) && Math.abs(Date.parse(report.day) - now) < 3 * 86_400_000 ? report.day : dayOf(now);
  const fields: Record<string, number> = {};
  for (const k of ['camera_bytes', 'audio_bytes', 'app_bytes']) { const v = num(report[k]); if (v !== null) fields[k] = v; }
  const existing = (await db.VehicleDataUsage.filter({ vehicle_id: device.vehicle_id, day }, '-created_date', 1))[0];
  if (existing) {
    const merged: Record<string, number> = {};
    for (const [k, v] of Object.entries(fields)) merged[k] = Math.max(Number(existing[k]) || 0, v);
    await db.VehicleDataUsage.update(existing.id, merged);
  } else await db.VehicleDataUsage.create({vehicle_id: device.vehicle_id, company_id: device.company_id || '', device_id: device.id, day, ...fields});
  return day;
}
/** Validate and normalise a plan an admin sends. Returns the row fields, or throws a 400. */
export function cleanPlanInput(b: any) {
 const bad = (m: string): never => { throw Object.assign(new Error(m), {status: 400}); };
 if (!['fleet', 'company', 'vehicle'].includes(b.scope)) bad('Choose fleet, company or vehicle');
 if (b.scope === 'company' && !(typeof b.company_id === 'string' && b.company_id)) bad('Choose a company');
 if (b.scope === 'vehicle' && !(typeof b.vehicle_id === 'string' && b.vehicle_id)) bad('Choose a vehicle');
 const n = (v: unknown, lo: number, hi: number, what: string) => { if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) bad(what + ' must be between ' + lo + ' and ' + hi); return v as number; };
 const allowance = n(b.allowance_gb, 0.1, 100000, 'Allowance (GB)');
 const pcts = [n(b.reduce_pct, 1, 100, 'Reduce quality at (%)'), n(b.restrict_pct, 1, 100, 'On-demand only at (%)'), n(b.suspend_pct, 1, 100, 'Suspend at (%)'), n(b.block_pct, 1, 100, 'Block at (%)')];
 if (!(pcts[0] <= pcts[1] && pcts[1] <= pcts[2] && pcts[2] <= pcts[3])) bad('The steps must go up: reduce, then on-demand only, then suspend, then block');
 const day = n(b.billing_day ?? 1, 1, 28, 'Billing day');
 if (b.camera_profile != null && b.camera_profile !== '' && !isProfileId(b.camera_profile)) bad('Unknown quality profile');
 return {scope: b.scope, company_id: b.scope === 'fleet' ? '' : (b.scope === 'company' ? b.company_id : ''), vehicle_id: b.scope === 'vehicle' ? b.vehicle_id : '',
  allowance_gb: allowance, reduce_pct: pcts[0], restrict_pct: pcts[1], suspend_pct: pcts[2], block_pct: pcts[3], billing_day: day,
  camera_profile: b.camera_profile ? getProfile(b.camera_profile).id : ''};
}
