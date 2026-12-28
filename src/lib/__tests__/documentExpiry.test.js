import { describe, it, expect } from "vitest";
import { mock } from "../../../security-tests/helpers.js";
import { daysUntil, docLabel, expiryState, paperWarningText, warningDue } from "../../../base44/shared/documentExpiry.ts";
import { remindExpiringDocuments, shiftPaperWarnings } from "../../../base44/shared/documentReminders.ts";

// Drivers' and buses' papers with an expiry date (shared/documentExpiry.ts):
// the states the pages show, the morning email and the warning at a shift's start.
const TODAY = "2026-12-28";
const AT = Date.parse("2026-12-28T14:00:00Z"); // 10:00 in Grenada

describe("a paper's expiry", () => {
  it("counts days on Grenada's calendar and sorts papers into states", () => {
    expect(daysUntil("2026-12-28", TODAY)).toBe(0);
    expect(daysUntil("2027-01-04", TODAY)).toBe(7);
    expect(daysUntil("not a date", TODAY)).toBeNull();
    expect(expiryState("2026-12-27", TODAY)).toBe("expired");
    expect(expiryState("2026-12-28", TODAY)).toBe("urgent");
    expect(expiryState("2027-01-04", TODAY)).toBe("urgent");
    expect(expiryState("2027-01-05", TODAY)).toBe("soon");
    expect(expiryState("2027-01-27", TODAY)).toBe("soon");
    expect(expiryState("2027-01-28", TODAY)).toBe("ok");
    expect(expiryState("", TODAY)).toBe("none");
    expect(docLabel("vehicle", "fitness")).toBe("Certificate of fitness");
    expect(docLabel("driver", "badge")).toBe("Taxi / PSV badge");
  });

  it("warns once at 30 days, once at 7 and once when expired, and again for a new date", () => {
    const doc = { expiry_date: "2027-01-20" };
    expect(warningDue(doc, TODAY)).toBe("30");
    expect(warningDue({ ...doc, alert_stage: "30", alert_for: "2027-01-20" }, TODAY)).toBe("");
    expect(warningDue({ ...doc, alert_stage: "30", alert_for: "2027-01-20" }, "2027-01-14")).toBe("7");
    expect(warningDue({ ...doc, alert_stage: "7", alert_for: "2027-01-20" }, "2027-01-21")).toBe("expired");
    expect(warningDue({ ...doc, alert_stage: "expired", alert_for: "2027-01-20" }, "2027-02-01")).toBe("");
    // Renewed: a new date starts the warnings again.
    expect(warningDue({ expiry_date: "2027-01-25", alert_stage: "expired", alert_for: "2026-12-20" }, TODAY)).toBe("30");
    // Found late: straight to the worst stage, not every stage in turn.
    expect(warningDue({ expiry_date: "2026-12-01" }, TODAY)).toBe("expired");
    expect(warningDue({ expiry_date: "2028-01-01" }, TODAY)).toBe("");
  });

  it("tells a driver in plain words", () => {
    expect(paperWarningText({ who: "bus", label: "Insurance", state: "expired", expiry_date: "2027-01-03" })).toBe("Bus insurance expired 3 Jan");
    expect(paperWarningText({ who: "driver", label: "Driver's licence", state: "urgent", expiry_date: "2027-01-02" })).toBe("Your driver's licence expires 2 Jan");
  });
});

describe("the morning email", () => {
  const setup = () => {
    const sdk = mock("admin");
    sdk.tables.DriverDocument = [
      { id: "d1", driver_id: "drv", driver_name: "Dana Pierre", company_id: "a", kind: "license", expiry_date: "2027-01-02" },
      { id: "d2", driver_id: "drv", driver_name: "Dana Pierre", company_id: "a", kind: "insurance", expiry_date: "2028-06-01" },
    ];
    sdk.tables.VehicleDocument = [
      { id: "v1", vehicle_id: "bus-a", vehicle_name: "Bus A", company_id: "a", kind: "fitness", expiry_date: "2026-12-20" },
      { id: "v2", vehicle_id: "bus-a", vehicle_name: "Bus A", company_id: "a", kind: "insurance", expiry_date: "2027-01-20" },
    ];
    return sdk;
  };
  it("lists what has expired or ends soon, to the admins, once per stage", async () => {
    const sdk = setup();
    const r = await remindExpiringDocuments(sdk, AT);
    expect(r.due).toBe(3);
    expect(r.sent).toBeGreaterThan(0);
    const email = sdk.emails.at(-1);
    expect(email.subject).toBe("1 document expired, 2 ending soon");
    expect(email.body).toContain("Bus A · Certificate of fitness");
    expect(email.body).toContain("Dana Pierre · Driver&#39;s licence");
    expect(email.body).not.toContain("2028-06-01");
    expect(sdk.tables.VehicleDocument.find((d) => d.id === "v1")).toMatchObject({ alert_stage: "expired", alert_for: "2026-12-20" });
    expect(sdk.tables.DriverDocument.find((d) => d.id === "d1")).toMatchObject({ alert_stage: "7", alert_for: "2027-01-02" });
    const before = sdk.emails.length;
    expect((await remindExpiringDocuments(sdk, AT)).due).toBe(0);
    expect(sdk.emails.length).toBe(before);
  });
});

describe("starting a shift", () => {
  it("names the bus's and the driver's papers that have expired or end within 7 days", async () => {
    const sdk = mock("admin");
    sdk.tables.VehicleDocument = [
      { id: "v1", vehicle_id: "bus-a", company_id: "a", kind: "insurance", expiry_date: "2026-12-20" },
      { id: "v2", vehicle_id: "bus-a", company_id: "a", kind: "fitness", expiry_date: "2027-03-01" },
      { id: "v3", vehicle_id: "bus-a", company_id: "b", kind: "road_licence", expiry_date: "2026-12-01" }, // another company's record
    ];
    sdk.tables.DriverDocument = [{ id: "d1", driver_id: "drv", company_id: "a", kind: "license", expiry_date: "2027-01-01" }];
    const warnings = await shiftPaperWarnings(sdk.asServiceRole.entities, { vehicle: { id: "bus-a", company_id: "a", driver_id: "drv" } }, TODAY);
    expect(warnings).toEqual([
      { who: "bus", label: "Insurance", state: "expired", expiry_date: "2026-12-20" },
      { who: "driver", label: "Driver's licence", state: "urgent", expiry_date: "2027-01-01" },
    ]);
  });
});
