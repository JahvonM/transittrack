import { describe, it, expect } from "vitest";
import { PROFILES, DEFAULT_PROFILE, getProfile, stepProfile, clampProfile, encoderSettings, adaptProfile } from "../../../base44/shared/cameraProfiles.ts";
import { DEFAULT_POLICY, resolvePolicy, restrictionFor, streamingAllowance } from "../../../base44/shared/dataPolicy.ts";

describe("camera profiles", () => {
  it("has the six agreed profiles and defaults to Ultra Eco", () => {
    expect(PROFILES.map((p) => p.bitrateKbps)).toEqual([30, 50, 100, 300, 1000, 2000]);
    expect(DEFAULT_PROFILE).toBe("ultra_eco");
    expect(getProfile("nonsense").id).toBe("ultra_eco");
  });
  it("clamps to device capability, never below Extreme Eco", () => {
    expect(clampProfile("hd", { maxHeight: 480 }).id).toBe("standard");
    expect(clampProfile("hd", { maxHeight: 100 }).id).toBe("extreme_eco");
    expect(clampProfile("high", null).id).toBe("high");
    expect(encoderSettings("hd", { maxHeight: 720, maxFps: 15 })).toMatchObject({ profile: "high", fps: 15 });
  });
  it("adapts down on bad networks and up only slowly, never above the ceiling", () => {
    expect(adaptProfile("standard", "high", { lossPct: 12, rttMs: 100, bitrateKbps: 300, stableSamples: 0 })).toBe("eco");
    expect(adaptProfile("eco", "high", { lossPct: 0, rttMs: 100, bitrateKbps: 100, stableSamples: 2 })).toBe("eco");
    expect(adaptProfile("eco", "high", { lossPct: 0, rttMs: 100, bitrateKbps: 100, stableSamples: 6 })).toBe("standard");
    expect(adaptProfile("eco", "eco", { lossPct: 0, rttMs: 100, bitrateKbps: 100, stableSamples: 9 })).toBe("eco");
    expect(stepProfile("extreme_eco", 3)).toBe("extreme_eco");
  });
});

describe("mobile data policy", () => {
  const gb = (n) => n * 1e9;
  it("applies the default 70/80/90/100% steps", () => {
    expect(restrictionFor(gb(13.9), DEFAULT_POLICY)).toBe("normal");
    expect(restrictionFor(gb(14), DEFAULT_POLICY)).toBe("reduced");
    expect(restrictionFor(gb(16), DEFAULT_POLICY)).toBe("on_demand_only");
    expect(restrictionFor(gb(18), DEFAULT_POLICY)).toBe("suspended");
    expect(restrictionFor(gb(20), DEFAULT_POLICY)).toBe("blocked");
  });
  it("uses each vehicle's own allowance and thresholds", () => {
    const p = resolvePolicy({ allowanceGb: 5, reducePct: 50 });
    expect(restrictionFor(gb(2.5), p)).toBe("reduced");
    expect(resolvePolicy({ reducePct: 95, restrictPct: 80 })).toMatchObject({ reducePct: 70, restrictPct: 80 });
    expect(resolvePolicy({ allowanceGb: -3 }).allowanceGb).toBe(20);
  });
  it("lowers quality, then stops routine streaming, then blocks", () => {
    expect(streamingAllowance("normal", "standard")).toMatchObject({ routine: true, profile: "standard" });
    expect(streamingAllowance("reduced", "standard")).toMatchObject({ routine: true, profile: "ultra_eco" });
    expect(streamingAllowance("on_demand_only", "hd")).toMatchObject({ routine: false, onDemand: true });
    expect(streamingAllowance("blocked", "hd")).toMatchObject({ routine: false, onDemand: false });
  });
});

import { resolvePlan, billingPeriodStart, nextPeriodStart, usageTotals, projectPeriod, estimateCameraBytes } from "../../../base44/shared/dataPolicy.ts";
describe("data plans and totals", () => {
  const plans = [
    { scope: "fleet", allowance_gb: 20 },
    { scope: "company", company_id: "c1", allowance_gb: 10, billing_day: 15 },
    { scope: "vehicle", vehicle_id: "v1", allowance_gb: 5, reduce_pct: 50 },
  ];
  it("uses the most specific plan", () => {
    expect(resolvePlan(plans, { id: "v1", company_id: "c1" }).policy.allowanceGb).toBe(5);
    expect(resolvePlan(plans, { id: "v2", company_id: "c1" })).toMatchObject({ scope: "company", billingDay: 15 });
    expect(resolvePlan(plans, { id: "v3", company_id: "c9" }).scope).toBe("fleet");
    expect(resolvePlan([], { id: "v3" })).toMatchObject({ scope: "default", billingDay: 1 });
  });
  it("finds the billing cycle that contains a date", () => {
    const t = Date.UTC(2026, 11, 14);
    expect(billingPeriodStart(t, 1)).toBe("2026-12-01");
    expect(billingPeriodStart(t, 20)).toBe("2026-11-20");
    expect(billingPeriodStart(t, 14)).toBe("2026-12-14");
    expect(nextPeriodStart("2026-11-20")).toBe("2026-12-20");
    expect(nextPeriodStart("2026-12-01")).toBe("2027-01-01");
  });
  it("totals measured and estimated use without mixing in the carrier's figure", () => {
    const t = usageTotals([{ camera_bytes: 100, camera_estimated_bytes: 300, audio_bytes: 10, app_bytes: 5, carrier_reported_bytes: 999 }, { camera_bytes: 50, app_bytes: 5 }]);
    expect(t).toMatchObject({ cameraMeasured: 150, cameraEstimated: 0, camera: 150, audio: 10, app: 10, total: 170, carrier: 999 });
    // Days with no tablet report fall back to the estimate.
    expect(usageTotals([{ camera_bytes: 100, camera_estimated_bytes: 300 }, { camera_estimated_bytes: 40 }])).toMatchObject({ cameraMeasured: 100, cameraEstimated: 40, camera: 140 });
  });
  it("projects the cycle only once there is a day of data, and estimates camera bytes", () => {
    const start = "2026-12-01";
    expect(projectPeriod(1000, start, Date.UTC(2026, 11, 1, 12))).toBeNull();
    expect(projectPeriod(1000, start, Date.UTC(2026, 11, 11))).toBe(3100);
    expect(estimateCameraBytes(60000, 50)).toBe(375000);
    expect(estimateCameraBytes(-5, 50)).toBe(0);
  });
});
