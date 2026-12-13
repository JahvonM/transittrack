import { describe, it, expect } from "vitest";
import { mock, load, request } from "../../../security-tests/helpers.js";
import { busSchedule } from "../../../base44/shared/staffScheduleData.ts";
import { scheduleToday, weekdayOf } from "../../../base44/shared/staffSchedule.ts";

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
