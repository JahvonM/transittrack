import { describe, it, expect } from "vitest";
import {
  easterSunday, grenadaHolidays, holidaysFor, dayTypeOf, cleanShift, cleanDays, runTimes, runAnchor,
  learnedSpeed, busRunsOn, currentRun, shiftOfRider, cleanDates, clockText, FALLBACK_SPEED_MPS, DWELL_S,
} from "../../../base44/shared/staffSchedule.ts";

const shift = (over = {}) => ({ id: "s1", name: "Early", active: true,
  times: { weekday: { pickup: "04:45", dropoff: "19:30" }, holiday: null },
  runs: { to_work: { vehicle_id: "bus-a", adjust: {} }, to_home: { vehicle_id: "bus-a", adjust: {} } }, ...over });

describe("Grenada public holidays", () => {
  it("finds Easter and the holidays that move with it", () => {
    expect(easterSunday(2026)).toBe("2026-04-05");
    expect(easterSunday(2027)).toBe("2027-03-28");
    const names = Object.fromEntries(grenadaHolidays(2026).map((h) => [h.name, h.date]));
    expect(names).toMatchObject({ "Good Friday": "2026-04-03", "Easter Monday": "2026-04-06", "Whit Monday": "2026-05-25",
      "Corpus Christi": "2026-06-04", "Emancipation Day": "2026-08-03", "Carnival Monday": "2026-08-10", "Carnival Tuesday": "2026-08-11",
      "Independence Day": "2026-02-07", "Thanksgiving Day": "2026-10-25" });
  });
  it("keeps a fixed holiday that falls on a Sunday on the next free day", () => {
    const y27 = grenadaHolidays(2027).map((h) => h.date + " " + h.name);
    expect(y27).toContain("2027-02-08 Independence Day (observed)");
    // Christmas 2022 was a Sunday: Boxing Day Monday, Christmas kept Tuesday.
    expect(grenadaHolidays(2022).map((h) => h.date + " " + h.name)).toContain("2022-12-27 Christmas Day (observed)");
  });
  it("applies a company's own changes", () => {
    const changes = [{ date: "2026-04-06", kind: "removed" }, { date: "2026-03-17", kind: "extra", name: "Staff party" }];
    const dates = holidaysFor(2026, changes).map((h) => h.date);
    expect(dates).not.toContain("2026-04-06");
    expect(dates).toContain("2026-03-17");
    expect(dayTypeOf("2026-04-06", changes)).toBe("weekday");
    expect(dayTypeOf("2026-03-17", changes)).toBe("holiday");
    // Monday to Saturday run one timetable; Sundays run the holiday one.
    expect(dayTypeOf("2026-12-12")).toBe("weekday");
    expect(dayTypeOf("2026-12-13")).toBe("holiday");
    expect(dayTypeOf("2026-12-14")).toBe("weekday");
    expect(dayTypeOf("2026-12-25")).toBe("holiday");
  });
});

describe("checking a shift", () => {
  it("keeps bus times and runs, drops bad stop changes", () => {
    const { shift: s } = cleanShift({ name: " Early ", times: { weekday: { pickup: "04:45", dropoff: "19:30" }, holiday: { pickup: "", dropoff: "23:30" } },
      runs: { to_work: { vehicle_id: "bus-a", adjust: { k1: 3, k2: 0, k3: 500, k4: 2.5 } } } });
    expect(s.name).toBe("Early");
    expect(s.times).toEqual({ weekday: { pickup: "04:45", dropoff: "19:30" }, holiday: { pickup: "", dropoff: "23:30" } });
    expect(s.runs.to_work.adjust).toEqual({ k1: 3 });
    expect(s.runs.to_home.vehicle_id).toBe("");
  });
  it("refuses a nameless shift, bad times, or one with no times at all", () => {
    expect(cleanShift({ times: { weekday: { pickup: "04:45" } } }).error).toMatch(/name/);
    expect(cleanShift({ name: "A", times: { weekday: { pickup: "4:45am" } } }).error).toMatch(/times/);
    expect(cleanShift({ name: "A", times: { weekday: { pickup: "", dropoff: "" } } }).error).toMatch(/at least one/);
  });
  it("keeps only known shifts on a person's week", () => {
    expect(cleanDays({ 1: "s1", 2: "nope", 6: "s1" }, new Set(["s1"]))).toEqual({ 0: "", 1: "s1", 2: "", 3: "", 4: "", 5: "", 6: "s1" });
  });
});

