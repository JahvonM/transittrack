import { describe, it, expect } from "vitest";
import { mock, load, request } from "../../../security-tests/helpers.js";
import { busLoads } from "../../../base44/shared/staffScheduleData.ts";
import { addDays, cleanWarnPct, loadLevel, scheduleToday, weekdayOf } from "../../../base44/shared/staffSchedule.ts";

const allWeek = (id) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, id]));
const times = { weekday: { pickup: "06:20", dropoff: "15:10" }, holiday: { pickup: "06:20", dropoff: "15:10" } };
const shift = (id, name = "Morning") => ({ id, company_id: "a", name, times, runs: { to_work: { vehicle_id: "bus-a", adjust: {} }, to_home: { vehicle_id: "bus-a", adjust: {} } } });

// Bus A on a drawn road with three staff whose pickups are along it.
function withRiders(sdk, seats = 3) {
  sdk.tables.Route = [{ id: "route-a", company_id: "a", name: "Coast", path: [{ lat: 12.05, lng: -61.75 }, { lat: 12.0, lng: -61.78 }], stops: [] }];
  Object.assign(sdk.tables.Vehicle[0], { route_id: "route-a", capacity: seats });
  sdk.tables.Contact = ["ann", "bob", "cat"].map((id, i) => ({ id, company_id: "a", type: "staff", name: id, vehicle_id: "bus-a", pickup_lat: 12.04 - i * 0.01, pickup_lng: -61.756 - i * 0.006 }));
  sdk.tables.StaffShift = [shift("s1"), shift("s2", "Late")];
  sdk.tables.StaffShiftAssignment = ["ann", "bob", "cat"].map((id) => ({ id: "as-" + id, company_id: "a", person_key: "contact:" + id, contact_id: id, days: allWeek("s1"), dates: {} }));
  return sdk;
}

describe("bus load levels", () => {
  it("says full, over, nearly full or fine against the seats", () => {
    expect(loadLevel(31, 30)).toBe("over");
    expect(loadLevel(30, 30)).toBe("full");
    expect(loadLevel(27, 30)).toBe("nearly");
    expect(loadLevel(26, 30)).toBe("ok");
    expect(loadLevel(8, 10, 80)).toBe("nearly");
    expect(loadLevel(5, null)).toBe("no_seats");
    expect(loadLevel(0, null)).toBe("ok");
    expect(cleanWarnPct("75")).toBe(75);
    expect(cleanWarnPct(30)).toBe(90);
    expect(cleanWarnPct("x")).toBe(90);
  });
});

describe("full runs over the next days", () => {
  it("counts who is booked on each run each day, including one-day changes", async () => {
    const sdk = withRiders(mock("admin"), 3);
    const today = scheduleToday();
    // Cat is off tomorrow, so tomorrow's runs are nearly full, not full.
    sdk.tables.StaffShiftAssignment[2].dates = { [addDays(today, 1)]: "off" };
    const loads = await busLoads(sdk.asServiceRole.entities, { id: "a", load_warn_pct: 60 }, { days: 2 });
    expect(loads.runs.map((r) => [r.date, r.direction, r.booked, r.seats, r.level])).toEqual([
      [today, "to_work", 3, 3, "full"], [today, "to_home", 3, 3, "full"],
      [addDays(today, 1), "to_work", 2, 3, "nearly"], [addDays(today, 1), "to_home", 2, 3, "nearly"],
    ]);
    expect(loads.runs[0]).toMatchObject({ bus_name: "Bus A", shift_ids: ["s1", "s2"], depart: 380 });
    expect(loads.warn_pct).toBe(60);
  });
  it("lists a bus with no seat count instead of guessing", async () => {
    const sdk = withRiders(mock("admin"), 0);
    const loads = await busLoads(sdk.asServiceRole.entities, { id: "a" }, { days: 1 });
    expect(loads.runs).toEqual([]);
    expect(loads.no_seats).toEqual([{ bus_id: "bus-a", bus_name: "Bus A" }]);
  });
  it("is quiet when there is room", async () => {
    const sdk = withRiders(mock("admin"), 30);
    expect((await busLoads(sdk.asServiceRole.entities, { id: "a" }, { days: 3 })).runs).toEqual([]);
  });
});

describe("staffSchedule loads", () => {
  const setup = (role, seats) => {
    const sdk = withRiders(mock(role), seats);
    const handler = load("staffSchedule", sdk).default;
    return { sdk, send: async (body) => { const r = await handler(request(body)); return { status: r.status, body: await r.json() }; } };
  };
  it("comes with the schedule and after each change, and its level can be changed", async () => {
    const { sdk, send } = setup("admin", 4);
    const loaded = await send({ action: "load", company_id: "a" });
    expect(loaded.body.loads.runs.length).toBe(0);
    expect(loaded.body.company.load_warn_pct).toBe(90);
    const set = await send({ action: "load_settings", company_id: "a", warn_pct: 75 });
    expect(set.body.warn_pct).toBe(75);
    expect(sdk.tables.Company.find((c) => c.id === "a").load_warn_pct).toBe(75);
    expect(set.body.loads.runs[0]).toMatchObject({ booked: 3, seats: 4, level: "nearly" });
    expect((await send({ action: "load_settings", company_id: "a", warn_pct: 20 })).status).toBe(400);
    // Moving Ann to the Late shift on today's weekday still counts her: both shifts share the run.
    const r = await send({ action: "save_assignment", company_id: "a", person_key: "contact:ann", days: { ...allWeek("s1"), [weekdayOf(scheduleToday())]: "s2" } });
    expect(r.body.loads.runs[0].booked).toBe(3);
  });
  it("lists full runs across a manager's companies for the dashboard", async () => {
    const { send } = setup("admin", 3);
    const r = await send({ action: "bus_loads", days: 1 });
    expect(r.body.companies).toEqual([expect.objectContaining({ company_id: "a", runs: [expect.objectContaining({ level: "full" }), expect.objectContaining({ level: "full" })] })]);
    expect((await setup("staff", 3).send({ action: "bus_loads" })).status).toBe(403);
  });
});
