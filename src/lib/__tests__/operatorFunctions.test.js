import { describe, it, expect } from "vitest";
import { load, mock, request } from "../../../security-tests/helpers.js";
import {
  clientForOperator, companyOperator, forOperator, inOperatorOffice, operatorAdmins, operatorOf, operatorsToRun,
} from "../../../base44/shared/operators.ts";

// Transport operators, step 3 (docs/operators.md): the server functions an
// admin or mechanic calls, the alerts and emails to the office, and the
// scheduled reports all stay inside one operator.

// Two operators, A and B, each with a company, a bus and an admin. The caller
// is an admin of A (or, with operator '', the scheduler: an admin of none).
function twoOperators(role = "admin", operator = "op-a") {
  const sdk = mock(role);
  Object.assign(sdk.tables.User[0], { operator_id: operator || undefined });
  if (!operator) delete sdk.tables.User[0].operator_id;
  sdk.tables.TransportOperator = [
    { id: "op-a", name: "A Transport", status: "active", is_default: true, created_date: "2026-01-01" },
    { id: "op-b", name: "B Transport", status: "active", created_date: "2026-01-02" },
  ];
  sdk.tables.Company[0].operator_id = "op-a";
  sdk.tables.Company[1].operator_id = "op-b";
  sdk.tables.Company.push({ id: "a2", name: "A2", operator_id: "op-a" });
  sdk.tables.Vehicle = [
    { id: "bus-a", company_id: "a", name: "Bus A", operator_id: "op-a", current_odometer: 50000 },
    { id: "bus-b", company_id: "b", name: "Bus B", operator_id: "op-b", current_odometer: 50000 },
  ];
  sdk.tables.User.push(
    { id: "admin-a", role: "admin", email: "a@test.invalid", full_name: "Ann A", operator_id: "op-a" },
    { id: "admin-b", role: "admin", email: "b@test.invalid", full_name: "Ben B", operator_id: "op-b" },
    { id: "mech-b", role: "mechanic", email: "mb@test.invalid", full_name: "Mo B", operator_id: "op-b" },
    { id: "gone-b", role: "admin", email: "gone@test.invalid", full_name: "Gone B", operator_id: "op-b", disabled: true },
  );
  sdk.tables.CompanyMembership = [];
  return sdk;
}
const run = async (name, sdk, body = {}) => {
  const r = await load(name, sdk).default(request(body));
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const emailsTo = (sdk, email) => sdk.emails.filter((e) => e.to === email);

describe("forOperator: the database as an admin or mechanic may use it", () => {
  it("is the database unchanged for anyone else, or before the migration", () => {
    const db = mock("admin").asServiceRole.entities;
    expect(forOperator(db, { role: "staff", operator_id: "op-a" })).toBe(db);
    expect(forOperator(db, { role: "company", operator_id: "op-a" })).toBe(db);
    expect(forOperator(db, { role: "admin" })).toBe(db);
    expect(operatorOf({ role: "mechanic", operator_id: "op-b" })).toBe("op-b");
    expect(operatorOf({ role: "driver", operator_id: "op-b" })).toBe("");
  });

  it("reads, opens, creates, changes and deletes only within the operator", async () => {
    const sdk = twoOperators();
    const db = forOperator(sdk.asServiceRole.entities, sdk.tables.User[0]);
    expect((await db.Vehicle.list()).map((v) => v.id)).toEqual(["bus-a"]);
    expect((await db.Vehicle.filter({ company_id: "b" }))).toEqual([]);
    // Naming the other operator in a search doesn't reach it.
    expect((await db.Vehicle.filter({ operator_id: "op-b" })).map((v) => v.id)).toEqual(["bus-a"]);
    expect((await db.Vehicle.get("bus-a")).id).toBe("bus-a");
    await expect(db.Vehicle.get("bus-b")).rejects.toMatchObject({ status: 404 });
    await expect(db.Vehicle.update("bus-b", { name: "Mine now" })).rejects.toMatchObject({ status: 404 });
    await expect(db.Vehicle.delete("bus-b")).rejects.toMatchObject({ status: 404 });
    expect(sdk.tables.Vehicle.find((v) => v.id === "bus-b").name).toBe("Bus B");
    // What they create is theirs, whatever it says.
    const made = await db.Part.create({ part_name: "Filter", operator_id: "op-b" });
    expect(made.operator_id).toBe("op-a");
    const many = await db.Part.bulkCreate([{ part_name: "One" }, { part_name: "Two", operator_id: "op-b" }]);
    expect(many.map((p) => p.operator_id)).toEqual(["op-a", "op-a"]);
    // A record can't be moved to another operator.
    await db.Vehicle.update("bus-a", { operator_id: "op-b", name: "Bus A1" });
    expect(sdk.tables.Vehicle.find((v) => v.id === "bus-a")).toMatchObject({ operator_id: "op-a", name: "Bus A1" });
    // Nor pointed at another operator's company, bus or model page.
    await expect(db.Trip.create({ company_id: "b" })).rejects.toMatchObject({ status: 403, message: "That belongs to another operator" });
    await expect(db.Vehicle.update("bus-a", { company_id: "b" })).rejects.toMatchObject({ status: 403 });
    await expect(db.Part.create({ part_name: "X", guide_ids: ["guide-b"] })).resolves.toBeTruthy(); // no such page: nothing to cross
    sdk.tables.VehicleGuide = [{ id: "guide-b", operator_id: "op-b" }];
    await expect(db.Part.create({ part_name: "Y", guide_ids: ["guide-b"] })).rejects.toMatchObject({ status: 403 });
  });

  it("leaves shared areas and the app's own logs whole", async () => {
    const sdk = twoOperators();
    sdk.tables.AuditLog = [{ id: "log-b", operator_id: "op-b" }];
    sdk.tables.ClientError = [{ id: "err-1" }];
    const db = forOperator(sdk.asServiceRole.entities, sdk.tables.User[0]);
    expect((await db.AuditLog.list()).map((r) => r.id)).toEqual(["log-b"]);
    expect((await db.ClientError.list()).map((r) => r.id)).toEqual(["err-1"]);
  });

  it("a whole client keeps the unsplit database for checks across operators", async () => {
    const sdk = twoOperators();
    const client = clientForOperator(sdk, sdk.tables.User[0]);
    expect((await client.asServiceRole.entities.Vehicle.list()).map((v) => v.id)).toEqual(["bus-a"]);
    expect((await client.asServiceRole.everyone.Vehicle.list()).map((v) => v.id).sort()).toEqual(["bus-a", "bus-b"]);
    expect(client.asServiceRole.operatorId).toBe("op-a");
    expect(clientForOperator(sdk, { role: "company", operator_id: "op-a" })).toBe(sdk);
  });
});

describe("who hears about an operator's business", () => {
  it("its own admins, never a switched-off one; everyone for a record from before operators", async () => {
    const db = twoOperators().asServiceRole.entities;
    expect((await operatorAdmins(db, "op-b")).map((u) => u.id)).toEqual(["admin-b"]);
    expect((await operatorAdmins(db, "")).map((u) => u.id).sort()).toEqual(["admin-a", "admin-b", "caller"]);
    expect(await companyOperator(db, "b")).toBe("op-b");
    expect(await companyOperator(db, "")).toBe("");
    expect(inOperatorOffice({ role: "admin", operator_id: "op-a" }, "op-b")).toBe(false);
    expect(inOperatorOffice({ role: "mechanic", operator_id: "op-b" }, "op-b")).toBe(true);
    expect(inOperatorOffice({ role: "company" }, "op-b")).toBe(true); // decided by their company
    expect(inOperatorOffice({ role: "admin", operator_id: "op-a" }, "")).toBe(true);
  });

  it("a scheduled job works through each active operator; an admin's run covers their own", async () => {
    const sdk = twoOperators("admin", "");
    const db = sdk.asServiceRole.entities;
    expect(await operatorsToRun(db, sdk.tables.User[0])).toEqual(["op-a", "op-b"]);
    expect(await operatorsToRun(db, { role: "admin", operator_id: "op-b" })).toEqual(["op-b"]);
    sdk.tables.TransportOperator = [];
    expect(await operatorsToRun(db, sdk.tables.User[0])).toEqual([""]);
  });
});

describe("scheduled emails: each operator's own, to its own people", () => {
  it("weekly report: one per operator, from its own records", async () => {
    const sdk = twoOperators("admin", "");
    const now = new Date().toISOString();
    sdk.tables.Trip = [
      { id: "t1", status: "completed", created_date: now, operator_id: "op-a" },
      { id: "t2", status: "completed", created_date: now, operator_id: "op-a" },
      { id: "t3", status: "cancelled", created_date: now, operator_id: "op-a" },
      { id: "t4", status: "completed", created_date: now, operator_id: "op-b" },
    ];
    const res = await run("weeklyReport", sdk);
    expect(res.status).toBe(200);
    const [a] = emailsTo(sdk, "a@test.invalid"), [b] = emailsTo(sdk, "b@test.invalid");
    expect(a.body).toContain("3 trips booked, 2 completed, 1 cancelled");
    expect(a.body).toContain("1 vehicle,");
    expect(b.body).toContain("1 trip booked, 1 completed, 0 cancelled");
    expect(emailsTo(sdk, "gone@test.invalid")).toEqual([]);
    expect(emailsTo(sdk, "caller@test.invalid")).toEqual([]); // an admin of no operator gets no operator's report
  });

  it("morning briefing: each operator's day, to its own admins", async () => {
    const sdk = twoOperators("admin", "");
    const soon = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
    const later = new Date().toISOString(); // today, whatever the time in Grenada
    sdk.tables.Trip = [
      { id: "t1", company_id: "a", status: "scheduled", scheduled_time: later, client_name: "Coyaba", vehicle_name: "Bus A", guests: 4, operator_id: "op-a" },
      { id: "t2", company_id: "a2", status: "scheduled", scheduled_time: later, client_name: "Calabash", guests: 2, operator_id: "op-a" },
      { id: "t3", company_id: "b", status: "scheduled", scheduled_time: later, client_name: "Sandals", operator_id: "op-b" },
      { id: "t4", company_id: "b", status: "scheduled", scheduled_time: soon(72), client_name: "Not today", operator_id: "op-b" },
    ];
    const res = await run("morningBriefing", sdk);
    expect(res.status).toBe(200);
    const [a] = emailsTo(sdk, "a@test.invalid"), [b] = emailsTo(sdk, "b@test.invalid");
    expect(a.subject).toMatch(/^Morning briefing · /);
    expect(a.body).toContain("Jobs today: 2 (6 guests)");
    expect(a.body).toContain("Coyaba");
    expect(a.body).not.toContain("Sandals");
    expect(b.body).toContain("Jobs today: 1");
    expect(b.body).not.toContain("Not today");
    expect(emailsTo(sdk, "gone@test.invalid")).toEqual([]);
    expect(emailsTo(sdk, "mb@test.invalid")).toEqual([]);
  });

  it("weekly report run by an admin by hand: their operator's only", async () => {
    const sdk = twoOperators("admin", "op-b");
    sdk.tables.Trip = [{ id: "t1", created_date: new Date().toISOString(), operator_id: "op-a" }];
    await run("weeklyReport", sdk);
    expect(emailsTo(sdk, "a@test.invalid")).toEqual([]);
    expect(emailsTo(sdk, "b@test.invalid")[0].body).toContain("0 trips booked");
  });

  it("inspection reminders: each operator's buses, to its own admins and mechanics", async () => {
    const sdk = twoOperators("admin", "");
    sdk.tables.MaintenanceSettings = [];
    sdk.tables.InspectionResult = [];
    sdk.tables.InspectionTemplate = [
      { id: "tpl-a", name: "Weekly check A", frequency_days: 7, operator_id: "op-a" },
      { id: "tpl-b", name: "Weekly check B", frequency_days: 7, operator_id: "op-b" },
    ];
    const res = await run("inspectionAlerts", sdk);
    expect(res.body).toMatchObject({ alerted: true, dueCount: 2 });
    const [a] = emailsTo(sdk, "a@test.invalid"), [b] = emailsTo(sdk, "b@test.invalid"), [mech] = emailsTo(sdk, "mb@test.invalid");
    expect(a.body).toContain("Bus A — Weekly check A");
    expect(a.body).not.toContain("Bus B");
    expect(b.body).toContain("Bus B — Weekly check B");
    expect(b.body).not.toContain("Bus A");
    expect(mech.body).toContain("Bus B");
  });

  it("maintenance reminders: a company's services go to its operator's admins only", async () => {
    const sdk = twoOperators("admin", "");
    sdk.tables.MaintenanceSettings = [];
    sdk.tables.MaintenanceSchedule = [
      { id: "ms-a", vehicle_id: "bus-a", vehicle_name: "Bus A", company_id: "a", service_type: "Oil A", interval_days: 30, last_service_date: "2026-01-01", status: "upcoming", operator_id: "op-a" },
      { id: "ms-b", vehicle_id: "bus-b", vehicle_name: "Bus B", company_id: "b", service_type: "Oil B", interval_days: 30, last_service_date: "2026-01-01", status: "upcoming", operator_id: "op-b" },
    ];
    const res = await run("maintenanceAlerts", sdk);
    expect(res.body.alerted).toBe(true);
    const toA = emailsTo(sdk, "a@test.invalid").map((e) => e.body).join("\n");
    const toB = emailsTo(sdk, "b@test.invalid").map((e) => e.body).join("\n");
    expect(toA).toContain("Oil A");
    expect(toA).not.toContain("Oil B");
    expect(toB).toContain("Oil B");
    expect(toB).not.toContain("Oil A");
  });
});

describe("admin functions stay inside the admin's operator", () => {
  it("billing: another operator's client is not found", async () => {
    const sdk = twoOperators();
    sdk.tables.Client = [
      { id: "client-a", name: "Client A", operator_id: "op-a" },
      { id: "client-b", name: "Client B", operator_id: "op-b" },
    ];
    sdk.tables.Trip = [];
    sdk.tables.Invoice = [];
    const body = { action: "preview_invoice", from: "2026-01-01", to: "2026-12-31", time_zone: "America/Grenada" };
    expect((await run("jobBilling", sdk, { ...body, client_id: "client-b" })).status).toBe(404);
    expect((await run("jobBilling", sdk, { ...body, client_id: "client-a" })).status).toBe(200);
  });

  it("cards: a card held in another operator is in use, but its holder is never named", async () => {
    const sdk = twoOperators();
    sdk.tables.NfcCard = [{ id: "card-b", card_uid: "04AABBCCDD", is_active: true, holder_source: "contact", holder_id: "c-b", holder_name: "Secret Person", company_id: "b", operator_id: "op-b" }];
    sdk.tables.Contact = [];
    sdk.tables.Driver = [];
    const res = await run("nfcCards", sdk, { action: "verify", uid: "04AABBCCDD" });
    expect(res.status).toBe(200);
    expect(res.body.owner).toMatchObject({ key: "elsewhere", name: "another operator", card: null });
    expect(JSON.stringify(res.body)).not.toContain("Secret Person");
    expect(JSON.stringify(sdk.tables.AuditLog || [])).not.toContain("Secret Person");
  });

  it("office displays: an admin lists their operator's displays only", async () => {
    const sdk = twoOperators("main-admin");
    sdk.tables.User[0].operator_id = "op-a";
    sdk.tables.OfficeDisplay = [
      { id: "disp-a", name: "Office A", status: "active", operator_id: "op-a", company_ids: ["a"] },
      { id: "disp-b", name: "Office B", status: "active", operator_id: "op-b", company_ids: ["b"] },
    ];
    sdk.tables.KioskDevice = [];
    const res = await run("officeDisplay", sdk, { action: "list" });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).toContain("Office A");
    expect(JSON.stringify(res.body)).not.toContain("Office B");
    expect(JSON.stringify(res.body)).not.toContain("Bus B");
  });

  it("company delete: another operator's company, or what its removed one left, is not found", async () => {
    const sdk = twoOperators();
    const calls = [];
    sdk.asServiceRole.companyLifecycle = async (actor, company, action) => { calls.push([company, action]); return { ok: true }; };
    expect((await run("deleteCompanySafely", sdk, { company_id: "b" })).status).toBe(404);
    sdk.tables.Vehicle.push({ id: "bus-gone", company_id: "gone-b", operator_id: "op-b" });
    expect((await run("deleteCompanySafely", sdk, { company_id: "gone-b", action: "recover" })).status).toBe(404);
    expect(calls).toEqual([]);
    expect((await run("deleteCompanySafely", sdk, { company_id: "a2" })).status).toBe(200);
    expect(calls).toEqual([["a2", "delete"]]);
  });

  it("custom roles: an admin lists and assigns their operator's only", async () => {
    const sdk = twoOperators();
    sdk.tables.AccessRole = [
      { id: "role-a", name: "Dispatch A", sections: [], active: true, operator_id: "op-a" },
      { id: "role-b", name: "Dispatch B", sections: [], active: true, operator_id: "op-b" },
    ];
    sdk.tables.RoleAssignment = [];
    const list = await run("accessRoles", sdk, { action: "list" });
    expect(list.body.roles.map((r) => r.id)).toEqual(["role-a"]);
    sdk.tables.User.push({ id: "staff-a", role: "staff", email: "sa@test.invalid", operator_id: "op-a" });
    expect((await run("accessRoles", sdk, { action: "assign", user_id: "staff-a", role_id: "role-b" })).status).toBe(404);
    expect(sdk.tables.RoleAssignment).toEqual([]);
    expect((await run("accessRoles", sdk, { action: "assign", user_id: "admin-b", role_id: "role-a" })).status).toBe(404);
    expect((await run("accessRoles", sdk, { action: "set_user_role", user_id: "admin-b", role: "staff" })).status).toBe(404);
    expect(sdk.tables.User.find((u) => u.id === "admin-b").role).toBe("admin");
  });

  it("tablets: a main admin can't reach another operator's tablet", async () => {
    const sdk = twoOperators("main-admin");
    sdk.tables.User[0].operator_id = "op-a";
    sdk.tables.KioskDevice = [{ id: "tablet-b1", status: "active", paired: true, company_id: "b", operator_id: "op-b" }];
    const res = await run("tabletControl", sdk, { operation: "request", device_id: "tablet-b1", action: "reboot" });
    expect(res.status).toBe(404);
  });

  it("day-off requests: an admin answers their own operator's drivers only", async () => {
    const sdk = twoOperators();
    sdk.tables.DriverRequest = [
      { id: "req-a", driver_id: "d-a", company_id: "a", status: "pending", kind: "day_off", start_date: "2026-12-20", operator_id: "op-a" },
      { id: "req-b", driver_id: "d-b", company_id: "b", status: "pending", kind: "day_off", start_date: "2026-12-20", operator_id: "op-b" },
    ];
    const list = await run("driverRequests", sdk, { action: "list" });
    expect(list.body.requests.map((r) => r.id)).toEqual(["req-a"]);
    expect((await run("driverRequests", sdk, { action: "decide", request_id: "req-b", decision: "approved" })).status).toBe(404);
    expect(sdk.tables.DriverRequest.find((r) => r.id === "req-b").status).toBe("pending");
  });
  it("staff schedule: an admin sees and changes their own operator's companies only", async () => {
    const sdk = twoOperators();
    sdk.tables.StaffShift = [{ id: "shift-b", company_id: "b", name: "Night", operator_id: "op-b", runs: {} }];
    sdk.tables.ScheduleHoliday = [{ id: "hol-b", company_id: "b", date: "2026-12-31", kind: "extra", name: "Party", operator_id: "op-b" }];
    sdk.tables.StaffShiftAssignment = [];
    const loaded = await run("staffSchedule", sdk, { action: "load" });
    expect(loaded.status).toBe(200);
    expect(loaded.body.companies.map((c) => c.id).sort()).toEqual(["a", "a2"]);
    expect((await run("staffSchedule", sdk, { action: "load", company_id: "b" })).status).toBe(404);
    const shift = { name: "Morning", times: { weekday: { pickup: "06:20", dropoff: "15:10" } }, runs: { to_work: { vehicle_id: "bus-a" } } };
    expect((await run("staffSchedule", sdk, { action: "save_shift", company_id: "a", shift })).status).toBe(200);
    expect(sdk.tables.StaffShift.find((r) => r.company_id === "a")).toMatchObject({ name: "Morning", operator_id: "op-a" });
    // Another operator's shift or holiday: not found, and left alone.
    expect((await run("staffSchedule", sdk, { action: "save_shift", company_id: "b", shift: { ...shift, id: "shift-b" } })).status).toBe(404);
    expect((await run("staffSchedule", sdk, { action: "delete_shift", company_id: "a", id: "shift-b" })).status).toBe(404);
    expect((await run("staffSchedule", sdk, { action: "delete_holiday", company_id: "b", id: "hol-b" })).status).toBe(404);
    expect((await run("staffSchedule", sdk, { action: "save_date", company_id: "b", person_key: "user:caller", dates: {} })).status).toBe(404);
    expect(sdk.tables.StaffShift.find((r) => r.id === "shift-b")).toMatchObject({ name: "Night", operator_id: "op-b" });
    expect(sdk.tables.ScheduleHoliday.map((r) => r.id)).toContain("hol-b");
  });
});
