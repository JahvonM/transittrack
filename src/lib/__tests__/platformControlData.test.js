import { describe, it, expect } from "vitest";
import { groupErrors, monthUsage, tabletHealth, alertRecipients, cleanAlertText } from "../../../base44/shared/platformControlData.ts";
const now = Date.parse("2027-01-15T12:00:00Z"), at = (m) => new Date(now - m * 60000).toISOString();
describe("platform control data", () => {
 it("groups open errors, counts people without exposing them, and lists ids", () => {
  const g = groupErrors([
   { id: "1", message: "boom", area: "Driver", created_date: at(10), user_email: "a@x.co", stack: "s1" },
   { id: "2", message: "boom", area: "Driver", created_date: at(5), user_email: "A@x.co" },
   { id: "3", message: "boom", area: "Driver", created_date: at(300), user_email: "b@x.co" },
   { id: "4", message: "other", created_date: at(1) },
   { id: "5", message: "fixed", status: "resolved", created_date: at(1) },
  ], now);
  expect(g.map((x) => x.message)).toEqual(["other", "boom"]);
  expect(g[1]).toMatchObject({ count: 3, people: 2, last_hour: 2, ids: ["1", "2", "3"] });
  expect(JSON.stringify(g)).not.toContain("@x.co");
 });
 it("totals this month's data per vehicle against the allowance", () => {
  const u = monthUsage([
   { vehicle_id: "v1", day: "2027-01-02", camera_bytes: 5e9, app_bytes: 1e9 }, { vehicle_id: "v1", day: "2027-01-03", camera_bytes: 4e9 },
   { vehicle_id: "v2", day: "2027-01-03", camera_bytes: 1e9 }, { vehicle_id: "v1", day: "2026-12-30", camera_bytes: 9e9 },
  ], 20, new Date(now));
  expect(u.vehicles[0]).toEqual({ vehicle_id: "v1", used_gb: 10, pct: 50 });
  expect(u.vehicles[1]).toMatchObject({ vehicle_id: "v2", pct: 5 });
  expect(monthUsage([], 0, new Date(now)).allowance_gb).toBe(20);
 });
 it("shows only safe tablet health fields", () => {
  expect(tabletHealth({ helper_health: { network_type: "wifi", free_storage_mb: 900, access_token: "secret", model: "x".repeat(200) }, app_health: { cellular_bars: 3 } }))
   .toMatchObject({ network_type: "wifi", free_storage_mb: 900, cellular_bars: 3 });
  expect(tabletHealth({ helper_health: { access_token: "secret" } })).toEqual({});
 });
 it("limits alert emails to main admins and IT support", () => {
  expect(alertRecipients(["Owner@x.co", "stranger@evil.co", "it@x.co"], ["owner@x.co"], "it@x.co", "owner@x.co")).toEqual(["owner@x.co", "it@x.co"]);
  expect(alertRecipients(undefined, ["owner@x.co"], "it@x.co", "Owner@x.co")).toEqual(["owner@x.co"]);
  expect(alertRecipients(["stranger@evil.co"], ["owner@x.co"], "it@x.co", "owner@x.co")).toEqual([]);
  const c = cleanAlertText("Hi\r\nBcc: x", "<b>hello</b>"); expect(c.subject).toBe("Hi Bcc: x"); expect(c.text).not.toMatch(/[<>]/);
 });
});
