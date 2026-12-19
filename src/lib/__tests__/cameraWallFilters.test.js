import { describe, it, expect } from "vitest";
import { refineBuses, companyChoices, routeChoices, cameraOrder } from "../cameraWallFilters";
const row = (id, o = {}) => ({ vehicle: { id, company_id: o.c, company_name: o.cn, route_id: o.r }, shift: o.shift ? { id: "s" } : null, location: { state: o.state || "live" } });
const rows = [row("a", { c: "c1", cn: "Alpha", r: "r1", shift: true }), row("b", { c: "c2", cn: "Beta", r: "r2", state: "last_known" }), row("c", { c: "c1", cn: "Alpha", state: "unavailable" })];
describe("camera wall filters", () => {
  it("filters by company, route, shift and online state", () => {
    const ids = (f) => refineBuses(rows, f).map((r) => r.vehicle.id);
    expect(ids({})).toEqual(["a", "b", "c"]);
    expect(ids({ companyId: "c1" })).toEqual(["a", "c"]);
    expect(ids({ routeId: "r2" })).toEqual(["b"]);
    expect(ids({ shift: "active" })).toEqual(["a"]);
    expect(ids({ presence: "online" })).toEqual(["a"]);
    expect(ids({ presence: "offline" })).toEqual(["b", "c"]);
    expect(ids({ companyId: "c1", presence: "offline" })).toEqual(["c"]);
  });
  it("offers a company choice only when there is more than one", () => {
    expect(companyChoices(rows).map((c) => c.label)).toEqual(["Alpha", "Beta"]);
    expect(companyChoices([rows[0], rows[2]])).toEqual([]);
  });
  it("offers only routes that buses here are on", () => {
    expect(routeChoices(rows, [{ id: "r1", name: "North" }, { id: "r9", name: "Unused" }, { id: "r2", name: "East" }]).map((r) => r.label)).toEqual(["East", "North"]);
  });
  it("orders cameras by the chosen side", () => {
    expect(cameraOrder("camera_front")).toEqual(["camera_front", "camera_back"]);
    expect(cameraOrder("anything")).toEqual(["camera_back", "camera_front"]);
  });
});
