import { describe, it, expect } from "vitest";
import { load, mock, request } from "../../../security-tests/helpers.js";
import { addMonths, billingState, grenadaToday, monthStart, paidUntilAfter } from "../../../base44/shared/operatorBilling.ts";

// Transport operators, step 6 (docs/operators.md): McSween Transport records
// each operator's plan, price and paid-until day, and sees its usage.

describe("billing days", () => {
  it("counts months on the same day, or the month's last when shorter", () => {
    expect(addMonths("2026-12-13", 1)).toBe("2027-01-13");
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2026-11-30", 3)).toBe("2027-02-28");
  });
  it("a payment counts on from the paid-until day while it is ahead, else from today", () => {
    expect(paidUntilAfter("2027-02-10", 1, "2026-12-13")).toBe("2027-03-10");
    expect(paidUntilAfter("2026-11-01", 1, "2026-12-13")).toBe("2027-01-13");
    expect(paidUntilAfter("", 2, "2026-12-13")).toBe("2027-02-13");
    expect(paidUntilAfter("not a day", 1, "2026-12-13")).toBe("2027-01-13");
  });
  it("says paid, due soon, overdue or not yet", () => {
    expect(billingState("", "2026-12-13")).toBe("none");
    expect(billingState("2026-12-12", "2026-12-13")).toBe("overdue");
    expect(billingState("2026-12-13", "2026-12-13")).toBe("due_soon");
    expect(billingState("2026-12-20", "2026-12-13")).toBe("due_soon");
    expect(billingState("2026-12-21", "2026-12-13")).toBe("paid");
  });
  it("uses Grenada's day", () => {
    expect(grenadaToday(Date.parse("2026-12-14T03:00:00Z"))).toBe("2026-12-13");
    expect(grenadaToday(Date.parse("2026-12-14T05:00:00Z"))).toBe("2026-12-14");
    expect(monthStart("2026-12-13")).toBe("2026-12-01");
  });
});

function setup(role = "main-admin") {
  const sdk = mock(role);
  sdk.tables.User[0].operator_id = "op-mcsween";
  sdk.tables.TransportOperator = [
    { id: "op-mcsween", name: "McSween Transport", status: "active", is_default: true, created_date: "2026-01-01" },
    { id: "op-b", name: "Island Shuttles", status: "active", created_date: "2026-02-01", plan_name: "Standard", monthly_price: 500, currency: "XCD", paid_until: "2026-01-31" },
  ];
  const now = new Date().toISOString();
  sdk.tables.Driver = [{ id: "d1", operator_id: "op-b" }, { id: "d2", operator_id: "op-b" }];
  sdk.tables.CompanyMembership = [
    { id: "m1", operator_id: "op-b", scope: "passenger", active: true },
    { id: "m2", operator_id: "op-b", scope: "passenger", active: false },
    { id: "m3", operator_id: "op-b", scope: "manager", active: true },
  ];
  sdk.tables.Trip = [
    { id: "t1", operator_id: "op-b", created_date: now },
    { id: "t2", operator_id: "op-b", created_date: "2020-01-01T00:00:00Z" },
  ];
  sdk.tables.AuditLog = [];
  return sdk;
}
const call = async (sdk, body) => {
  const r = await load("operators", sdk).default(request(body));
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

describe("Admin → Transport operators → Billing", () => {
  it("lists each operator's plan, payment state and usage", async () => {
    const res = await call(setup(), { action: "list" });
    const b = res.body.operators.find((o) => o.id === "op-b");
    expect(b).toMatchObject({ plan_name: "Standard", monthly_price: 500, currency: "XCD", paid_until: "2026-01-31", billing_state: "overdue", drivers: 2, passengers: 1, trips_this_month: 1 });
    expect(res.body.operators.find((o) => o.id === "op-mcsween").billing_state).toBe("none");
  });

  it("saves the plan, price, currency and billing email, checking each", async () => {
    const sdk = setup();
    expect((await call(sdk, { action: "update", operator_id: "op-b", monthly_price: -5 })).status).toBe(400);
    expect((await call(sdk, { action: "update", operator_id: "op-b", currency: "dollars" })).status).toBe(400);
    expect((await call(sdk, { action: "update", operator_id: "op-b", billing_email: "not-an-email" })).status).toBe(400);
    const ok = await call(sdk, { action: "update", operator_id: "op-b", plan_name: "Plus", monthly_price: 650.555, currency: "usd", billing_email: "Accounts@Island.test", billing_note: "Bank transfer" });
    expect(ok.status).toBe(200);
    expect(sdk.tables.TransportOperator[1]).toMatchObject({ plan_name: "Plus", monthly_price: 650.56, currency: "USD", billing_email: "accounts@island.test", billing_note: "Bank transfer" });
    expect(sdk.tables.AuditLog.at(-1).summary).toContain("billing");
  });

  it("McSween Transport, the platform owner, has no plan", async () => {
    const sdk = setup();
    expect((await call(sdk, { action: "update", operator_id: "op-mcsween", plan_name: "Free" })).status).toBe(409);
    expect((await call(sdk, { action: "mark_paid", operator_id: "op-mcsween" })).status).toBe(409);
  });

  it("records a month paid, from today when they were behind", async () => {
    const sdk = setup();
    const today = grenadaToday();
    const res = await call(sdk, { action: "mark_paid", operator_id: "op-b", months: 1 });
    expect(res.body.operator).toMatchObject({ paid_until: addMonths(today, 1), billing_state: "paid" });
    // A second month counts on from there.
    await call(sdk, { action: "mark_paid", operator_id: "op-b", months: 1 });
    expect(sdk.tables.TransportOperator[1].paid_until).toBe(addMonths(addMonths(today, 1), 1));
    expect((await call(sdk, { action: "mark_paid", operator_id: "op-b", months: 13 })).status).toBe(400);
    expect(sdk.tables.AuditLog.filter((a) => a.summary.startsWith("Recorded 1 month paid for Island Shuttles"))).toHaveLength(2);
  });

  it("is for main admins only", async () => {
    const sdk = setup("admin");
    sdk.tables.User[0].operator_id = "op-b";
    expect((await call(sdk, { action: "mark_paid", operator_id: "op-b" })).status).toBe(403);
    expect((await call(sdk, { action: "update", operator_id: "op-b", monthly_price: 0 })).status).toBe(403);
    const current = await call(sdk, { action: "current" });
    expect(current.body.operator.monthly_price).toBeUndefined();
    expect(current.body.operator.paid_until).toBeUndefined();
  });
});
