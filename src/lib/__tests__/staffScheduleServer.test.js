import { describe, it, expect } from "vitest";
import { mock, load, request } from "../../../security-tests/helpers.js";
import { busSchedule, suggestStopTimes } from "../../../base44/shared/staffScheduleData.ts";
import { addDays, scheduleToday, weekdayOf } from "../../../base44/shared/staffSchedule.ts";

const allWeek = (id) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, id]));
const morning = { name: "Morning", times: { weekday: { start: "07:00", end: "15:00" }, weekend: { start: "07:00", end: "15:00" }, holiday: { start: "07:00", end: "15:00" } },
  runs: { to_work: { vehicle_id: "bus-a" }, to_home: { vehicle_id: "bus-a" } } };

function setup(role) {
  const sdk = mock(role);
  const handler = load("staffSchedule", sdk).default;
  const send = async (body) => { const r = await handler(request(body)); return { status: r.status, body: await r.json() }; };
  return { sdk, send };
}

describe("staffSchedule: who can change the schedule", () => {
  it("lets a company manager build their own company's shifts and staff weeks", async () => {
    const { sdk, send } = setup("company");
    const loaded = await send({ action: "load" });
    expect(loaded.status).toBe(200);
    expect(loaded.body.company.id).toBe("a");
    expect(loaded.body.people.map((p) => p.name)).toContain("Caller");
    const saved = await send({ action: "save_shift", shift: morning });
    expect(saved.status).toBe(200);
    expect(saved.body.shifts).toHaveLength(1);
    expect(sdk.tables.StaffShift[0]).toMatchObject({ company_id: "a", name: "Morning", runs: { to_work: { vehicle_id: "bus-a", vehicle_name: "Bus A" } } });
    const shiftId = sdk.tables.StaffShift[0].id;
    const person = loaded.body.people.find((p) => p.name === "Caller");
    expect((await send({ action: "save_assignment", person_key: person.key, days: { 1: shiftId, 2: "made-up" } })).body.days).toMatchObject({ 1: shiftId, 2: "" });
  });
  it("keeps a manager to their own company and its buses", async () => {
    const { send } = setup("company");
    expect((await send({ action: "load", company_id: "b" })).status).toBe(403);
    expect((await send({ action: "save_shift", shift: { ...morning, runs: { to_work: { vehicle_id: "bus-b" } } } })).status).toBe(400);
  });
  it("refuses staff and signed-out callers", async () => {
    expect((await setup("staff").send({ action: "load" })).status).toBe(403);
    expect((await setup("staff").send({ action: "save_shift", shift: morning })).status).toBe(403);
    expect((await setup(null).send({ action: "load" })).status).toBe(401);
  });
  it("lets an admin pick any company, and takes people off a deleted shift", async () => {
    const { sdk, send } = setup("admin");
    const loaded = await send({ action: "load", company_id: "a" });
    expect(loaded.body.companies.map((c) => c.id)).toEqual(expect.arrayContaining(["a", "b"]));
    await send({ action: "save_shift", company_id: "a", shift: morning });
    const shiftId = sdk.tables.StaffShift[0].id;
    await send({ action: "save_assignment", company_id: "a", person_key: "contact:rider", days: allWeek(shiftId) });
    await send({ action: "delete_shift", company_id: "a", id: shiftId });
    expect(sdk.tables.StaffShift).toHaveLength(0);
    expect(Object.values(sdk.tables.StaffShiftAssignment[0].days).every((v) => v === "")).toBe(true);
  });
  it("changes one person's shift for a single date, and keeps it when their week changes", async () => {
    const { sdk, send } = setup("admin");
    await send({ action: "save_shift", company_id: "a", shift: morning });
    await send({ action: "save_shift", company_id: "a", shift: { ...morning, name: "Late" } });
    const [early, late] = sdk.tables.StaffShift.map((s) => s.id);
    const soon = addDays(scheduleToday(), 3);
    await send({ action: "save_assignment", company_id: "a", person_key: "contact:rider", days: allWeek(early) });
    const r = await send({ action: "save_date", company_id: "a", person_key: "contact:rider", date: soon, shift_id: late });
    expect(r.status).toBe(200);
    expect(r.body.dates).toEqual({ [soon]: late });
    await send({ action: "save_date", company_id: "a", person_key: "contact:rider", date: addDays(soon, 1), shift_id: "off" });
    await send({ action: "save_assignment", company_id: "a", person_key: "contact:rider", days: allWeek(late) });
    const loaded = await send({ action: "load", company_id: "a" });
    expect(loaded.body.people.find((p) => p.key === "contact:rider").dates).toEqual({ [soon]: late, [addDays(soon, 1)]: "off" });
    // Back to the usual week, a past date, or an unknown shift.
    expect((await send({ action: "save_date", company_id: "a", person_key: "contact:rider", date: soon, shift_id: "" })).body.dates).toEqual({ [addDays(soon, 1)]: "off" });
    expect((await send({ action: "save_date", company_id: "a", person_key: "contact:rider", date: addDays(scheduleToday(), -1), shift_id: late })).status).toBe(400);
    expect((await send({ action: "save_date", company_id: "a", person_key: "contact:rider", date: soon, shift_id: "made-up" })).status).toBe(400);
    // A deleted shift leaves no dates behind.
    await send({ action: "save_date", company_id: "a", person_key: "contact:rider", date: soon, shift_id: late });
    await send({ action: "delete_shift", company_id: "a", id: late });
    expect(sdk.tables.StaffShiftAssignment[0].dates).toEqual({ [addDays(soon, 1)]: "off" });
  });
  it("refuses date changes from staff", async () => {
    expect((await setup("staff").send({ action: "save_date", person_key: "user:caller", date: addDays(scheduleToday(), 1), shift_id: "off" })).status).toBe(403);
  });
  it("saves a company's holiday changes", async () => {
    const { send } = setup("admin");
    const r = await send({ action: "save_holiday", company_id: "a", date: "2026-04-06", kind: "removed" });
    expect(r.status).toBe(200);
    expect(r.body.holidays.years[0].effective.map((h) => h.date)).not.toContain("2026-04-06");
    expect((await send({ action: "save_holiday", company_id: "a", date: "2026-03-17", kind: "extra" })).status).toBe(400);
  });
});

