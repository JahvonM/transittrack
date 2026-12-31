import { describe, it, expect } from "vitest";
import { coverChoices, coverDates, grenadaMinute, windowsOverlap } from "../../../base44/shared/driverCover.ts";

describe("driver cover rules", () => {
  it("lists each day off, up to two weeks", () => {
    expect(coverDates("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(coverDates("2027-01-01", "2027-03-01")).toHaveLength(14);
  });
  it("reads a job time in Grenada on that day only", () => {
    expect(grenadaMinute("2026-12-30T15:00:00Z", "2026-12-30")).toBe(660);
    expect(grenadaMinute("2026-12-31T02:00:00Z", "2026-12-30")).toBe(1320);
    expect(grenadaMinute("2026-12-31T15:00:00Z", "2026-12-30")).toBeNull();
  });
  it("counts times within 15 minutes as a clash", () => {
    expect(windowsOverlap({ start: 360, end: 420 }, { start: 430, end: 480 })).toBe(true);
    expect(windowsOverlap({ start: 360, end: 420 }, { start: 440, end: 480 })).toBe(false);
  });
  it("puts free drivers first, least busy first", () => {
    const work = [{ label: "run", start: 360, end: 420 }];
    const r = coverChoices(work, [
      { id: "a", name: "Ann", work: [{ label: "Bus B run 6:10 AM", start: 370, end: 430 }] },
      { id: "b", name: "Bob", off: true, work: [] },
      { id: "c", name: "Cat", work: [{ label: "late", start: 900, end: 960 }] },
      { id: "d", name: "Dan", work: [] },
    ]);
    expect(r.free.map((f) => f.name)).toEqual(["Dan", "Cat"]);
    expect(r.busy).toEqual([{ id: "a", name: "Ann", reason: "Busy: Bus B run 6:10 AM" }, { id: "b", name: "Bob", reason: "Off that day" }]);
  });
});
