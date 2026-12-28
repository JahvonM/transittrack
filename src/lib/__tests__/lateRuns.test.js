import { describe, expect, it } from "vitest";
import { grenadaMinute, lateRunMessage, lateRuns } from "../../../base44/shared/lateRuns.ts";
import { load, mock, request } from "../../../security-tests/helpers.js";

// 6:45 am in Grenada on 21 December 2026 (UTC-4).
const AT = (h, m) => Date.parse(`2026-12-21T${String(h + 4).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`);
const run = { id: "r1", depart: 6 * 60 + 30, arrive: 7 * 60 + 15 };

describe("late staff runs", () => {
  it("reads the minute of the day in Grenada", () => {
    expect(grenadaMinute(AT(6, 45))).toBe(405);
  });
  it("is late only 10+ minutes after its time, with no driver on the road, and before the run ends", () => {
    expect(lateRuns([run], { busOnRoad: false, now: AT(6, 39) })).toEqual([]);
    expect(lateRuns([run], { busOnRoad: false, now: AT(6, 40) })).toEqual([run]);
    expect(lateRuns([run], { busOnRoad: true, now: AT(6, 45) })).toEqual([]);
    expect(lateRuns([run], { busOnRoad: false, now: AT(7, 16) })).toEqual([]);
    expect(lateRuns([{ id: "x", depart: null }], { busOnRoad: false, now: AT(6, 45) })).toEqual([]);
  });
  it("gives up an hour after a run with no arrival time", () => {
    const open = { id: "r2", depart: 6 * 60 + 30, arrive: null };
    expect(lateRuns([open], { busOnRoad: false, now: AT(7, 30) })).toEqual([open]);
    expect(lateRuns([open], { busOnRoad: false, now: AT(7, 31) })).toEqual([]);
  });
  it("says which bus and run, plainly", () => {
    expect(lateRunMessage("Bus 2", run)).toEqual({
      title: "Your bus is running late",
      body: "Bus 2 hasn't set off for the 6:30 am run yet. Open the app to follow it once it's on the way.",
      data: { type: "bus_late" },
    });
    expect(lateRunMessage("", { depart: 18 * 60 }).body).toBe("Your bus hasn't set off for the 6:00 pm run yet. Open the app to follow it once it's on the way.");
  });
});

describe("the late-bus job", () => {
  it("does nothing on a day with no staff runs", async () => {
    const sdk = mock("admin");
    const r = await load("lateBusAlerts", sdk).default(request({}));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, late_runs: 0, told: 0 });
  });
});
