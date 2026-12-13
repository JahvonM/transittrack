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
