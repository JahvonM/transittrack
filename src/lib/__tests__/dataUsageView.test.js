import { describe, it, expect } from "vitest";
import { formatBytes, fleetTotals, companyTotals, byUse, pctWidth, planPayload } from "../dataUsageView";
const bus = (name, o = {}) => ({ name, company_id: o.c || "", company_name: o.cn || "", allowance_gb: o.gb ?? 20, used_pct: o.pct ?? 0, restriction: o.r || "normal",
  used: { camera: o.cam ?? 0, audio: 0, app: o.app ?? 0, total: (o.cam ?? 0) + (o.app ?? 0), carrier: o.car ?? 0 } });
describe("data usage view", () => {
  it("formats sizes plainly", () => {
    expect([0, 500, 4.2e6, 1.5e9, 12.34e9].map(formatBytes)).toEqual(["0 MB", "1 KB", "4 MB", "1.50 GB", "12.3 GB"]);
  });
  it("adds up the fleet and counts restricted buses", () => {
    const t = fleetTotals([bus("a", { cam: 1e9, app: 1e8, gb: 20 }), bus("b", { cam: 2e9, r: "reduced", gb: 10, car: 5e9 })]);
    expect(t).toMatchObject({ buses: 2, allowance: 30e9, camera: 3e9, total: 3.1e9, carrier: 5e9, restricted: 1 });
  });
  it("rolls up by company, biggest user first, and names buses with no company", () => {
    const rows = companyTotals([bus("a", { c: "c1", cn: "Alpha", cam: 1e9 }), bus("b", { c: "c2", cn: "Beta", cam: 3e9 }), bus("c", { c: "c1", cn: "Alpha", cam: 1e9 }), bus("d", { cam: 1 })]);
    expect(rows.map((r) => [r.name, r.buses, r.total])).toEqual([["Beta", 1, 3e9], ["Alpha", 2, 2e9], ["No company", 1, 1]]);
  });
  it("puts the buses nearest their limit first, and keeps bars in range", () => {
    expect(byUse([bus("a", { pct: 10 }), bus("b", { pct: 90 }), bus("c", { pct: 90 })]).map((v) => v.name)).toEqual(["b", "c", "a"]);
    expect([pctWidth(150), pctWidth(-3), pctWidth("x"), pctWidth(42.5)]).toEqual(["100%", "0%", "0%", "42.5%"]);
  });
  it("turns the plan form into a request, leaving blanks invalid for the server to refuse", () => {
    const p = planPayload({ scope: "vehicle", vehicle_id: "v1", company_id: "c1", allowance_gb: "20", reduce_pct: "70", restrict_pct: "80", suspend_pct: "90", block_pct: "100", billing_day: "5", camera_profile: "" });
    expect(p).toMatchObject({ operation: "set_plan", scope: "vehicle", vehicle_id: "v1", company_id: "", allowance_gb: 20, billing_day: 5, camera_profile: "" });
    expect(Number.isNaN(planPayload({ scope: "fleet", allowance_gb: "" }).allowance_gb)).toBe(true);
  });
});
