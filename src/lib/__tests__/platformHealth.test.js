import { describe, it, expect } from "vitest";
import { parseStatus, siteLevel, summariseUsers, SERVICES } from "../../../base44/shared/platformHealth.ts";
describe("platform health", () => {
 it("reads status page answers", () => {
  expect(parseStatus({ status: { indicator: "none", description: "All Systems Operational" } })).toEqual({ level: "ok", text: "All Systems Operational" });
  expect(parseStatus({ status: { indicator: "minor" } }).level).toBe("watch");
  expect(parseStatus({ status: { indicator: "critical" } }).level).toBe("problem");
  expect(parseStatus(null).level).toBe("unknown");
  expect(parseStatus({ status: { indicator: "none", description: "x".repeat(500) } }).text.length).toBe(120);
 });
 it("only uses https addresses", () => { for (const s of SERVICES) expect(s.url.startsWith("https://")).toBe(true); });
 it("grades the site check", () => { expect(siteLevel(true, 200)).toBe("ok"); expect(siteLevel(true, 4000)).toBe("watch"); expect(siteLevel(false, 100)).toBe("problem"); });
 it("counts people without listing them", () => {
  const now = Date.parse("2027-01-31T00:00:00Z"), d = (n) => new Date(now - n * 86400000).toISOString();
  const s = summariseUsers([{ role: "admin", platform_owner: true, created_date: d(100) }, { role: "driver", created_date: d(3) }, { role: "driver", disabled: true, created_date: d(20) }, { created_date: d(40) }], now);
  expect(s).toEqual({ total: 4, by_role: { admin: 1, driver: 2, none: 1 }, new_7d: 1, new_30d: 2, disabled: 1, main_admins: 1 });
 });
});
