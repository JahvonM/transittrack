import { test, expect } from "@playwright/test";
import { fleetData, mockFleet } from "./helpers/fleetFixture.js";

// Admin → Vehicles & drivers → Documents: drivers' and buses' papers by expiry
// date, the ones to renew first (shared/documentExpiry.ts).
const SHOTS = process.env.TT_SHOT_DIR || "";
const day = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString("en-CA", { timeZone: "America/Grenada" });

function withPapers() {
  const data = fleetData();
  data.tables.Driver = data.tables.Driver || data.drivers || [];
  data.tables.DriverDocument = [
    { id: "dd-1", driver_id: "drv-1", driver_name: "Kevin Thomas", company_id: "a", kind: "license", document_number: "GD-55102", expiry_date: day(5), file_uri: "storage://private/x.jpg" },
    { id: "dd-2", driver_id: "drv-1", driver_name: "Kevin Thomas", company_id: "a", kind: "insurance", expiry_date: day(400) },
  ];
  data.tables.VehicleDocument = [
    { id: "vd-1", vehicle_id: "bus-a", vehicle_name: "Bus 1", company_id: "a", kind: "insurance", document_number: "POL-8812", expiry_date: day(-3) },
    { id: "vd-2", vehicle_id: "bus-a", vehicle_name: "Bus 1", company_id: "a", kind: "fitness", expiry_date: day(20) },
  ];
  return data;
}

test("the Documents page lists papers to renew first, and opens a bus's papers", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const { calls } = await mockFleet(page, { data: withPapers() });
  await page.goto("/admin/documents");
  const glance = page.getByRole("region", { name: "Documents at a glance" });
  await expect(glance).toContainText("Expired");
  const list = page.getByRole("list", { name: "Documents" });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(list.getByRole("listitem").first()).toContainText("Bus 1 · Insurance");
  await expect(list.getByRole("listitem").first()).toContainText("3 days ago");
  await expect(list.getByRole("listitem").nth(1)).toContainText("Kevin Thomas · Driver's licence");
  await expect(list.getByRole("listitem").nth(1)).toContainText("in 5 days");
  await expect(list.getByRole("listitem").nth(2)).toContainText("Bus 1 · Certificate of fitness");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/documents.png`, fullPage: true });
  // Missing papers have their own list.
  await page.getByRole("button", { name: /^Missing/ }).click();
  await expect(list).toContainText("Ana Joseph · Driver's licence");
  await expect(list).toContainText("Bus 2 · Vehicle licence");
  // Open the bus: its four papers, and a new date is saved.
  await page.getByRole("button", { name: /^To renew/ }).click();
  await list.getByRole("listitem").first().getByRole("button", { name: "Open" }).click();
  const dialog = page.getByRole("dialog", { name: "Bus 1 · documents" });
  await expect(dialog.getByRole("heading", { name: "Hire permit" })).toBeVisible();
  const insurance = dialog.locator("section").filter({ has: page.getByRole("heading", { name: "Insurance" }) });
  await insurance.getByLabel("Expiry date").fill(day(365));
  await insurance.getByRole("button", { name: "Save details" }).click();
  await expect.poll(() => calls.find((c) => c.fn === "entityAccess" && c.body?.entity === "VehicleDocument" && c.body.operation === "update")?.body).toMatchObject({ id: "vd-1", data: { vehicle_id: "bus-a", kind: "insurance", expiry_date: day(365) } });
});

test("a bus card shows when its papers have expired", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockFleet(page, { data: withPapers() });
  await page.goto("/admin/vehicles");
  await expect(page.getByRole("button", { name: "Documents for Bus 1" })).toHaveText("1 expired");
  await expect(page.getByRole("button", { name: "Documents for Bus 2" })).toHaveText("Documents");
  await page.getByRole("button", { name: "Documents for Bus 2" }).click();
  await expect(page.getByRole("dialog", { name: "Bus 2 · documents" }).getByRole("heading", { name: "Certificate of fitness" })).toBeVisible();
});
