import { describe, it, expect } from "vitest";
import { dayStart, placeJobs, span, timelineHours } from "../jobTimeline.js";

// The Jobs day timeline: the hours it shows, and where jobs sit.
const day = "2026-12-01";
const at = (h, m = 0) => new Date(`${day}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00`).toISOString();
const job = (id, h, m, endH, endM, extra = {}) => ({ id, scheduled_time: at(h, m), end_time: endH == null ? undefined : at(endH, endM), status: "scheduled", ...extra });
const notToday = dayStart("2026-11-01");

describe("jobs day timeline", () => {
  it("shows 6 am to 10 pm, widened to fit early, late and now", () => {
    expect(timelineHours([job("a", 9, 0, 10, 0)], day, notToday)).toEqual({ first: 6, last: 22 });
    expect(timelineHours([job("a", 4, 30, 5, 15), job("b", 22, 10, 23, 20)], day, notToday)).toEqual({ first: 4, last: 24 });
    expect(timelineHours([], day, new Date(at(5, 40)).getTime())).toEqual({ first: 5, last: 22 });
    // A job that runs past midnight stops at the edge of the day.
    expect(timelineHours([job("late", 23, 0, 23, 59), { id: "x", scheduled_time: at(23, 30), end_time: "2026-12-02T03:00:00" }], day, notToday).last).toBe(24);
  });

  it("puts overlapping jobs on one bus one above the other, and the rest on one row", () => {
    const { placed, rows } = placeJobs([job("c", 13, 0, 14, 0), job("a", 9, 0, 11, 0), job("b", 10, 0, 12, 0), job("d", 11, 0, 12, 30), job("none", 0, 0, 0, 0, { scheduled_time: "" })]);
    expect(rows).toBe(2);
    expect(placed.map((p) => [p.job.id, p.row])).toEqual([["a", 0], ["b", 1], ["d", 0], ["c", 0]]);
  });

  it("places a job by its time, and keeps it inside the day shown", () => {
    const hours = { first: 6, last: 22 };
    const a = job("a", 9, 30, 11, 0);
    expect(span(Date.parse(a.scheduled_time), Date.parse(a.end_time), day, hours, 100)).toEqual({ left: 350, width: 150 });
    expect(span(Date.parse(at(5, 0)), Date.parse(at(7, 0)), day, hours, 100)).toEqual({ left: 0, width: 100 });
    expect(span(Date.parse(at(21, 0)), Date.parse(at(23, 0)), day, hours, 100)).toEqual({ left: 1500, width: 100 });
  });
});