describe("staff see their own week", () => {
  it("shows their shift, bus and times for the next 7 days", async () => {
    const { sdk, send } = setup("staff");
    sdk.tables.StaffShift = [{ id: "s1", company_id: "a", ...morning, arrive_before_min: 10, leave_after_min: 10, runs: { to_work: { vehicle_id: "bus-a", adjust: {} }, to_home: { vehicle_id: "bus-a", adjust: {} } } }];
    sdk.tables.StaffShiftAssignment = [{ id: "as1", company_id: "a", person_key: "user:caller", user_id: "caller", days: allWeek("s1") }];
    const r = await send({ action: "mine" });
    expect(r.status).toBe(200);
    expect(r.body.days).toHaveLength(7);
    expect(r.body.days[0]).toMatchObject({ date: scheduleToday(), shift: { name: "Morning", start: 420, end: 900 }, pickup: { bus_name: "Bus A", arrive: 410 }, dropoff: { bus_name: "Bus A", leaves: 910 } });
  });
  it("shows a changed date and a day off", async () => {
    const { sdk, send } = setup("staff");
    const today = scheduleToday();
    sdk.tables.StaffShift = [{ id: "s1", company_id: "a", ...morning, arrive_before_min: 10, leave_after_min: 10, runs: { to_work: { vehicle_id: "bus-a", adjust: {} }, to_home: { vehicle_id: "bus-a", adjust: {} } } },
      { id: "s2", company_id: "a", ...morning, name: "Overtime", arrive_before_min: 10, leave_after_min: 10, runs: { to_work: { vehicle_id: "bus-a", adjust: {} }, to_home: { vehicle_id: "bus-a", adjust: {} } } }];
    sdk.tables.StaffShiftAssignment = [{ id: "as1", company_id: "a", person_key: "user:caller", user_id: "caller", days: allWeek("s1"), dates: { [addDays(today, 1)]: "off", [addDays(today, 2)]: "s2" } }];
    const { body } = await send({ action: "mine" });
    expect(body.days[0]).toMatchObject({ special: "", shift: { name: "Morning" } });
    expect(body.days[1]).toMatchObject({ special: "off", shift: null });
    expect(body.days[2]).toMatchObject({ special: "changed", shift: { name: "Overtime" } });
  });
});

describe("the driver tablet's runs today", () => {
  it("lists the bus's pickup and drop-off runs, and who is on each shift", async () => {
    const sdk = mock("admin");
    const today = scheduleToday();
    sdk.tables.StaffShift = [{ id: "s1", company_id: "a", ...morning, arrive_before_min: 10, leave_after_min: 10, runs: { to_work: { vehicle_id: "bus-a", adjust: {} }, to_home: { vehicle_id: "bus-a", adjust: {} } } }];
    sdk.tables.StaffShiftAssignment = [{ id: "as1", company_id: "a", person_key: "contact:rider", contact_id: "rider", days: { [weekdayOf(today)]: "s1" } }];
    const s = await busSchedule(sdk.asServiceRole.entities, sdk.tables.Vehicle[0]);
    expect(s.date).toBe(today);
    expect(s.runs.map((r) => [r.shift_name, r.direction])).toEqual([["Morning", "to_work"], ["Morning", "to_home"]]);
    expect(s.runs[0].arrive).toBe(410);
    expect(s.runs[1].depart).toBe(910);
  });
});

