// Mobile data protection for camera streaming. Allowance and thresholds are per-vehicle settings;
// the defaults below are not limits on anything. Essential traffic (GPS, NFC sign-in, QR, passenger
// management, driver messages, shifts, essential sync) is never blocked by this module.
import {type ProfileId, stepProfile} from './cameraProfiles.ts';

export const DEFAULT_ALLOWANCE_GB = 20;
export interface DataPolicy {allowanceGb: number; reducePct: number; restrictPct: number; suspendPct: number; blockPct: number}
export const DEFAULT_POLICY: DataPolicy = {allowanceGb: DEFAULT_ALLOWANCE_GB, reducePct: 70, restrictPct: 80, suspendPct: 90, blockPct: 100};
export type Restriction = 'normal' | 'reduced' | 'on_demand_only' | 'suspended' | 'blocked';

/** Merge a partial setting over defaults; invalid values fall back, thresholds stay ordered. */
export function resolvePolicy(p: Partial<DataPolicy> | null | undefined): DataPolicy {
 const num = (v: unknown, d: number, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : d;
 const d = DEFAULT_POLICY;
 let reduce = num(p?.reducePct, d.reducePct, 1, 100), restrict = num(p?.restrictPct, d.restrictPct, 1, 100);
 let suspend = num(p?.suspendPct, d.suspendPct, 1, 100), block = num(p?.blockPct, d.blockPct, 1, 100);
 if (!(reduce <= restrict && restrict <= suspend && suspend <= block)) {reduce = d.reducePct; restrict = d.restrictPct; suspend = d.suspendPct; block = d.blockPct;}
 return {allowanceGb: num(p?.allowanceGb, d.allowanceGb, 0.1, 100000), reducePct: reduce, restrictPct: restrict, suspendPct: suspend, blockPct: block};
}
export function usedPct(usedBytes: number, policy: DataPolicy) {
 const cap = policy.allowanceGb * 1e9;
 return Number.isFinite(usedBytes) && usedBytes > 0 ? (usedBytes / cap) * 100 : 0;
}
export function restrictionFor(usedBytes: number, policy: DataPolicy): Restriction {
 const pct = usedPct(usedBytes, policy);
 if (pct >= policy.blockPct) return 'blocked';
 if (pct >= policy.suspendPct) return 'suspended';
 if (pct >= policy.restrictPct) return 'on_demand_only';
 if (pct >= policy.reducePct) return 'reduced';
 return 'normal';
}
/** Whether routine (unattended) streaming may run, and the profile ceiling that applies. */
export function streamingAllowance(restriction: Restriction, requested: ProfileId) {
 switch (restriction) {
  case 'normal': return {routine: true, onDemand: true, profile: requested};
  case 'reduced': return {routine: true, onDemand: true, profile: stepProfile(requested, 2)};
  case 'on_demand_only': return {routine: false, onDemand: true, profile: stepProfile(requested, 3)};
  default: return {routine: false, onDemand: false, profile: 'extreme_eco' as ProfileId};
 }
}
export const RESTRICTION_TEXT: Record<Restriction, string> = {
 normal: '', reduced: 'Video quality reduced: this vehicle has used most of its data allowance.',
 on_demand_only: 'Routine camera monitoring paused: only on-demand viewing is allowed.',
 suspended: 'Camera streaming suspended: this vehicle is close to its data allowance.',
 blocked: 'Camera streaming blocked: this vehicle has used its data allowance. Essential services continue.',
};

// ---- Plans, billing periods and totals ----
/** The plan that applies to a vehicle: its own row, else its company's, else the fleet's, else defaults. */
export function resolvePlan(plans: any[], vehicle: {id?: string; company_id?: string} | null | undefined) {
 const rows = Array.isArray(plans) ? plans : [];
 const pick = rows.find(p => p.scope === 'vehicle' && vehicle?.id && p.vehicle_id === vehicle.id)
  || rows.find(p => p.scope === 'company' && vehicle?.company_id && p.company_id === vehicle.company_id)
  || rows.find(p => p.scope === 'fleet');
 const policy = resolvePolicy(pick ? {allowanceGb: pick.allowance_gb, reducePct: pick.reduce_pct, restrictPct: pick.restrict_pct, suspendPct: pick.suspend_pct, blockPct: pick.block_pct} : null);
 const day = Number(pick?.billing_day);
 return {policy, billingDay: Number.isInteger(day) && day >= 1 && day <= 28 ? day : 1, scope: pick?.scope || 'default', cameraProfile: pick?.camera_profile || null};
}
const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** First day (YYYY-MM-DD, UTC) of the billing cycle that contains `nowMs`. */
export function billingPeriodStart(nowMs: number, billingDay = 1) {
 const d = new Date(nowMs), bd = Math.min(28, Math.max(1, Math.floor(billingDay) || 1));
 const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - (d.getUTCDate() < bd ? 1 : 0), bd));
 return ymd(start);
}
export function nextPeriodStart(startDay: string) {
 const [y, m, d] = startDay.split('-').map(Number);
 return ymd(new Date(Date.UTC(y, m, d)));
}
/** What the app itself counted or estimated. Carrier figures are separate and never added in. */
export function usageTotals(rows: any[]) {
 const sum = (k: string) => rows.reduce((t, r) => t + (Number.isFinite(Number(r[k])) ? Number(r[k]) : 0), 0);
 const num = (r: any, k: string) => Number.isFinite(Number(r[k])) ? Number(r[k]) : 0;
 // Per day and bus: a tablet's own measurement wins; the server's estimate only fills days with no report.
 let camera = 0, cameraMeasured = 0, cameraEstimated = 0;
 for (const r of rows) {
  const m = num(r, 'camera_bytes'), e = num(r, 'camera_estimated_bytes');
  if (m > 0) { camera += m; cameraMeasured += m; } else { camera += e; cameraEstimated += e; }
 }
 const audio = sum('audio_bytes'), app = sum('app_bytes');
 return {camera, cameraMeasured, cameraEstimated, audio, app, total: camera + audio + app, carrier: sum('carrier_reported_bytes')};
}
/** Straight-line estimate of the cycle's total from use so far. Null until there is a day's worth of data. */
export function projectPeriod(usedBytes: number, startDay: string, nowMs: number) {
 const start = Date.parse(startDay + 'T00:00:00Z'), end = Date.parse(nextPeriodStart(startDay) + 'T00:00:00Z');
 const elapsed = nowMs - start;
 if (!(elapsed >= 86_400_000) || !(usedBytes > 0)) return null;
 return Math.round(usedBytes * ((end - start) / elapsed));
}
/** Rough camera bytes for a view that ran `ms` at a profile's bitrate. An estimate, never a measurement. */
export function estimateCameraBytes(ms: number, bitrateKbps: number) {
 return Number.isFinite(ms) && ms > 0 && bitrateKbps > 0 ? Math.round((ms / 1000) * bitrateKbps * 1000 / 8) : 0;
}
