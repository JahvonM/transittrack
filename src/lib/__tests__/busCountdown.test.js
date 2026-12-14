import { describe, expect, it } from "vitest";
import { arrivalTime, countdownStep, MOVE_AFTER_MS } from "../busCountdown";

describe("lock-screen bus countdown", () => {
  it("counts down only while a bus is on its way with a sensible time", () => {
    expect(arrivalTime({ active: true, mins: 5, now: 1_000 })).toBe(1_000 + 300_000);
    expect(arrivalTime({ active: false, mins: 5, now: 0 })).toBeNull();
    expect(arrivalTime({ active: true, mins: null, now: 0 })).toBeNull();
    expect(arrivalTime({ active: true, mins: 0, now: 0 })).toBeNull();
    expect(arrivalTime({ active: true, mins: 400, now: 0 })).toBeNull();
  });

  it("starts, ignores small wobbles, moves on a real change, and ends", () => {
    const a = { arrivesAt: 100_000, bus: "Bus 12", stop: "Harbour Road" };
    expect(countdownStep(null, a)).toEqual({ type: "start", ...a });
    expect(countdownStep(a, { ...a, arrivesAt: a.arrivesAt + MOVE_AFTER_MS - 1 })).toBeNull();
    expect(countdownStep(a, { ...a, arrivesAt: a.arrivesAt + MOVE_AFTER_MS + 1 })).toMatchObject({ type: "start" });
    expect(countdownStep(a, { ...a, bus: "Bus 14" })).toMatchObject({ type: "start", bus: "Bus 14" });
    expect(countdownStep(a, null)).toEqual({ type: "end" });
    expect(countdownStep(null, null)).toBeNull();
  });
});
