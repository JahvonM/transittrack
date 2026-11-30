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
  it("never while loading, offline, unpaired or with the phone unlock open", () => {
    expect(driverWorkSafe({ session: parked, loading: true })).toBe(false);
    expect(driverWorkSafe({ session: parked, offline: true })).toBe(false);
    expect(driverWorkSafe({ session: parked, phoneUnlockOpen: true })).toBe(false);
    expect(driverWorkSafe({ session: null })).toBe(false);
    expect(driverWorkSafe()).toBe(false);
  });
});
