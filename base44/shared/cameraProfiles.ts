// Camera quality profiles. Targets are starting points: the tablet clamps them to what its
// encoder supports (see clampProfile) and adaptive bitrate may go lower, never higher.
// No fleet-size, camera-count or company limits live here.
export type ProfileId = 'extreme_eco' | 'ultra_eco' | 'eco' | 'standard' | 'high' | 'hd';
export interface Profile {id: ProfileId; label: string; height: number; fpsMin: number; fpsMax: number; bitrateKbps: number}

export const PROFILES: Profile[] = [
 {id: 'extreme_eco', label: 'Extreme Eco', height: 240, fpsMin: 1, fpsMax: 3, bitrateKbps: 30},
 {id: 'ultra_eco', label: 'Ultra Eco', height: 240, fpsMin: 3, fpsMax: 5, bitrateKbps: 50},
 {id: 'eco', label: 'Eco', height: 360, fpsMin: 5, fpsMax: 8, bitrateKbps: 100},
 {id: 'standard', label: 'Standard', height: 480, fpsMin: 10, fpsMax: 15, bitrateKbps: 300},
 {id: 'high', label: 'High', height: 720, fpsMin: 15, fpsMax: 25, bitrateKbps: 1000},
 {id: 'hd', label: 'HD', height: 1080, fpsMin: 20, fpsMax: 30, bitrateKbps: 2000},
];
// Default for continuous fleet monitoring.
export const DEFAULT_PROFILE: ProfileId = 'ultra_eco';

const order = PROFILES.map(p => p.id);
export function isProfileId(v: unknown): v is ProfileId {return typeof v === 'string' && (order as string[]).includes(v);}
export function getProfile(id: unknown): Profile {return PROFILES[order.indexOf(isProfileId(id) ? id : DEFAULT_PROFILE)];}
/** A profile `steps` levels lower (or higher if negative), staying inside the table. */
export function stepProfile(id: ProfileId, steps: number): ProfileId {
 return order[Math.max(0, Math.min(order.length - 1, order.indexOf(id) - steps))];
}
/** The highest profile that is <= requested and that the device can actually encode. */
export function clampProfile(requested: unknown, caps: {maxHeight?: number; maxFps?: number} | null | undefined): Profile {
 let p = getProfile(requested);
 const maxH = caps?.maxHeight, maxF = caps?.maxFps;
 while (p.id !== 'extreme_eco' && ((maxH && p.height > maxH) || (maxF && p.fpsMin > maxF))) p = getProfile(stepProfile(p.id, 1));
 return p;
}
/** Settings the tablet actually applies: fps is capped to what the device supports. */
export function encoderSettings(requested: unknown, caps: {maxHeight?: number; maxFps?: number} | null | undefined) {
 const p = clampProfile(requested, caps);
 return {profile: p.id, height: p.height, fps: Math.min(p.fpsMax, caps?.maxFps || p.fpsMax), bitrateKbps: p.bitrateKbps};
}
/** Adaptive step from measured conditions. Only ever reduces, or restores one level after stable samples. */
export function adaptProfile(current: ProfileId, ceiling: ProfileId, s: {lossPct: number; rttMs: number; bitrateKbps: number; stableSamples: number}): ProfileId {
 const target = getProfile(current).bitrateKbps;
 if (s.lossPct > 8 || s.rttMs > 1500 || (s.bitrateKbps > 0 && s.bitrateKbps < target * 0.5)) return stepProfile(current, 1);
 if (s.lossPct < 2 && s.rttMs < 600 && s.stableSamples >= 6) {
  const up = stepProfile(current, -1);
  return order.indexOf(up) <= order.indexOf(ceiling) ? up : current;
 }
 return current;
}