describe("telling staff about changes", () => {
  it("lists staff whose times changed, tells them once, and again after another change", async () => {
    const { sdk, send } = setup("admin");
    sdk.tables.User.push({ id: "worker", role: "staff", email: "worker@test.invalid", full_name: "Wendy Worker" });
    sdk.tables.CompanyMembership.push({ id: "m2", user_id: "worker", company_id: "a", scope: "passenger", active: true });
    await send({ action: "save_shift", company_id: "a", shift: morning });
    const shiftId = sdk.tables.StaffShift[0].id;
    await send({ action: "save_assignment", company_id: "a", person_key: "user:worker", days: allWeek(shiftId) });
    let loaded = await send({ action: "load", company_id: "a" });
    expect(loaded.body.notices).toEqual([expect.objectContaining({ key: "user:worker", first: true })]);
    const told = await send({ action: "notify_staff", company_id: "a" });
    expect(told.status).toBe(200);
    expect(told.body).toMatchObject({ sent: 0, no_phone: 1, notices: [] });
    const row = sdk.tables.StaffShiftAssignment[0];
    expect(Object.keys(row.notified_days)).toHaveLength(14);
    // An admin moves the shift: the change is listed with the new day.
    await send({ action: "save_shift", company_id: "a", shift: { ...sdk.tables.StaffShift[0], times: { weekday: { start: "08:00", end: "16:00" }, weekend: { start: "08:00", end: "16:00" }, holiday: { start: "08:00", end: "16:00" } } } });
    loaded = await send({ action: "load", company_id: "a" });
    expect(loaded.body.notices[0]).toMatchObject({ key: "user:worker", first: false, count: 14 });
    expect(loaded.body.notices[0].changes[0]).toMatch(/: Morning$/);
  });
  it("leaves out directory cards without an app account", async () => {
    const { sdk, send } = setup("admin");
    await send({ action: "save_shift", company_id: "a", shift: morning });
    await send({ action: "save_assignment", company_id: "a", person_key: "contact:rider", days: allWeek(sdk.tables.StaffShift[0].id) });
    expect((await send({ action: "load", company_id: "a" })).body.notices).toEqual([]);
  });
});

describe("a bus's week, to print", () => {
  it("lists 7 days of runs, and refuses another company's bus", async () => {
    const { sdk, send } = setup("admin");
    await send({ action: "save_shift", company_id: "a", shift: morning });
    const r = await send({ action: "bus_week", company_id: "a", bus_id: "bus-a", from: scheduleToday() });
    expect(r.status).toBe(200);
    expect(r.body.bus).toEqual({ id: "bus-a", name: "Bus A" });
    expect(r.body.days).toHaveLength(7);
    expect(r.body.days[0].runs.map((x) => x.direction)).toEqual(["to_work", "to_home"]);
    expect((await send({ action: "bus_week", company_id: "a", bus_id: "bus-b" })).status).toBe(404);
    expect(sdk.tables.StaffShift).toHaveLength(1);
  });
});

describe("stop times from real trips", () => {
  const road = { roadLength: 6000, speed: 10, stops: [
    { key: "fixed:Town", name: "Town", along: 0, riders: [] },
    { key: "pickup:user:ann", name: "Pickup 1", along: 3000, riders: [{ user_id: "ann", name: "Ann" }] },
  ] };
  const shift = { id: "s1", name: "Morning", times: { weekday: { start: "07:00", end: "15:00" }, weekend: null, holiday: null }, arrive_before_min: 10, leave_after_min: 10,
    runs: { to_work: { vehicle_id: "bus-a", adjust: {} }, to_home: { vehicle_id: "bus-a", adjust: {} } } };
  const assignments = [{ person_key: "user:ann", user_id: "ann", days: { 1: "s1", 2: "s1", 3: "s1", 4: "s1", 5: "s1" } }];
  // Mon 7 Dec 2026 to Fri 11 Dec, 6:38 AM in Grenada each day (10:38 UTC).
  const tap = (day, hhmm, extra = {}) => ({ person_key: "user:ann", vehicle_id: "bus-a", status: "boarded", boarded_at: `2026-12-${day}T${hhmm}:00Z`, ...extra });
  const now = Date.parse("2026-12-12T12:00:00Z");
  it("finds the usual time at a stop and the change that matches it", () => {
    const taps = [tap("07", "10:38"), tap("08", "10:40"), tap("09", "10:37"), tap("10", "10:38"),
      tap("10", "10:39"), // a second tap the same day counts once
      tap("11", "10:38", { status: "off_board" }), // an exit isn't a pickup
      tap("05", "10:38"), // Saturday: a weekend, not a weekday
      tap("11", "10:38", { vehicle_id: "bus-b" })]; // another bus
    const out = suggestStopTimes({ shift, direction: "to_work", dayType: "weekday", road, taps, assignments, changes: [], now });
    const pickup = out.find((s) => s.key === "pickup:user:ann");
    expect(pickup.trips).toBe(4);
    expect(pickup.usual).toBe(6 * 60 + 38);
    expect(pickup.adjust).toBe(pickup.usual - pickup.auto);
    expect(out.find((s) => s.key === "fixed:Town")).toMatchObject({ trips: 0, usual: null, adjust: null });
  });
  it("waits for 3 trips before suggesting anything", () => {
    const out = suggestStopTimes({ shift, direction: "to_work", dayType: "weekday", road, taps: [tap("07", "10:38"), tap("08", "10:40")], assignments, changes: [], now });
    expect(out.find((s) => s.key === "pickup:user:ann")).toMatchObject({ trips: 2, adjust: null });
  });
});
