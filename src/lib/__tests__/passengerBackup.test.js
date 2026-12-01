import { describe, it, expect } from "vitest";
import ts from "typescript";
import fs from "node:fs";
import { load, mock } from "../../../security-tests/helpers.js";
import { readXlsx, writeXlsx } from "../xlsx.js";

// Admin -> Passengers -> Backup: the Excel backup of passengers and bus cards,
// and putting it back (base44/functions/passengerBackup,
// base44/shared/passengerBackup.ts).
function shared() {
  const js = ts.transpileModule(fs.readFileSync("base44/shared/passengerBackup.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  new Function("exports", js)(exports);
  return exports;
}
const B = shared();
const table = (entity) => B.BACKUP_TABLES.find((t) => t.entity === entity);

const token = (amr) => `x.${Buffer.from(JSON.stringify({ sub: "u", amr })).toString("base64url")}.sig`;
const now = () => Math.floor(Date.now() / 1000);
const fresh = token([{ method: "oauth", timestamp: now() - 60 }]);
const call = async (sdk, body, auth = fresh) => {
  const res = await load("passengerBackup", sdk).default(new Request("https://isolated.test", { method: "POST", headers: auth ? { Authorization: `Bearer ${auth}` } : {}, body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
};

function setup(role = "admin") {
  const sdk = mock(role);
  sdk.tables.User.push({ id: "acct-1", role: "staff", email: "rita@test.invalid" });
  sdk.tables.Company = [{ id: "co-a", name: "Coyaba" }];
  sdk.tables.Vehicle = [{ id: "bus-1", name: "Bus 1" }];
  sdk.tables.Driver = [{ id: "drv-1", full_name: "Dana Driver" }];
  sdk.tables.Contact = [
    { id: "ct-1", name: "Rita Rider", email: "rita@test.invalid", phone: "473-555-0101", company_id: "co-a", company_name: "Coyaba", vehicle_id: "bus-1", vehicle_name: "Bus 1", pickup_name: "True Blue", pickup_lat: 12.0021, pickup_lng: -61.7801, access_code: "4821", created_by: "x" },
    { id: "ct-2", name: "Sam", company_id: "co-a" },
  ];
  sdk.tables.CardHolder = [{ id: "ch-1", full_name: "Guard Gary", role: "Inspector", company_id: "co-a" }];
  sdk.tables.NfcCard = [
    { id: "card-1", card_uid: "04A28B22", holder_name: "Rita Rider", holder_type: "staff", holder_source: "contact", holder_id: "ct-1", company_id: "co-a", is_active: true, status: "active", issue_date: "2026-11-20T10:00:00.000Z", expiry_notice_for: "x" },
    { id: "card-2", card_uid: "0042BEEF", holder_name: "Dana Driver", holder_type: "driver", holder_source: "driver", holder_id: "drv-1", is_active: false, status: "lost" },
  ];
  sdk.tables.CompanyMembership = [
    { id: "m-1", user_id: "acct-1", company_id: "co-a", scope: "passenger", active: true, vehicle_id: "bus-1", vehicle_name: "Bus 1" },
    { id: "m-2", user_id: "acct-1", company_id: "co-a", scope: "manager", active: true },
  ];
  sdk.tables.AuditLog = [];
  return sdk;
}

// The file the app would download, as rows of text per sheet.
async function backupFile(sdk) {
  const { body } = await call(sdk, { action: "export" });
  const bytes = writeXlsx(B.BACKUP_TABLES.map((t) => ({ name: t.sheet, rows: B.sheetRows(t, body.tables[t.entity]) })));
  return readXlsx(bytes);
}

describe("reading the backup's cells", () => {
  it("reads each kind of cell, and says what's wrong with a bad one", () => {
    const card = table("NfcCard");
    const field = (key) => card.fields.find((f) => f.key === key);
    expect(B.fromCell(field("card_uid"), " 04:a2:8b:22 ")).toEqual({ value: "04A28B22" });
    expect(B.fromCell(field("card_uid"), "hello")).toEqual({ error: 'Card number "hello" isn\'t a card number' });
    expect(B.fromCell(field("is_active"), "Yes")).toEqual({ value: true });
    expect(B.fromCell(field("is_active"), "maybe")).toEqual({ error: "Works on the bus should be Yes or No" });
    expect(B.fromCell(field("status"), "LOST")).toEqual({ value: "lost" });
    expect(B.fromCell(field("status"), "gone")).toMatchObject({ error: expect.stringContaining("isn't one the app knows") });
    expect(B.fromCell(field("issue_date"), "2026-11-20T10:00:00Z")).toEqual({ value: "2026-11-20T10:00:00.000Z" });
    expect(B.fromCell(field("expiry_date"), "2027-01-31")).toEqual({ value: "2027-01-31" });
    expect(B.fromCell(field("holder_name"), "")).toEqual({ error: "Holder is empty" });
    const lat = table("Contact").fields.find((f) => f.key === "pickup_lat");
    expect(B.fromCell(lat, "12.0021")).toEqual({ value: 12.0021 });
    expect(B.fromCell(lat, "95")).toMatchObject({ error: expect.stringContaining("between -90 and 90") });
    expect(B.fromCell(table("Contact").fields[0], "bad id!")).toEqual({ error: "ID isn't a valid ID" });
  });

  it("finds columns by heading, so moved or extra columns don't matter, and names bad rows", () => {
    const t = table("CardHolder");
    const rows = [["Notes", "Name", "Extra column", "ID"], ["", "Guard Gary", "x", "ch-1"], ["", "", "", "ch-2"], [], ["hi", "Pat", "", "ch-3"]];
    const read = B.readSheet(t, rows);
    expect(read.records).toEqual([{ id: "ch-1", full_name: "Guard Gary", notes: null }, { id: "ch-3", full_name: "Pat", notes: "hi" }]);
    expect(read.problems).toEqual([{ row: 3, reason: "Name is empty" }]);
    expect(B.readSheet(t, [["Name"], ["Pat"]]).problems).toEqual([{ row: 1, reason: "The Other card holders sheet has no ID column" }]);
  });
});

describe("passenger backup function", () => {
  it("is for administrators who signed in within the last 30 minutes", async () => {
    for (const role of ["company", "mechanic", "staff", "driver"]) expect((await call(setup(role), { action: "export" })).status).toBe(403);
    expect((await call(mock(null), { action: "export" })).status).toBe(401);
    const sdk = setup();
    const again = { status: 403, body: { error: expect.stringContaining("fresh sign-in"), code: "sign_in_again" } };
    expect(await call(sdk, { action: "export" }, null)).toMatchObject(again);
    expect(await call(sdk, { action: "export" }, token([{ method: "password", timestamp: now() - 31 * 60 }]))).toMatchObject(again);
    // A token refreshed a minute ago doesn't count as signing in again.
    expect(await call(sdk, { action: "export" }, token([{ method: "token_refresh", timestamp: now() - 60 }, { method: "password", timestamp: now() - 7200 }]))).toMatchObject(again);
    expect(await call(sdk, { action: "export" }, "not-a-token")).toMatchObject(again);
    expect(sdk.tables.AuditLog).toEqual([]);
    expect((await call(sdk, { action: "export" }, token([{ method: "password", timestamp: now() - 29 * 60 }]))).status).toBe(200);
    expect((await call(sdk, { action: "delete_everything" })).status).toBe(400);
  });

  it("downloads the four lists with full card numbers, and records the download", async () => {
    const sdk = setup();
    const { status, body } = await call(sdk, { action: "export" });
    expect(status).toBe(200);
    expect(body.counts).toEqual({ Contact: 2, NfcCard: 2, CardHolder: 1, CompanyMembership: 1 });
    expect(body.tables.NfcCard[0]).toMatchObject({ card_uid: "04A28B22", holder_id: "ct-1" });
    // Only the backup's own fields; nothing else the record holds.
    expect(body.tables.NfcCard[0]).not.toHaveProperty("expiry_notice_for");
    expect(body.tables.Contact[0]).not.toHaveProperty("created_by");
    // App passengers only, with the email to read.
    expect(body.tables.CompanyMembership).toEqual([expect.objectContaining({ id: "m-1", user_email: "rita@test.invalid" })]);
    expect(sdk.tables.AuditLog).toEqual([expect.objectContaining({ action: "export", entity: "PassengerBackup", actor_email: "caller@test.invalid", summary: expect.stringContaining("2 bus cards (with full card numbers)") })]);
  });

  it("a file just downloaded has nothing to restore", async () => {
    const sdk = setup();
    const sheets = await backupFile(sdk);
    const { body } = await call(sdk, { action: "preview", sheets });
    for (const p of Object.values(body.plan)) expect(p).toMatchObject({ add: 0, changed: 0, problem_count: 0 });
    expect(body.plan.Contact.same).toBe(2);
    expect(body.plan.NfcCard.same).toBe(2);
  });

  it("puts back what was deleted under the same IDs, and changed details only when asked", async () => {
    const sdk = setup();
    const sheets = await backupFile(sdk);
    // After the backup: a passenger and her card are deleted, and Sam's phone changes.
    sdk.tables.Contact = sdk.tables.Contact.filter((c) => c.id !== "ct-1");
    sdk.tables.NfcCard = sdk.tables.NfcCard.filter((c) => c.id !== "card-1");
    sdk.tables.Contact.find((c) => c.id === "ct-2").phone = "473-555-0199";
    sdk.tables.Contact.push({ id: "ct-new", name: "Added after the backup", company_id: "co-a" });

    const preview = await call(sdk, { action: "preview", sheets });
    expect(preview.body.plan.Contact).toMatchObject({ add: 1, changed: 1, same: 0, changed_list: [{ name: "Sam", fields: ["Phone"] }] });
    expect(preview.body.plan.NfcCard).toMatchObject({ add: 1, changed: 0, same: 1 });
    expect(sdk.tables.Contact.some((c) => c.id === "ct-1")).toBe(false); // a preview changes nothing

    const restored = await call(sdk, { action: "restore", sheets });
    expect(restored.body.done.Contact).toEqual({ added: 1, updated: 0, failed: 0 });
    expect(sdk.tables.Contact.find((c) => c.id === "ct-1")).toMatchObject({ name: "Rita Rider", pickup_lat: 12.0021, access_code: "4821", vehicle_id: "bus-1" });
    expect(sdk.tables.NfcCard.find((c) => c.id === "card-1")).toMatchObject({ card_uid: "04A28B22", holder_source: "contact", holder_id: "ct-1", is_active: true });
    expect(sdk.tables.Contact.find((c) => c.id === "ct-2").phone).toBe("473-555-0199");
    // Nothing is ever deleted.
    expect(sdk.tables.Contact.some((c) => c.id === "ct-new")).toBe(true);

    const withChanged = await call(sdk, { action: "restore", sheets, include_changed: true });
    expect(withChanged.body.done.Contact).toEqual({ added: 0, updated: 1, failed: 0 });
    expect(sdk.tables.Contact.find((c) => c.id === "ct-2").phone ?? null).toBe(null);
    expect(sdk.tables.AuditLog.filter((a) => a.action === "restore").map((a) => a.summary)).toEqual([
      "Restored from a passenger backup: 2 added, 0 put back as they were",
      "Restored from a passenger backup: 0 added, 1 put back as they were",
    ]);
  });

  it("won't put back a card that now works for someone else, or records whose company or account is gone", async () => {
    const sdk = setup();
    const sheets = await backupFile(sdk);
    sdk.tables.NfcCard = [{ id: "card-9", card_uid: "04A28B22", holder_name: "New Holder", is_active: true, status: "active" }];
    sdk.tables.Contact = [];
    sdk.tables.CompanyMembership = [];
    sdk.tables.User = sdk.tables.User.filter((u) => u.id !== "acct-1");
    sdk.tables.Vehicle = [];
    const { body } = await call(sdk, { action: "preview", sheets });
    expect(body.plan.NfcCard.problems).toEqual([{ id: "card-1", reason: "Card 04A28B22: already works for New Holder, so this copy isn't put back" }]);
    expect(body.plan.NfcCard.add).toBe(1); // the stopped card
    expect(body.plan.CompanyMembership.problems).toEqual([{ id: "m-1", reason: "m-1: that app account no longer exists, so they need to sign up again" }]);
    expect(body.plan.Contact.add).toBe(2);
    expect(body.plan.Contact.notes).toEqual(["Rita Rider: their bus is no longer in the app, so they come back without one"]);
    await call(sdk, { action: "restore", sheets });
    expect(sdk.tables.Contact.find((c) => c.id === "ct-1").vehicle_id ?? null).toBe(null);
    expect(sdk.tables.NfcCard.map((c) => c.id).sort()).toEqual(["card-2", "card-9"]);

    sdk.tables.Company = [];
    const gone = await call(sdk, { action: "preview", sheets });
    expect(gone.body.plan.CardHolder.problems).toEqual([{ id: "ch-1", reason: "Guard Gary: their company is no longer in the app" }]);
  });

  it("names the rows it can't read, and turns away a file that isn't a backup", async () => {
    const sdk = setup();
    const sheets = await backupFile(sdk);
    sheets["Bus cards"][1][1] = "not a card";
    sheets.Passengers.push([...sheets.Passengers[1]]); // the same ID twice
    const { body } = await call(sdk, { action: "preview", sheets });
    expect(body.plan.NfcCard.problems).toEqual([{ row: 2, reason: 'Card number "not a card" isn\'t a card number' }]);
    expect(body.plan.Contact.problems).toEqual([{ id: "ct-1", reason: "Rita Rider: the same ID is in the file twice" }]);
    expect((await call(sdk, { action: "preview", sheets: { Sheet1: [["name"], ["x"]] } })).body.error).toMatch(/isn't a passenger backup/);
    expect((await call(sdk, { action: "restore" })).status).toBe(400);
  });
});
