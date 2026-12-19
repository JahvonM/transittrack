import { describe, it, expect } from "vitest";
import { load, mock, request } from "../../../security-tests/helpers.js";

// Removing a transport operator (docs/operators.md): close it and keep its
// records, reopen it, or delete everything of it. Each needs the owner's own
// removal code, which a main admin sets once and only whoever knows it can
// change; it is never stored or sent back as itself.

const CODE = "harbour-blue-77";

function setup(role = "main-admin") {
  const sdk = mock(role);
  Object.assign(sdk.tables.User[0], { operator_id: "op-mcsween", full_name: "Owner Person" });
  sdk.tables.TransportOperator = [
    { id: "op-mcsween", name: "McSween Transport", slug: "mcsween", status: "active", is_default: true, created_date: "2026-01-01" },
    { id: "op-b", name: "Island Shuttles", slug: "island-shuttles", status: "active", created_date: "2026-02-01" },
  ];
  sdk.tables.Company[0].operator_id = "op-mcsween";
  sdk.tables.Company[1].operator_id = "op-b";
  sdk.tables.Vehicle = [
    { id: "bus-a", company_id: "a", name: "Bus A", operator_id: "op-mcsween" },
    { id: "bus-b", company_id: "b", name: "Bus B", operator_id: "op-b" },
  ];
  sdk.tables.Driver = [{ id: "drv-b", full_name: "Dee", operator_id: "op-b", auth_user_id: "phone-sign-in-b" }];
  sdk.tables.Trip = [{ id: "trip-b", vehicle_id: "bus-b", company_id: "b", operator_id: "op-b" }];
  sdk.tables.KioskDevice = [
    { id: "tab-b", operator_id: "op-b", status: "active" },
    { id: "tab-a", operator_id: "op-mcsween", status: "active" },
  ];
  sdk.tables.User.push(
    { id: "admin-b", role: "admin", email: "b@test.invalid", full_name: "Ben B", operator_id: "op-b", auth_user_id: "sign-in-admin-b" },
    { id: "rider-b", role: "staff", email: "r@test.invalid", full_name: "Rae", operator_id: "op-b", auth_user_id: "sign-in-rider-b" },
    { id: "off-b", role: "staff", email: "o@test.invalid", full_name: "Off Already", operator_id: "op-b", disabled: true },
    { id: "rider-a", role: "staff", email: "ra@test.invalid", full_name: "Rae A", operator_id: "op-mcsween", auth_user_id: "sign-in-rider-a" },
  );
  sdk.tables.OwnerCode = [];
  sdk.tables.VerificationAttempt = [];
  sdk.tables.AuditLog = [];
  return sdk;
}
const call = async (sdk, body) => {
  const r = await load("operators", sdk).default(request(body));
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const user = (sdk, id) => sdk.tables.User.find((u) => u.id === id);

describe("the owner's removal code", () => {
  it("is set once, kept only scrambled, and changed only with the current code", async () => {
    const sdk = setup();
    expect((await call(sdk, { action: "code_status" })).body).toEqual({ set: false });
    expect((await call(sdk, { action: "set_code", code: "short" })).status).toBe(400);
    expect((await call(sdk, { action: "set_code", code: CODE })).body).toMatchObject({ ok: true, set: true });
    expect((await call(sdk, { action: "code_status" })).body).toEqual({ set: true });
    const stored = JSON.stringify(sdk.tables.OwnerCode);
    expect(stored).not.toContain(CODE);
    expect(sdk.tables.OwnerCode[0]).toMatchObject({ purpose: "operator-removal", iterations: 600000 });
    expect(sdk.tables.OwnerCode[0].code_hash).toMatch(/^[0-9a-f]{64}$/);
    // Someone who doesn't know it can't replace it.
    expect((await call(sdk, { action: "set_code", code: "another-code-1" })).status).toBe(403);
    expect((await call(sdk, { action: "set_code", code: "another-code-1", current_code: "guess-guess" })).status).toBe(403);
    expect((await call(sdk, { action: "set_code", code: "another-code-1", current_code: CODE })).status).toBe(200);
    expect(JSON.stringify(sdk.emails)).not.toContain("another-code-1");
    expect(sdk.tables.AuditLog.map((a) => a.summary)).toEqual(expect.arrayContaining(["Set the removal code for transport operators", "Changed the removal code for transport operators"]));
  }, 30000);

  it("asks for a real code", async () => {
    const sdk = setup();
    for (const code of ["12345", "aaaaaaaa", " padded-code", "x".repeat(65), 123456]) {
      expect((await call(sdk, { action: "set_code", code })).status).toBe(400);
    }
    expect(sdk.tables.OwnerCode).toEqual([]);
  });

  it("is for main admins only", async () => {
    const sdk = setup("admin");
    for (const body of [{ action: "code_status" }, { action: "set_code", code: CODE }, { action: "close", operator_id: "op-b", code: CODE }]) {
      expect((await call(sdk, body)).status).toBe(403);
    }
    expect(sdk.tables.OwnerCode).toEqual([]);
  });

  it("waits 15 minutes after 5 wrong codes, even for the right one", async () => {
    const sdk = setup();
    await call(sdk, { action: "set_code", code: CODE });
    for (let i = 0; i < 5; i++) expect((await call(sdk, { action: "close", operator_id: "op-b", code: `wrong-${i}-code` })).status).toBe(403);
    const locked = await call(sdk, { action: "close", operator_id: "op-b", code: CODE });
    expect(locked.status).toBe(429);
    expect(locked.body.error).toMatch(/15 minutes/);
    expect(sdk.tables.TransportOperator[1].status).toBe("active");
  }, 30000);
});

describe("closing, reopening and deleting an operator", () => {
  it("closes only with the code: its people and tablets are switched off, its records kept", async () => {
    const sdk = setup();
    expect((await call(sdk, { action: "close", operator_id: "op-b", code: CODE })).status).toBe(409); // no code set yet
    await call(sdk, { action: "set_code", code: CODE });
    sdk.tables.User[0].viewing_operator_id = "op-b";
    expect((await call(sdk, { action: "close", operator_id: "op-b", code: "not-the-code" })).status).toBe(403);
    expect((await call(sdk, { action: "close", operator_id: "op-mcsween", code: CODE })).status).toBe(409);
    const closed = await call(sdk, { action: "close", operator_id: "op-b", code: CODE });
    expect(closed.body).toEqual({ ok: true, accounts: 2, devices: 1 });
    expect([user(sdk, "admin-b").disabled, user(sdk, "rider-b").disabled, user(sdk, "rider-a").disabled]).toEqual([true, true, undefined]);
    expect(sdk.tables.KioskDevice.map((d) => d.status)).toEqual(["revoked", "active"]);
    expect(sdk.tables.User[0].viewing_operator_id).toBe(null);
    expect(sdk.tables.Trip).toHaveLength(1);
    const listed = (await call(sdk, { action: "list" })).body.operators.find((o) => o.id === "op-b");
    expect(listed).toMatchObject({ status: "closed" });
    expect(listed.closed_at).toBeTruthy();
    expect(JSON.stringify(listed)).not.toContain("closed_account_ids");
    // Closed: nobody looks at it or is made its admin until it is reopened.
    expect((await call(sdk, { action: "switch", operator_id: "op-b" })).status).toBe(409);
    expect((await call(sdk, { action: "make_admin", operator_id: "op-b", email: "ra@test.invalid" })).status).toBe(409);
    expect((await call(sdk, { action: "update", operator_id: "op-b", status: "active" })).status).toBe(409);

    const reopened = await call(sdk, { action: "reopen", operator_id: "op-b", code: CODE });
    expect(reopened.body).toEqual({ ok: true, accounts: 2, devices: 1 });
    expect([user(sdk, "admin-b").disabled, user(sdk, "rider-b").disabled, user(sdk, "off-b").disabled]).toEqual([false, false, true]);
    expect(sdk.tables.KioskDevice[0].status).toBe("active");
    expect(sdk.tables.AuditLog.map((a) => a.summary).join(" | ")).toMatch(/Closed transport operator Island Shuttles.*Reopened transport operator Island Shuttles/);
  }, 30000);

  it("deletes only a closed operator, with the code and its name, and removes its people's sign-ins", async () => {
    const sdk = setup();
    await call(sdk, { action: "set_code", code: CODE });
    expect((await call(sdk, { action: "delete", operator_id: "op-b", code: CODE, confirm_name: "Island Shuttles" })).status).toBe(409);
    await call(sdk, { action: "close", operator_id: "op-b", code: CODE });
    expect((await call(sdk, { action: "delete", operator_id: "op-b", code: CODE, confirm_name: "Island" })).status).toBe(400);
    expect((await call(sdk, { action: "delete", operator_id: "op-b", code: "nope-nope", confirm_name: "Island Shuttles" })).status).toBe(403);
    expect(sdk.tables.TransportOperator).toHaveLength(2);
    const gone = await call(sdk, { action: "delete", operator_id: "op-b", code: CODE, confirm_name: "island shuttles" });
    expect(gone.status).toBe(200);
    expect(gone.body).toMatchObject({ ok: true, sign_ins_left: 0 });
    expect(sdk.tables.TransportOperator.map((o) => o.id)).toEqual(["op-mcsween"]);
    for (const name of ["Company", "Vehicle", "Driver", "Trip", "KioskDevice", "User"]) {
      expect((sdk.tables[name] || []).filter((r) => r.operator_id === "op-b")).toEqual([]);
    }
    expect(sdk.signInsDeleted.sort()).toEqual(["phone-sign-in-b", "sign-in-admin-b", "sign-in-rider-b"]);
    // McSween Transport's own records and people stay.
    expect(sdk.tables.Vehicle.map((v) => v.id)).toEqual(["bus-a"]);
    expect(user(sdk, "rider-a")).toBeTruthy();
    expect((await call(sdk, { action: "close", operator_id: "op-mcsween", code: CODE })).status).toBe(409);
  }, 30000);
});
