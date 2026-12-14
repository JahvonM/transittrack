import { describe, it, expect } from "vitest";
import { scheduledView, lateness } from "../scheduledRun";

const runs = [
  { id: "m:to_work", shift_id: "m", refs: ["ann"], stops: [{ key: "k1", minute: 360 }] },
  { id: "e:to_work", shift_id: "e", refs: ["bob"], stops: [] },
];
const session = {
  staff: [{ id: "ann" }, { id: "bob" }, { id: "cat" }],
  road_stops: { stops: [
    { key: "k1", riders: [{ ref: "ann" }, { ref: "bob" }] },
    { key: "k2", riders: [{ ref: "bob" }] },
    { key: "k3", fixed: true, riders: [] },
  ] },
};

describe("the tablet during a scheduled run", () => {
  it("leaves out riders on the bus's other shifts, keeps everyone on no shift", () => {
    const v = scheduledView(session, runs[0], runs);
    expect(v.staff.map((p) => p.id)).toEqual(["ann", "cat"]);
    expect(v.road_stops.stops.map((s) => s.key)).toEqual(["k1", "k3"]);
    expect(v.road_stops.stops[0].riders.map((r) => r.ref)).toEqual(["ann"]);
    expect(v.road_stops.stops[0].planned_minute).toBe(360);
  });
  it("changes nothing with no run on", () => {
    expect(scheduledView(session, null, runs)).toBe(session);
  });
  it("says how far off plan the bus is", () => {
    expect(lateness(360, 361)).toBe("On time");
    expect(lateness(360, 365)).toBe("5 min late");
    expect(lateness(360, 357)).toBe("3 min early");
    expect(lateness(null, 360)).toBe("");
  });
});
