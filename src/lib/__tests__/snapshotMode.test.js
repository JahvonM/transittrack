import { describe, it, expect } from "vitest";
import { snapshotSeconds, ageText, isStale } from "../snapshotMode";
describe("snapshot mode", () => {
  it("accepts only the offered intervals", () => {
    expect([snapshotSeconds(30), snapshotSeconds(7), snapshotSeconds(undefined), snapshotSeconds(0)]).toEqual([30, 0, 0, 0]);
  });
  it("describes how old a snapshot is", () => {
    expect([2000, 30000, 120000, 3600000, 7200000].map(ageText)).toEqual(["just now", "30 s ago", "2 min ago", "60 min ago", "2 h ago"]);
  });
  it("marks a snapshot out of date after two missed refreshes", () => {
    expect(isStale(60000, 30)).toBe(false);
    expect(isStale(91000, 30)).toBe(true);
    expect(isStale(400000, 300)).toBe(false);
  });
});
