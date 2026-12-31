import { describe, it, expect } from "vitest";
import { load, mock, request } from "../../../security-tests/helpers.js";

// Step 3: day-off and swap requests from the phone, answered by admin.
const day = (offset) => { const d = new Date(Date.now() + offset * 86400000); return d.toLocaleDateString("en-CA", { timeZone: "America/Grenada" }); };
function setup(role = "staff") {
  const sdk = mock(role);
  sdk.tables.Driver = [
    { id: "drv", full_name: "Dana Driver", email: "caller@test.invalid", auth_user_id: "mock-auth-caller", company_id: "a", phone_app_access: true },
    { id: "drv2", full_name: "Sam Other", email: "sam@test.invalid", company_id: "a" },
    { id: "drvb", full_name: "Bea Elsewhere", email: "bea@test.invalid", company_id: "b" },
  ];
  sdk.tables.DriverRequest = [];
  const phone = load("driverPhone", sdk);
  const send = async (body) => { const r = await phone.default(request(body)); return { status: r.status, body: await r.json() }; };
  return { sdk, send };
}
const asAdmin = async (sdk, body, role = "admin") => {
  sdk.tables.User[0].role = role;
  const r = await load("driverRequests", sdk).default(request(body));
  return { status: r.status, body: await r.json() };
};

describe("driver requests from the phone", () => {
  it("asks for days off and swaps with a colleague from the same company only", async () => {
    const { sdk, send } = setup();
    const list = await send({ action: "requests" });
    expect(list.body.colleagues).toEqual([{ id: "drv2", name: "Sam Other" }]);
    expect((await send({ action: "request", kind: "day_off", start_date: day(3), end_date: day(4), note: "Family" })).status).toBe(200);
    expect((await send({ action: "request", kind: "swap", start_date: day(5), swap_with_driver_id: "drv2" })).status).toBe(200);
    expect((await send({ action: "request", kind: "swap", start_date: day(5), swap_with_driver_id: "drvb" })).status).toBe(400);
    expect(sdk.tables.DriverRequest.map((r) => [r.kind, r.status, r.driver_id, r.swap_with_name || ""])).toEqual([
      ["day_off", "pending", "drv", ""], ["swap", "pending", "drv", "Sam Other"],
    ]);
  });

  it("refuses past dates, reversed ranges and long ranges", async () => {
    const { send } = setup();
    expect((await send({ action: "request", kind: "day_off", start_date: day(-1) })).status).toBe(400);
    expect((await send({ action: "request", kind: "day_off", start_date: day(4), end_date: day(3) })).status).toBe(400);
    expect((await send({ action: "request", kind: "day_off", start_date: day(1), end_date: day(40) })).status).toBe(400);
    expect((await send({ action: "request", kind: "day_off", start_date: "2026-02-30" })).status).toBe(400);
  });

  it("lets drivers cancel only their own waiting requests", async () => {
    const { sdk, send } = setup();
    const made = await send({ action: "request", kind: "day_off", start_date: day(2) });
    sdk.tables.DriverRequest.push({ id: "other", driver_id: "drv2", company_id: "a", status: "pending", kind: "day_off", start_date: day(2) });
    expect((await send({ action: "cancel_request", request_id: "other" })).status).toBe(404);
    expect((await send({ action: "cancel_request", request_id: made.body.request.id })).body.request.status).toBe("cancelled");
    expect((await send({ action: "cancel_request", request_id: made.body.request.id })).status).toBe(409);
  });
});

describe("answering requests", () => {
  it("admins approve once; passengers and drivers cannot answer", async () => {
    const { sdk, send } = setup();
    const made = await send({ action: "request", kind: "day_off", start_date: day(2) });
    const id = made.body.request.id;
    expect((await asAdmin(sdk, { action: "list" }, "staff")).status).toBe(403);
    expect((await asAdmin(sdk, { action: "decide", request_id: id, decision: "approved" }, "driver")).status).toBe(403);
    const ok = await asAdmin(sdk, { action: "decide", request_id: id, decision: "approved", note: "Enjoy" });
    expect(ok.body.request).toMatchObject({ status: "approved", decision_note: "Enjoy", decided_by_name: "Caller" });
    expect((await asAdmin(sdk, { action: "decide", request_id: id, decision: "declined" })).status).toBe(409);
    expect((await send({ action: "requests" })).body.requests[0]).toMatchObject({ status: "approved", decision_note: "Enjoy" });
  });

  it("a company manager sees and answers only their own company's requests", async () => {
    const { sdk } = setup();
    sdk.tables.DriverRequest = [
      { id: "ra", company_id: "a", driver_id: "drv", status: "pending", kind: "day_off", start_date: day(2) },
      { id: "rb", company_id: "b", driver_id: "drvb", status: "pending", kind: "day_off", start_date: day(2) },
    ];
    sdk.tables.CompanyMembership[0].scope = "manager"; // an approved manager of company A
    const list = await asAdmin(sdk, { action: "list" }, "company");
    expect(list.body.requests.map((r) => r.id)).toEqual(["ra"]);
    expect((await asAdmin(sdk, { action: "decide", request_id: "rb", decision: "approved" }, "company")).status).toBe(404);
  });

  it("is not readable through the app's general data access", async () => {
    const { sdk } = setup("admin");
    const r = await load("entityAccess", sdk).default(request({ entity: "DriverRequest", operation: "list" }));
    expect(r.status).toBe(403);
  });
});

