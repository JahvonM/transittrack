import { describe, it, expect } from "vitest";
import { cleanBill, afterPaid, dueStatus, cleanAlertSetting, maskPhone } from "../../../base44/shared/platformSettings.ts";
const fails = (fn, msg) => { try { fn(); } catch (e) { expect(e.status).toBe(400); if (msg) expect(e.message).toMatch(msg); return; } throw new Error("should have failed"); };
describe("bills", () => {
 it("cleans a good bill and fills defaults", () => {
  expect(cleanBill({ name: "  Supabase ", next_due: "2027-01-05", amount: "25", category: "database", cycle: "monthly", payment_url: "https://supabase.com/dashboard/billing" }))
   .toMatchObject({ name: "Supabase", amount: 25, currency: "USD", remind_days: 7, auto_pay: false, category: "database" });
  expect(cleanBill({ name: "X", next_due: "2027-01-05", category: "weird", cycle: "weird" })).toMatchObject({ category: "other", cycle: "monthly", amount: null });
 });
 it("refuses bad names, dates, amounts and links", () => {
  fails(() => cleanBill({ name: "", next_due: "2027-01-05" }), /name/i);
  fails(() => cleanBill({ name: "X", next_due: "2027-02-30" }), /due date/i);
  fails(() => cleanBill({ name: "X", next_due: "soon" }), /due date/i);
  fails(() => cleanBill({ name: "X", next_due: "2027-01-05", amount: -4 }), /amount/i);
  fails(() => cleanBill({ name: "X", next_due: "2027-01-05", payment_url: "http://insecure.example" }), /https/);
  fails(() => cleanBill({ name: "X", next_due: "2027-01-05", payment_url: "https://user:pw@example.com" }), /https/);
  fails(() => cleanBill({ name: "X", next_due: "2027-01-05", remind_days: 200 }), /Remind/);
 });
 it("moves the due date on after payment, keeping month ends sensible", () => {
  expect(afterPaid({ cycle: "monthly", next_due: "2027-01-31" }, "2027-01-30")).toEqual({ last_paid: "2027-01-30", next_due: "2027-02-28" });
  expect(afterPaid({ cycle: "yearly", next_due: "2027-03-01" }, "2027-02-20")).toEqual({ last_paid: "2027-02-20", next_due: "2028-03-01" });
  expect(afterPaid({ cycle: "monthly", next_due: "2026-10-05" }, "2026-12-22").next_due).toBe("2027-01-05"); // long overdue: next one in the future
  expect(afterPaid({ cycle: "one_off", next_due: "2027-01-05" }, "2027-01-05")).toEqual({ last_paid: "2027-01-05", paused: true });
 });
 it("says overdue, due soon, later or paused", () => {
  expect(dueStatus({ next_due: "2027-01-01", remind_days: 7 }, "2027-01-03")).toEqual({ state: "overdue", days: -2 });
  expect(dueStatus({ next_due: "2027-01-05", remind_days: 7 }, "2027-01-03")).toEqual({ state: "due_soon", days: 2 });
  expect(dueStatus({ next_due: "2027-03-05", remind_days: 7 }, "2027-01-03").state).toBe("later");
  expect(dueStatus({ next_due: "2027-01-01", paused: true }, "2027-01-03").state).toBe("paused");
 });
});
describe("alert settings", () => {
 it("cleans a rule and requires a way to be told for high severity", () => {
  expect(cleanAlertSetting({ row_type: "rule", name: "Tablets quiet", event_key: "tablets_quiet", severity: "high", channels: ["call", "email", "fax"], threshold: 20, quiet_start: "22:00", quiet_end: "06:30" }))
   .toMatchObject({ channels: ["call", "email"], threshold: 20, quiet_start: "22:00" });
  fails(() => cleanAlertSetting({ row_type: "rule", name: "x", event_key: "tablets_quiet", severity: "high", channels: [] }), /way to be told/);
  fails(() => cleanAlertSetting({ row_type: "rule", name: "x", event_key: "nope", severity: "low" }), /watches/);
  fails(() => cleanAlertSetting({ row_type: "rule", name: "x", event_key: "custom", severity: "low", quiet_start: "25:00" }), /Times/);
 });
 it("cleans a contact and checks phone and email", () => {
  expect(cleanAlertSetting({ row_type: "contact", name: "Owner", phone: "+1 (473) 555-0100", email: "Me@Example.com" })).toMatchObject({ phone: "+14735550100", email: "me@example.com", notify_for: "high" });
  fails(() => cleanAlertSetting({ row_type: "contact", name: "Owner", phone: "4735550100" }), /country code/);
  fails(() => cleanAlertSetting({ row_type: "contact", name: "Owner" }), /email or a phone/);
  fails(() => cleanAlertSetting({ row_type: "contact", name: "Owner", email: "nope" }), /email/);
  fails(() => cleanAlertSetting({ row_type: "thing", name: "x" }), /rule or contact/);
 });
 it("masks phone numbers", () => { expect(maskPhone("+14735550100")).toBe("+1473•••0100"); expect(maskPhone("")).toBe(""); });
});