describe("stop times", () => {
  const stops = [{ key: "a", name: "Grand Roy", along: 0 }, { key: "b", name: "Palmiste", along: 6000 }];
  it("drives a pickup run forward from when the bus leaves its first stop", () => {
    // 10 m/s: 30 s at Grand Roy, 6000 m = 600 s to Palmiste, 30 s there, 4000 m = 400 s to work.
    const r = runTimes({ stops, roadLength: 10000, speed: 10, direction: "to_work", anchor: 4 * 60 + 45 });
    expect(r.stops.map((s) => s.minute)).toEqual([285, Math.round(285 + (DWELL_S + 600) / 60)]);
    expect(r.depart).toBe(285);
    expect(r.arrive).toBe(Math.round(285 + (600 + DWELL_S + DWELL_S + 400) / 60));
  });
  it("drives a drop-off run backwards from work, and applies the admin's changes", () => {
    const r = runTimes({ stops, roadLength: 10000, speed: 10, direction: "to_home", anchor: 15 * 60 + 10, adjust: { a: 5 } });
    expect(r.stops.map((s) => s.name)).toEqual(["Palmiste", "Grand Roy"]);
    expect(r.stops[0].minute).toBe(Math.round(910 + 400 / 60));
    expect(r.stops[1].adjust).toBe(5);
    expect(r.stops[1].minute).toBe(r.stops[1].auto + 5);
    expect(r.depart).toBe(910);
  });
  it("uses the route's learned speed, or a cautious default", () => {
    expect(learnedSpeed(null)).toBe(FALLBACK_SPEED_MPS);
    const legs = { "12.0,-61.7>12.01,-61.7": { all: { median: 200 } } };
    expect(learnedSpeed({ legs })).toBeCloseTo((1112 * 1.3) / 200, 0);
  });
  it("anchors runs on the shift's bus times for the kind of day", () => {
    expect(runAnchor(shift(), "weekday", "to_work")).toBe(285);
    expect(runAnchor(shift(), "weekday", "to_home")).toBe(19 * 60 + 30);
    expect(runAnchor(shift(), "holiday", "to_work")).toBeNull();
    expect(runAnchor(shift({ times: { holiday: { pickup: "", dropoff: "23:30" } } }), "holiday", "to_work")).toBeNull();
    expect(clockText(285)).toBe("4:45 AM");
    expect(clockText(1170)).toBe("7:30 PM");
  });
});

describe("a bus's day", () => {
  const roadStops = { roadLength: 10000, stops: [{ key: "a", name: "Grand Roy", along: 0 }] };
  it("lists today's runs in order, none on a day the shift doesn't run", () => {
    const runs = busRunsOn({ shifts: [shift(), shift({ id: "s2", name: "Late", times: { weekday: { pickup: "13:00", dropoff: "23:30" } } })], date: "2026-12-14", busId: "bus-a", roadStops, speed: 10 });
    expect(runs.map((r) => r.shift_name + " " + r.direction)).toEqual(["Early to_work", "Late to_work", "Early to_home", "Late to_home"]);
    expect(busRunsOn({ shifts: [shift()], date: "2026-12-25", busId: "bus-a", roadStops, speed: 10 })).toEqual([]);
    expect(busRunsOn({ shifts: [shift()], date: "2026-12-13", busId: "bus-a", roadStops, speed: 10 })).toEqual([]);
    expect(busRunsOn({ shifts: [shift()], date: "2026-12-14", busId: "bus-b", roadStops, speed: 10 })).toEqual([]);
  });
  it("runs one bus once when several shifts leave together", () => {
    const shifts = [shift(), shift({ id: "s2", name: "Early, out 9 PM", times: { weekday: { pickup: "04:45", dropoff: "21:00" } } }), shift({ id: "s3", name: "Early, out 11:30 PM", times: { weekday: { pickup: "04:45", dropoff: "23:30" } } })];
    const runs = busRunsOn({ shifts, date: "2026-12-12", busId: "bus-a", roadStops, speed: 10 });
    expect(runs.map((r) => [r.direction, clockText(r.depart), r.shift_ids.length])).toEqual([["to_work", "4:45 AM", 3], ["to_home", "7:30 PM", 1], ["to_home", "9:00 PM", 1], ["to_home", "11:30 PM", 1]]);
  });
  it("picks the run in progress, else the next within 90 minutes", () => {
    const runs = busRunsOn({ shifts: [shift()], date: "2026-12-14", busId: "bus-a", roadStops, speed: 10 });
    expect(currentRun(runs, 3 * 60)).toBeNull();
    expect(currentRun(runs, 4 * 60)?.direction).toBe("to_work");
    expect(currentRun(runs, 5 * 60)?.direction).toBe("to_work");
    expect(currentRun(runs, 19 * 60)?.direction).toBe("to_home");
  });
  it("finds each rider's shift for the day", () => {
    const assignments = [{ person_key: "contact:c1", days: { 1: "s1", 6: "s2" } }, { person_key: "user:u2", user_id: "u2", days: { 1: "s2" } }];
    expect(shiftOfRider({ contact_id: "c1" }, "2026-12-14", assignments)).toBe("s1");
    expect(shiftOfRider({ contact_id: "c1" }, "2026-12-19", assignments)).toBe("s2");
    expect(shiftOfRider({ user_id: "u2", contact_id: "c9" }, "2026-12-14", assignments)).toBe("s2");
    expect(shiftOfRider({ user_id: "u3" }, "2026-12-14", assignments)).toBe("");
  });
  it("lets a single date win over the usual week", () => {
    const assignments = [{ person_key: "contact:c1", days: { 1: "s1" }, dates: { "2026-12-14": "off", "2026-12-15": "s2", "2026-12-20": "s3" } }];
    expect(shiftOfRider({ contact_id: "c1" }, "2026-12-14", assignments)).toBe("");
    expect(shiftOfRider({ contact_id: "c1" }, "2026-12-15", assignments)).toBe("s2");
    expect(shiftOfRider({ contact_id: "c1" }, "2026-12-20", assignments)).toBe("s3");
    expect(shiftOfRider({ contact_id: "c1" }, "2026-12-21", assignments)).toBe("s1");
  });
  it("keeps only upcoming dates within a year, on known shifts or off", () => {
    const ids = new Set(["s1"]);
    expect(cleanDates({ "2026-12-12": "s1", "2026-12-13": "s1", "2026-12-25": "off", "2026-12-26": "gone", "2028-01-01": "s1", "not-a-date": "s1" }, ids, "2026-12-13"))
      .toEqual({ "2026-12-13": "s1", "2026-12-25": "off" });
    expect(cleanDates(null, ids, "2026-12-13")).toEqual({});
  });
});
