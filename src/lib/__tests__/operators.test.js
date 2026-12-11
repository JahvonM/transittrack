import { describe, it, expect } from "vitest";
import { load, mock, request } from "../../../security-tests/helpers.js";

// Transport operators (docs/operators.md): an admin or mechanic sees and
// changes only their own operator's records; what they create is their
// operator's; and nothing of theirs can point at another operator's records.
// Company managers and passengers are limited to their companies as before.

const call = async (sdk, body) => {
  const r = await load("entityAccess", sdk).default(request(body));
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

function twoOperators(role = "admin", operator = "op-a") {
  const sdk = mock(role);
  Object.assign(sdk.tables.User[0], { operator_id: operator });
  sdk.tables.Company[0].operator_id = "op-a"; // "a"
  sdk.tables.Company[1].operator_id = "op-b"; // "b"
  sdk.tables.Company.push({ id: "a2", name: "A2", operator_id: "op-a" });
  sdk.tables.Vehicle = [
    { id: "bus-a", company_id: "a", name: "Bus A", operator_id: "op-a" },
    { id: "bus-b", company_id: "b", name: "Bus B", operator_id: "op-b" },
  ];
  sdk.tables.Route = [{ id: "route-b", company_id: "b", name: "Route B", operator_id: "op-b" }];
  sdk.tables.Part = [
    { id: "part-a", part_name: "Filter A", operator_id: "op-a" },
    { id: "part-b", part_name: "Filter B", operator_id: "op-b" },
  ];
  sdk.tables.VehicleGuide = [
    { id: "guide-a", make: "Toyota", model: "Hiace", operator_id: "op-a" },
    { id: "guide-b", make: "Nissan", model: "NV350", operator_id: "op-b" },
  ];
  sdk.tables.User.push(
    { id: "admin-b", role: "admin", email: "b@test.invalid", full_name: "B Admin", operator_id: "op-b" },
    { id: "rider-a", role: "staff", email: "ra@test.invalid", full_name: "Rider A", operator_id: "op-a" },
  );
  sdk.tables.CompanyMembership = [];
  return sdk;
}
const ids = (res) => (res.body.result || []).map((r) => r.id).sort();

describe("an admin sees only their operator's records", () => {
  it("lists, filters and opens only their own", async () => {
    const sdk = twoOperators();
    expect(ids(await call(sdk, { entity: "Vehicle", operation: "list" }))).toEqual(["bus-a"]);
    expect(ids(await call(sdk, { entity: "Company", operation: "list" }))).toEqual(["a", "a2"]);
    expect(ids(await call(sdk, { entity: "VehicleGuide", operation: "list" }))).toEqual(["guide-a"]);
    expect(ids(await call(sdk, { entity: "User", operation: "list" }))).toEqual(["caller", "rider-a"]);
    expect(ids(await call(sdk, { entity: "Vehicle", operation: "filter", query: { company_id: "b" } }))).toEqual([]);
    expect((await call(sdk, { entity: "Vehicle", operation: "get", id: "bus-b" })).status).toBe(404);
    // Asking for another operator by name is refused, not obeyed.
    expect((await call(sdk, { entity: "Vehicle", operation: "filter", query: { operator_id: "op-b" } })).status).toBe(400);
  });
  it("the admin console's first load and live refresh are scoped too", async () => {
    const sdk = twoOperators();
    const boot = await call(sdk, { entity: "AdminBootstrap", operation: "list", datasets: ["vehicles", "companies", "users"] });
    expect(boot.body.result.datasets.vehicles.map((v) => v.id)).toEqual(["bus-a"]);
    expect(boot.body.result.datasets.companies.map((c) => c.id).sort()).toEqual(["a", "a2"]);
    expect(boot.body.result.datasets.users.map((u) => u.id).sort()).toEqual(["caller", "rider-a"]);
    const live = await call(sdk, { entity: "LiveLists", operation: "list", entities: ["Vehicle", "Part"] });
    expect(live.body.result.lists.Vehicle.map((v) => v.id)).toEqual(["bus-a"]);
    expect(live.body.result.lists.Part.map((p) => p.id)).toEqual(["part-a"]);
  });
  it("can't change or delete another operator's records", async () => {
    const sdk = twoOperators();
    expect((await call(sdk, { entity: "Vehicle", operation: "update", id: "bus-b", data: { name: "Mine now" } })).status).toBe(404);
    expect((await call(sdk, { entity: "Vehicle", operation: "delete", id: "bus-b" })).status).toBe(404);
    expect((await call(sdk, { entity: "User", operation: "update", id: "admin-b", data: { phone: "1" } })).status).toBe(404);
    expect(sdk.tables.Vehicle.find((v) => v.id === "bus-b")).toMatchObject({ name: "Bus B", operator_id: "op-b" });
  });
});

describe("what an admin creates is their operator's, and stays within it", () => {
  it("stamps their operator on new records; the app can't name one", async () => {
    const sdk = twoOperators();
    const made = await call(sdk, { entity: "Part", operation: "create", data: { part_name: "Belt" } });
    expect(made.status).toBe(200);
    expect(sdk.tables.Part.find((p) => p.part_name === "Belt").operator_id).toBe("op-a");
    expect(made.body.result.operator_id).toBeUndefined();
    expect((await call(sdk, { entity: "Part", operation: "create", data: { part_name: "Sneaky", operator_id: "op-b" } })).status).toBe(400);
    expect((await call(sdk, { entity: "Vehicle", operation: "update", id: "bus-a", data: { operator_id: "op-b" } })).status).toBe(400);
  });
  it("refuses links to another operator's company, bus, route or library page", async () => {
    const sdk = twoOperators();
    for (const body of [
      { entity: "Vehicle", operation: "create", data: { name: "New", type: "bus", company_id: "b" } },
      { entity: "Vehicle", operation: "update", id: "bus-a", data: { route_id: "route-b" } },
      { entity: "Part", operation: "update", id: "part-a", data: { guide_ids: ["guide-a", "guide-b"] } },
      { entity: "WorkshopJob", operation: "create", data: { vehicle_kind: "bus", vehicle_id: "bus-b", title: "Brakes" } },
    ]) {
      const res = await call(sdk, body);
      expect(res.status, JSON.stringify(body)).toBe(403);
      expect(res.body.error).toBe("That belongs to another operator");
    }
    expect(sdk.tables.Part.find((p) => p.id === "part-a").guide_ids).toBeUndefined();
    expect(sdk.tables.Vehicle.map((v) => v.id).sort()).toEqual(["bus-a", "bus-b"]);
    expect(sdk.tables.WorkshopJob || []).toEqual([]);
  });
});

describe("other people", () => {
  it("a mechanic sees only their operator's workshop", async () => {
    const sdk = twoOperators("mechanic");
    expect(ids(await call(sdk, { entity: "Part", operation: "list" }))).toEqual(["part-a"]);
    expect(ids(await call(sdk, { entity: "VehicleGuide", operation: "list" }))).toEqual(["guide-a"]);
    expect((await call(sdk, { entity: "Part", operation: "update", id: "part-b", data: { quantity_in_stock: 0 } })).status).toBe(404);
  });
  it("the other operator's admin sees only theirs", async () => {
    const sdk = twoOperators("admin", "op-b");
    expect(ids(await call(sdk, { entity: "Vehicle", operation: "list" }))).toEqual(["bus-b"]);
    expect(ids(await call(sdk, { entity: "Part", operation: "list" }))).toEqual(["part-b"]);
  });
  it("a main admin works in their own operator's records too (another operator is opened deliberately, later)", async () => {
    const sdk = twoOperators("main-admin");
    expect(ids(await call(sdk, { entity: "Vehicle", operation: "list" }))).toEqual(["bus-a"]);
  });
  it("a company manager still sees their company's buses, whatever operator they're tagged with", async () => {
    const sdk = twoOperators("company", "op-a");
    sdk.tables.CompanyMembership = [{ id: "m", user_id: "caller", company_id: "a", scope: "manager", active: true }];
    expect(ids(await call(sdk, { entity: "Vehicle", operation: "list" }))).toEqual(["bus-a"]);
  });
  it("before the operators migration has run (no operator on the account), nothing changes", async () => {
    const sdk = twoOperators();
    delete sdk.tables.User[0].operator_id;
    expect(ids(await call(sdk, { entity: "Vehicle", operation: "list" }))).toEqual(["bus-a", "bus-b"]);
  });
  it("platform areas aren't split by operator: a main admin's app errors and change history, and ads", async () => {
    const sdk = twoOperators("main-admin");
    sdk.tables.AuditLog = [{ id: "log-b", action: "update", operator_id: "op-b" }];
    sdk.tables.Advertisement = [{ id: "ad-b", title: "B ad", active: true, operator_id: "op-b" }];
    expect(ids(await call(sdk, { entity: "AuditLog", operation: "list" }))).toEqual(["log-b"]);
    expect(ids(await call(sdk, { entity: "Advertisement", operation: "list" }))).toEqual(["ad-b"]);
  });
});
