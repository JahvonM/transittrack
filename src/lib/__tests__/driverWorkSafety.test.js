import { describe, it, expect } from "vitest";
import { driverWorkSafe } from "../driverWorkSafety.js";

const parked = { vehicle: { tracking_active: false, speed: 0 } };

describe("driverWorkSafe", () => {
  it("allows an update on a parked bus with no shift, even after the driver unlocked it today", () => {
    expect(driverWorkSafe({ session: parked })).toBe(true);
  });
  it("never while a shift is open, the bus is tracking or moving, or its speed is unknown", () => {
    expect(driverWorkSafe({ session: { ...parked, open_shift: { id: "s1" } } })).toBe(false);
    expect(driverWorkSafe({ session: { vehicle: { tracking_active: true, speed: 0 } } })).toBe(false);
    expect(driverWorkSafe({ session: { vehicle: { speed: 0 } } })).toBe(false);
    expect(driverWorkSafe({ session: { vehicle: { tracking_active: false, speed: 3 } } })).toBe(false);
    expect(driverWorkSafe({ session: { vehicle: { tracking_active: false } } })).toBe(false);
  });
  it("counts tracking left on as off once the bus has sent no position for 10 minutes", () => {
    const now = Date.parse("2026-12-02T12:00:00Z");
    const at = (min) => new Date(now - min * 60_000).toISOString();
    const left = (min) => ({ vehicle: { tracking_active: true, speed: 0, last_location_update: at(min) } });
    expect(driverWorkSafe({ session: left(11), now })).toBe(true);
    expect(driverWorkSafe({ session: left(9), now })).toBe(false);
    expect(driverWorkSafe({ session: { vehicle: { tracking_active: true, speed: 0 } }, now })).toBe(false);
    expect(driverWorkSafe({ session: { vehicle: { tracking_active: true, speed: 0, last_location_update: "garbage" } }, now })).toBe(false);
    expect(driverWorkSafe({ session: { ...left(60), open_shift: { id: "s1" } }, now })).toBe(false);
  });
  it("never while loading, offline, unpaired or with the phone unlock open", () => {
    expect(driverWorkSafe({ session: parked, loading: true })).toBe(false);
    expect(driverWorkSafe({ session: parked, offline: true })).toBe(false);
    expect(driverWorkSafe({ session: parked, phoneUnlockOpen: true })).toBe(false);
    expect(driverWorkSafe({ session: null })).toBe(false);
    expect(driverWorkSafe()).toBe(false);
  });
});
