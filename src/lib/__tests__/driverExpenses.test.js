import { describe, it, expect } from "vitest";
import { load, mock, request } from "../../../security-tests/helpers.js";
import { cleanExpense } from "../../../base44/shared/driverExpenses.ts";

const TODAY = "2026-12-31";
describe("expense rules", () => {
  it("checks what a driver sends", () => {
    expect(cleanExpense({ kind: "fuel", amount: "85.555", currency: "USD", spent_on: "2026-12-30", note: " Diesel <b> " }, TODAY))
      .toEqual({ expense: { kind: "fuel", amount: 85.56, currency: "USD", spent_on: "2026-12-30", note: "Diesel b" } });
    expect(cleanExpense({ kind: "toll", amount: 5 }, TODAY).expense).toMatchObject({ currency: "XCD", spent_on: TODAY });
    expect(cleanExpense({ kind: "rocket", amount: 5 }, TODAY).error).toBe("Choose what it was for");
    expect(cleanExpense({ kind: "toll", amount: 0 }, TODAY).error).toBe("Type the amount");
    expect(cleanExpense({ kind: "toll", amount: 9000 }, TODAY).error).toMatch(/office directly/);
    expect(cleanExpense({ kind: "toll", amount: 5, spent_on: "2027-01-05" }, TODAY).error).toBe("That date is in the future");
    expect(cleanExpense({ kind: "other", amount: 5 }, TODAY).error).toBe("Say what it was for");
  });
});

function phone() {
  const sdk = mock("staff");
  const uploads = [];
  sdk.tables.User[0].email = "caller@test.invalid";
  sdk.tables.Driver = [
    { id: "drv", full_name: "Dana Driver", email: "caller@test.invalid", auth_user_id: "mock-auth-caller", company_id: "a", phone_app_access: true },
    { id: "drvb", full_name: "Bea Elsewhere", email: "bea@test.invalid", company_id: "b" },
  ];
  sdk.tables.Vehicle = [{ id: "bus-a", company_id: "a", name: "Bus A", driver_email: "caller@test.invalid" }];
  sdk.tables.DriverExpense = [];
  sdk.asServiceRole.integrations.Core.UploadPrivateFile = async ({ file }) => { uploads.push(file); return { file_uri: `private/${file.name}` }; };
  sdk.asServiceRole.integrations.Core.CreateFileSignedUrl = async ({ file_uri, expires_in }) => ({ signed_url: `https://signed.test/${file_uri}?ttl=${expires_in}` });
  const handler = load("driverPhone", sdk).default;
  const send = async (body) => { const r = await handler(request(body)); return { status: r.status, body: await r.json() }; };
  const office = async (body, role = "admin") => {
    sdk.tables.User[0].role = role;
    const r = await load("driverRequests", sdk).default(request(body));
    sdk.tables.User[0].role = "staff";
    return { status: r.status, body: await r.json() };
  };
  return { sdk, send, office, uploads };
}
const receipt = { data_base64: btoa("fake-receipt"), mime_type: "image/jpeg" };

describe("driver expenses", () => {
  it("a driver sends one with a private receipt photo, sees it, and can cancel it", async () => {
    const { sdk, send, uploads } = phone();
    const r = await send({ action: "add_expense", kind: "fuel", amount: 80, note: "Diesel", receipt });
    expect(r.status).toBe(200);
    expect(uploads).toHaveLength(1);
    expect(sdk.tables.DriverExpense[0]).toMatchObject({ driver_id: "drv", company_id: "a", kind: "fuel", amount: 80, currency: "XCD", status: "pending", receipt_uri: expect.stringMatching(/^private\/receipt-.*\.jpg$/) });
    expect(r.body.expense).toMatchObject({ has_receipt: true, status: "pending" });
    expect(r.body.expense).not.toHaveProperty("receipt_uri");
    expect((await send({ action: "expenses" })).body.expenses).toHaveLength(1);
    expect((await send({ action: "add_expense", kind: "fuel", amount: 10, receipt: { data_base64: "x", mime_type: "application/pdf" } })).status).toBe(400);
    expect((await send({ action: "cancel_expense", expense_id: r.body.expense.id })).body.expense.status).toBe("cancelled");
    expect((await send({ action: "cancel_expense", expense_id: r.body.expense.id })).status).toBe(409);
  });
  it("the office lists them, opens the receipt and approves or declines", async () => {
    const { sdk, send, office } = phone();
    const a = (await send({ action: "add_expense", kind: "toll", amount: 5, receipt })).body.expense;
    const b = (await send({ action: "add_expense", kind: "parking", amount: 8 })).body.expense;
    sdk.tables.DriverExpense.push({ id: "other-co", company_id: "b", driver_id: "drvb", kind: "fuel", amount: 50, status: "pending" });
    const list = await office({ action: "expenses" });
    expect(list.body.expenses.map((x) => x.id).sort()).toEqual([a.id, b.id, "other-co"].sort());
    expect((await office({ action: "expense_receipt", expense_id: a.id })).body.url).toMatch(/^https:\/\/signed\.test\/private\/receipt-.*\?ttl=60$/);
    expect((await office({ action: "expense_receipt", expense_id: b.id })).status).toBe(404);
    const ok = await office({ action: "decide_expense", expense_id: a.id, decision: "approved", note: "Thanks" });
    expect(ok.body.expense).toMatchObject({ status: "approved", decision_note: "Thanks" });
    expect((await office({ action: "decide_expense", expense_id: a.id, decision: "declined" })).status).toBe(409);
    expect((await office({ action: "decide_expense", expense_id: b.id, decision: "maybe" })).status).toBe(400);
    expect((await office({ action: "expenses" }, "staff")).status).toBe(403);
  });
});
