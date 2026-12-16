import { describe, it, expect } from "vitest";
import { cleanDataUsage } from "../dataUsageReport";
describe("cleanDataUsage", () => {
 it("keeps good numbers and the day", () => {
  expect(cleanDataUsage({ day: "2026-12-14", camera_bytes: 10.4, audio_bytes: 0, app_bytes: 5, junk: 1 })).toEqual({ day: "2026-12-14", camera_bytes: 10, audio_bytes: 0, app_bytes: 5 });
 });
 it("drops bad values and bad days", () => {
  expect(cleanDataUsage({ day: "yesterday", camera_bytes: 1 })).toBeNull();
  expect(cleanDataUsage({ day: "2026-12-14", camera_bytes: -1, app_bytes: "9", audio_bytes: 1e13 })).toBeNull();
  expect(cleanDataUsage(null)).toBeNull();
  expect(cleanDataUsage({ day: "2026-12-14", camera_bytes: -1, app_bytes: 7 })).toEqual({ day: "2026-12-14", app_bytes: 7 });
 });
});
