import { describe, it, expect } from "vitest";
import { load, mock, request } from "../../../security-tests/helpers.js";
import { isMainAdmin as serverIsMainAdmin } from "../../../base44/shared/mainAdmin.ts";
import { supportRequest } from "../../../base44/shared/tabletSupportPolicy.ts";
import { isMainAdmin, canOpenSection, MAIN_ADMIN_SECTIONS } from "@/lib/mainAdmin";
import { ADMIN_MENU, adminMenuFor } from "@/lib/adminMenu";

// Main admins: the owner, and anyone the owner adds. Only they set up kiosk
// tablets, see app errors, the change history and the data manager, change
// email and notification settings, manage ads and download the desktop app.
// Other admins keep everyday work and see the tablets' status.

const call = async (sdk, name, body) => {
  const r = await load(name, sdk).default(request(body));
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const entity = (sdk, body) => call(sdk, "entityAccess", body);
const roles = (sdk, body) => call(sdk, "accessRoles", body);

// The caller plus two more admins: "owner" (a main admin) and "helper" (not).
function office(caller = "admin") {
  const sdk = mock(caller);
  sdk.tables.User.push(
    { id: "owner", role: "admin", platform_owner: true, email: "owner@test.invalid", full_name: "Owner" },
    { id: "helper", role: "admin", email: "helper@test.invalid", full_name: "Helper" },
    { id: "rider", role: "staff", email: "rider@test.invalid", full_name: "Rider", company_id: "a" },
  );
  sdk.tables.AuditLog = [{ id: "log1", action: "update", entity: "Vehicle", summary: "Changed a bus" }];
  sdk.tables.RoleAssignment = [];
  return sdk;
}
const user = (sdk, id) => sdk.tables.User.find((u) => u.id === id);

describe("who is a main admin", () => {
  it("is an admin with the switch on who can still sign in, on the server and in the app", () => {
    for (const check of [serverIsMainAdmin, isMainAdmin]) {
      expect(check({ role: "admin", platform_owner: true })).toBe(true);
      expect(check({ role: "admin" })).toBe(false);
      expect(check({ role: "admin", platform_owner: "true" })).toBe(false);
      expect(check({ role: "company", platform_owner: true })).toBe(false);
      expect(check({ role: "admin", platform_owner: true, disabled: true })).toBe(false);
      expect(check(null)).toBe(false);
    }
  });
});

describe("the main admin switch (accessRoles set_main_admin)", () => {
  it("lets a main admin make another admin a main admin, and records it", async () => {
    const sdk = office("main-admin");
    const res = await roles(sdk, { action: "set_main_admin", user_id: "helper", on: true });
    expect(res.status).toBe(200);
    expect(user(sdk, "helper").platform_owner).toBe(true);
    expect(sdk.tables.AuditLog.at(-1)).toMatchObject({ entity: "User", record_id: "helper", summary: "Made main admin: Helper" });
  });
  it("refuses other admins and everyone else, changing nothing", async () => {
    for (const role of ["admin", "company", "mechanic", "driver", "staff"]) {
      const sdk = office(role);
      const res = await roles(sdk, { action: "set_main_admin", user_id: role === "admin" ? "caller" : "helper", on: true });
      expect(res.status, role).toBe(403);
      expect(user(sdk, "caller").platform_owner).toBeUndefined();
      expect(user(sdk, "helper").platform_owner).toBeUndefined();
    }
  });
  it("only gives it to an admin", async () => {
    const sdk = office("main-admin");
    const res = await roles(sdk, { action: "set_main_admin", user_id: "rider", on: true });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("Make them an admin first");
    expect(user(sdk, "rider").platform_owner).toBeUndefined();
  });
  it("never switches off the last main admin, but does while another is left", async () => {
    const sdk = office("main-admin");
    user(sdk, "owner").platform_owner = false;
    const last = await roles(sdk, { action: "set_main_admin", user_id: "caller", on: false });
    expect(last.status).toBe(409);
    expect(last.body.error).toBe("Keep at least one main admin");
    expect(user(sdk, "caller").platform_owner).toBe(true);
    user(sdk, "owner").platform_owner = true;
    expect((await roles(sdk, { action: "set_main_admin", user_id: "owner", on: false })).status).toBe(200);
    expect(user(sdk, "owner").platform_owner).toBe(false);
  });
  it("needs a person and on or off", async () => {
    const sdk = office("main-admin");
    expect((await roles(sdk, { action: "set_main_admin", on: true })).status).toBe(400);
    expect((await roles(sdk, { action: "set_main_admin", user_id: "helper", on: "yes" })).status).toBe(400);
    expect((await roles(sdk, { action: "set_main_admin", user_id: "nobody", on: true })).status).toBe(404);
  });
});

describe("a main admin's account is protected", () => {
  it("can't be switched on through the ordinary user update, even by a main admin", async () => {
    for (const caller of ["admin", "main-admin"]) {
      const sdk = office(caller);
      const res = await entity(sdk, { entity: "User", operation: "update", id: "helper", data: { platform_owner: true } });
      expect(res.status).toBe(403);
      expect(user(sdk, "helper").platform_owner).toBeUndefined();
    }
    const self = office("admin");
    expect((await entity(self, { entity: "User", operation: "update", id: "caller", data: { platform_owner: true } })).status).toBe(403);
  });
  it("other admins can't change, demote or delete a main admin", async () => {
    const sdk = office("admin");
    expect((await entity(sdk, { entity: "User", operation: "update", id: "owner", data: { phone: "123" } })).status).toBe(403);
    expect((await entity(sdk, { entity: "User", operation: "update", id: "owner", data: { role: "staff" } })).status).toBe(403);
    expect((await entity(sdk, { entity: "User", operation: "delete", id: "owner" })).status).toBe(403);
    expect((await roles(sdk, { action: "set_user_role", user_id: "owner", role: "staff" })).status).toBe(403);
    expect(user(sdk, "owner")).toMatchObject({ role: "admin", platform_owner: true });
    // Other admins still manage everyone else.
    expect((await entity(sdk, { entity: "User", operation: "update", id: "helper", data: { phone: "456" } })).status).toBe(200);
  });
  it("a main admin switches the switch off before changing a main admin's role", async () => {
    const sdk = office("main-admin");
    const viaUpdate = await entity(sdk, { entity: "User", operation: "update", id: "owner", data: { role: "staff" } });
    expect(viaUpdate.status).toBe(409);
    const viaRoles = await roles(sdk, { action: "set_user_role", user_id: "owner", role: "staff" });
    expect(viaRoles.status).toBe(409);
    expect(viaRoles.body.error).toBe("Switch off main admin first, then change the role");
    expect(user(sdk, "owner").role).toBe("admin");
    expect((await entity(sdk, { entity: "User", operation: "update", id: "owner", data: { phone: "789" } })).status).toBe(200);
  });
  it("the last main admin can't be deleted, by others or themselves", async () => {
    const sdk = office("main-admin");
    user(sdk, "owner").platform_owner = false;
    expect((await entity(sdk, { entity: "User", operation: "delete", id: "caller" })).status).toBe(409);
    const own = await call(sdk, "deleteAccount", {});
    expect(own.status).toBe(409);
    expect(sdk.signInsDeleted).toEqual([]);
    expect(user(sdk, "caller")).toBeTruthy();
    // With another main admin left, deleting your own account works.
    user(sdk, "owner").platform_owner = true;
    expect((await call(sdk, "deleteAccount", {})).status).toBe(200);
    expect(user(sdk, "caller")).toBeUndefined();
  });
  it("a main admin can't step down to driver or staff by themselves while the switch is on", async () => {
    const sdk = office("main-admin");
    const res = await call(sdk, "applyUserRole", { role: "staff" });
    expect(res.status).toBe(409);
    expect(user(sdk, "caller").role).toBe("admin");
    // Other admins still can, as before.
    const plain = office("admin");
    expect((await call(plain, "applyUserRole", { role: "staff" })).status).toBe(200);
    expect(user(plain, "caller").role).toBe("staff");
  });
  it("an account with the switch on stays protected even when it can't sign in, so the switch never comes back to life", async () => {
    const sdk = office("admin");
    Object.assign(user(sdk, "owner"), { disabled: true });
    expect((await roles(sdk, { action: "set_user_role", user_id: "owner", role: "staff" })).status).toBe(403);
    expect((await entity(sdk, { entity: "User", operation: "update", id: "owner", data: { role: "staff" } })).status).toBe(403);
    expect((await entity(sdk, { entity: "User", operation: "delete", id: "owner" })).status).toBe(403);
    expect(user(sdk, "owner")).toMatchObject({ role: "admin", platform_owner: true });
    // A left-over switch on a non-admin can't be carried into a custom role either.
    Object.assign(user(sdk, "rider"), { platform_owner: true });
    expect((await roles(sdk, { action: "assign", user_id: "rider", role_id: "" })).status).toBe(409);
    // A main admin can still switch it off, last main admin or not.
    const main = office("main-admin");
    Object.assign(user(main, "owner"), { disabled: true });
    expect((await roles(main, { action: "set_main_admin", user_id: "owner", on: false })).status).toBe(200);
    expect(user(main, "owner").platform_owner).toBe(false);
  });
  it("the app learns who is a main admin from the signed-in account", async () => {
    const main = await entity(office("main-admin"), { entity: "User", operation: "get", id: "me" });
    expect(main.body.result.platform_owner).toBe(true);
    const list = await entity(office("main-admin"), { entity: "User", operation: "list" });
    expect(list.body.result.find((u) => u.id === "owner").platform_owner).toBe(true);
    const plain = await entity(office("admin"), { entity: "User", operation: "get", id: "me" });
    expect(plain.body.result.platform_owner).toBeUndefined();
  });
});

describe("main admins' areas on the server", () => {
  it("kiosk tablets: other admins see status without pairing codes and can't change them", async () => {
    const sdk = office("admin");
    const list = await entity(sdk, { entity: "KioskDevice", operation: "list" });
    expect(list.status).toBe(200);
    expect(list.body.result[0]).toMatchObject({ id: "tablet", paired: true, status: "active" });
    expect(JSON.stringify(list.body.result)).not.toContain(sdk.tables.KioskDevice[0].pairing_code);
    for (const body of [
      { operation: "create", data: { label: "New", company_id: "a", kiosk_type: "bus_boarding", vehicle_id: "bus-a" } },
      { operation: "update", id: sdk.tables.KioskDevice[0].id, data: { update_requested_at: new Date().toISOString() } },
      { operation: "delete", id: sdk.tables.KioskDevice[0].id },
    ]) expect((await entity(sdk, { entity: "KioskDevice", ...body })).status, body.operation).toBe(403);
    for (const action of ["issue_pairing", "renew_pass", "revoke_device", "reactivate_device"]) {
      expect((await call(sdk, "manageAccessCodes", { action, device_id: sdk.tables.KioskDevice[0].id })).status, action).toBe(403);
    }
    expect(sdk.writes).toEqual([]);
    const main = office("main-admin");
    const mine = await entity(main, { entity: "KioskDevice", operation: "list" });
    expect(mine.body.result[0].pairing_code).toBe(main.tables.KioskDevice[0].pairing_code);
  });
  it("company managers no longer pair or remove tablets", async () => {
    const sdk = mock("company");
    expect((await call(sdk, "manageAccessCodes", { action: "issue_pairing", device_id: sdk.tables.KioskDevice[0].id })).status).toBe(403);
    expect((await entity(sdk, { entity: "KioskDevice", operation: "delete", id: sdk.tables.KioskDevice[0].id })).status).toBe(403);
    expect(sdk.writes).toEqual([]);
    // Their company join code is unchanged.
    expect((await call(sdk, "manageAccessCodes", { action: "issue_company", company_id: "a" })).status).toBe(200);
  });
  it("tablet controls, network, setup downloads, email settings and diagnostics refuse other admins", async () => {
    const id = mock().tables.KioskDevice[0].id;
    const cases = [
      ["tabletControl", { operation: "request", device_id: id, action: "reboot" }],
      ["tabletControl", { operation: "release", device_id: id }],
      ["kioskNetwork", { device_id: id, operation: "status" }],
      ["helperRelease", {}],
      ["notificationSettings", { action: "list" }],
      ["checkDurableWrites", {}],
    ];
    for (const [name, body] of cases) {
      const sdk = office("admin");
      const res = await call(sdk, name, body);
      expect(res.status, name).toBe(403);
      expect(res.body.error, name).toBe("Only a main admin can do this");
      expect(sdk.writes, name).toEqual([]);
    }
    // A main admin gets past the check (the release question needs nothing else).
    expect((await call(office("main-admin"), "tabletControl", { operation: "release", device_id: id })).status).toBe(200);
    expect((await call(office("main-admin"), "helperRelease", {})).status).toBe(200);
  });
  it("a tablet's screen is a main admin's; bus cameras stay with every admin", () => {
    const device = { id: "t1", status: "active", paired: true };
    const admin = { id: "a", role: "admin" }, main = { id: "m", role: "admin", platform_owner: true };
    expect(() => supportRequest(admin, device, "screen")).toThrow("Only a main admin can do this");
    expect(supportRequest(main, device, "screen").capability).toBe("screen");
    for (const camera of ["camera_back", "camera_front"]) expect(supportRequest(admin, device, camera).capability).toBe(camera);
  });
  it("the change history: everyone's edits are still recorded; only main admins read it", async () => {
    const sdk = office("admin");
    expect((await entity(sdk, { entity: "AuditLog", operation: "create", data: { action: "update", entity: "Vehicle", summary: "Edited" } })).status).toBe(200);
    expect((await entity(sdk, { entity: "AuditLog", operation: "list" })).status).toBe(403);
    expect((await entity(sdk, { entity: "AuditLog", operation: "get", id: "log1" })).status).toBe(404);
    expect((await entity(sdk, { entity: "AuditLog", operation: "delete", id: "log1" })).status).toBe(403);
    expect(sdk.tables.AuditLog.some((r) => r.id === "log1")).toBe(true);
    const main = await entity(office("main-admin"), { entity: "AuditLog", operation: "list" });
    expect(main.status).toBe(200);
    expect(main.body.result.map((r) => r.id)).toContain("log1");
  });
  it("front-desk sign-ins (only the Data manager shows them) are read by main admins only", async () => {
    const sdk = office("admin");
    sdk.tables.FrontDeskSignIns = [{ id: "fd1", full_name: "Visitor", reason: "Meeting" }];
    expect((await entity(sdk, { entity: "FrontDeskSignIns", operation: "list" })).status).toBe(403);
    expect((await entity(sdk, { entity: "FrontDeskSignIns", operation: "get", id: "fd1" })).status).toBe(404);
    const main = office("main-admin");
    main.tables.FrontDeskSignIns = [{ id: "fd1", full_name: "Visitor", reason: "Meeting" }];
    const list = await entity(main, { entity: "FrontDeskSignIns", operation: "list" });
    expect(list.status).toBe(200);
    expect(list.body.result.map((r) => r.id)).toEqual(["fd1"]);
  });
  it("ads: only main admins and company managers (their own) change them; everyone still sees them", async () => {
    const sdk = office("admin");
    expect((await entity(sdk, { entity: "Advertisement", operation: "create", data: { title: "New", active: true } })).status).toBe(403);
    expect((await entity(sdk, { entity: "Advertisement", operation: "delete", id: "ad" })).status).toBe(403);
    expect((await entity(sdk, { entity: "Advertisement", operation: "list" })).body.result).toHaveLength(1);
    expect((await entity(office("main-admin"), { entity: "Advertisement", operation: "create", data: { title: "New", active: true } })).status).toBe(200);
  });
});

describe("the Admin menu", () => {
  const ids = (menu) => menu.flatMap((e) => (typeof e === "string" ? [e] : e.ids || [e.hub]));
  it("a main admin sees everything", () => {
    expect(adminMenuFor(true)).toBe(ADMIN_MENU);
  });
  it("other admins don't see the main admins' sections, and no group is left empty", () => {
    const menu = adminMenuFor(false);
    for (const id of MAIN_ADMIN_SECTIONS) expect(ids(menu)).not.toContain(id);
    expect(menu.filter((e) => e.group).every((e) => e.ids.length > 0)).toBe(true);
    expect(menu.some((e) => e.group === "All tools")).toBe(false);
    // Kiosk tablets stays: other admins see the tablets' status.
    expect(ids(menu)).toContain("kiosks");
    expect(menu).toContain("divider");
  });
  it("only main admins open those sections from a link", () => {
    const admin = { role: "admin" }, main = { role: "admin", platform_owner: true };
    for (const id of ["desktop-app", "ads", "notifications", "app-errors", "audit", "data"]) {
      expect(canOpenSection(admin, id)).toBe(false);
      expect(canOpenSection(main, id)).toBe(true);
    }
    for (const id of ["overview", "kiosks", "users", "trips"]) expect(canOpenSection(admin, id)).toBe(true);
  });
});
