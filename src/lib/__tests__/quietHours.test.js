import { describe, it, expect } from "vitest";
import { cleanQuietHours, inQuietHours } from "../../../base44/shared/quietHours.ts";

// Grenada is UTC-4, so 03:00Z on 2026-12-30 is 11pm on Tuesday 29 December.
const at = (iso) => new Date(iso).getTime();

describe("quiet hours", () => {
  it("cleans what is saved", () => {
    expect(cleanQuietHours(null)).toEqual({ on: false, from: "22:00", to: "06:00", days: [0, 1, 2, 3, 4, 5, 6] });
    expect(cleanQuietHours({ on: "yes", from: "25:00", to: "7:00", days: [3, 3, 1, 8, "2"] })).toEqual({ on: false, from: "22:00", to: "06:00", days: [1, 3] });
  });
  it("is off unless switched on", () => {
    expect(inQuietHours({ on: false }, at("2026-12-30T03:00:00Z"))).toBe(false);
    expect(inQuietHours(undefined, at("2026-12-30T03:00:00Z"))).toBe(false);
  });
  it("runs past midnight and counts as the day it started", () => {
    const q = { on: true, from: "22:00", to: "06:00", days: [2] }; // Tuesday nights
    expect(inQuietHours(q, at("2026-12-30T01:59:00Z"))).toBe(false); // 9:59pm Tue
    expect(inQuietHours(q, at("2026-12-30T02:00:00Z"))).toBe(true); // 10pm Tue
    expect(inQuietHours(q, at("2026-12-30T09:59:00Z"))).toBe(true); // 5:59am Wed, still Tuesday night
    expect(inQuietHours(q, at("2026-12-30T10:00:00Z"))).toBe(false); // 6am Wed
    expect(inQuietHours(q, at("2026-12-31T02:00:00Z"))).toBe(false); // 10pm Wed
  });
  it("handles a daytime span and ignores one that starts and ends together", () => {
    expect(inQuietHours({ on: true, from: "13:00", to: "15:00", days: [3] }, at("2026-12-30T18:00:00Z"))).toBe(true); // 2pm Wed
    expect(inQuietHours({ on: true, from: "13:00", to: "15:00", days: [3] }, at("2026-12-30T19:00:00Z"))).toBe(false);
    expect(inQuietHours({ on: true, from: "13:00", to: "13:00", days: [3] }, at("2026-12-30T17:00:00Z"))).toBe(false);
  });
});
