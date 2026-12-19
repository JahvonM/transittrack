import { describe, it, expect } from "vitest";
import { tabletSummary, errorSummary, healthLevel } from "../platformOverview";
const now = Date.parse("2026-12-19T12:00:00Z");
const ago = (m) => new Date(now - m * 60000).toISOString();
const tab = (id, minutes, extra = {}) => ({ id, name: "T" + id, paired: true, helper_health: minutes == null ? {} : { reported_at: ago(minutes), native_app_version: "2.5.0", native_app_code: 18, ...extra } });
describe("platform overview", () => {
 it("counts tablets that reported in the last 10 minutes as online and lists the quiet ones oldest first", () => {
  const s = tabletSummary([tab(1, 2), tab(2, 30), tab(3, null), tab(4, 300), { id: 5, paired: false }, { id: 6, status: "retired" }], now);
  expect(s).toMatchObject({ total: 5, online: 1, stale: 2, silent: 1, unpaired: 1 });
  expect(s.offline.map((x) => x.id)).toEqual([3, 4, 2]);
  expect(s.versions["2.5.0 (build 18)"]).toBe(3);
 });
 it("counts open errors, last hour and day, by area and the commonest messages", () => {
  const e = (m, mins, area, status) => ({ message: m, created_date: ago(mins), area, status });
  const s = errorSummary([e("boom", 5, "Driver tablet"), e("boom", 50, "Driver tablet"), e("other", 200, "Admin"), e("old", 3000, "Admin"), e("fixed", 1, "Admin", "resolved")], now);
  expect(s).toMatchObject({ open: 4, lastHour: 2, lastDay: 3, byArea: { "Driver tablet": 2, Admin: 1 } });
  expect(s.top[0]).toEqual({ message: "boom", count: 2 });
 });
 it("says problem when most tablets are silent or errors spike, watch for smaller issues, ok otherwise", () => {
  const quiet = (n) => Array.from({ length: n }, (_, i) => tab(i, 120));
  expect(healthLevel(tabletSummary(quiet(4), now), errorSummary([], now))).toBe("problem");
  expect(healthLevel(tabletSummary([tab(1, 1), tab(2, 1), tab(3, 60)], now), errorSummary([], now))).toBe("watch");
  expect(healthLevel(tabletSummary([tab(1, 1), tab(2, 1)], now), errorSummary([], now))).toBe("ok");
  expect(healthLevel(tabletSummary([tab(1, 1)], now), { lastHour: 25 })).toBe("problem");
 });
});