describe("cover for a day off", () => {
  const times = { weekday: { pickup: "06:00", dropoff: "15:00" }, holiday: { pickup: "06:00", dropoff: "15:00" } };
  const coverSetup = () => {
    const { sdk } = setup();
    sdk.tables.Driver.push({ id: "drv3", full_name: "Ola Off", email: "ola@test.invalid", company_id: "a", phone: "+1 473 555 0100" });
    sdk.tables.Vehicle = [
      { id: "bus-a", company_id: "a", name: "Bus A", driver_id: "drv" },
      { id: "bus-c", company_id: "a", name: "Bus C", driver_email: "SAM@test.invalid" },
    ];
    sdk.tables.StaffShift = [
      { id: "s1", company_id: "a", name: "Morning", times, runs: { to_work: { vehicle_id: "bus-a" }, to_home: { vehicle_id: "bus-a" } } },
      { id: "s2", company_id: "a", name: "Sam's", times, runs: { to_work: { vehicle_id: "bus-c" } } },
    ];
    sdk.tables.StaffShiftAssignment = []; sdk.tables.ScheduleHoliday = [];
    sdk.tables.Trip = [{ id: "t1", company_id: "a", vehicle_id: "bus-a", scheduled_time: `${day(3)}T15:00:00Z`, status: "scheduled", job_type: "airport_pickup", client_name: "Grand Hotel" }];
    sdk.tables.DriverRequest = [
      { id: "req", company_id: "a", driver_id: "drv", driver_name: "Dana Driver", kind: "day_off", start_date: day(3), end_date: day(3), status: "pending" },
      { id: "ola-off", company_id: "a", driver_id: "drv3", kind: "day_off", start_date: day(3), end_date: day(3), status: "approved" },
    ];
    return sdk;
  };
  it("lists the bus's runs and jobs, and who is free, busy or off", async () => {
    const sdk = coverSetup();
    const r = await asAdmin(sdk, { action: "cover", request_id: "req" });
    expect(r.status).toBe(200);
    expect(r.body.buses).toEqual(["Bus A"]);
    const d = r.body.days[0];
    expect(d.date).toBe(day(3));
    expect(d.work.map((w) => w.label)).toEqual(["Bus A pickup run 6:00 AM", "Bus A job 11:00 AM (Grand Hotel)", "Bus A drop-off run 3:00 PM"]);
    // Sam's own bus leaves at 6:00 too, Ola is off.
    expect(d.free).toEqual([]);
    expect(d.busy.map((b) => [b.name, b.reason])).toEqual([["Ola Off", "Off that day"], ["Sam Other", "Busy: Bus C pickup run 6:00 AM"]]);
    // Ola's day off cancelled and Sam's run moved: both free.
    sdk.tables.DriverRequest[1].status = "cancelled";
    sdk.tables.StaffShift[1].times = { weekday: { pickup: "18:00", dropoff: "" }, holiday: { pickup: "18:00", dropoff: "" } };
    const again = await asAdmin(sdk, { action: "cover", request_id: "req" });
    expect(again.body.days[0].free.map((f) => [f.name, f.own_work, f.phone])).toEqual([["Ola Off", 0, "+1 473 555 0100"], ["Sam Other", 1, ""]]);
  });
  it("is for day-off requests the person may answer", async () => {
    const sdk = coverSetup();
    sdk.tables.DriverRequest.push({ id: "swap", company_id: "a", driver_id: "drv", kind: "swap", start_date: day(3), status: "pending" });
    expect((await asAdmin(sdk, { action: "cover", request_id: "swap" })).status).toBe(400);
    expect((await asAdmin(sdk, { action: "cover", request_id: "nope" })).status).toBe(404);
    expect((await asAdmin(sdk, { action: "cover", request_id: "req" }, "staff")).status).toBe(403);
  });
});
