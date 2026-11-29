import { test, expect } from "@playwright/test";
import { fleetData, mockFleet } from "../helpers/fleetFixture.js";
import { shot, realMaps } from "./shots.js";

// Office videos in Admin, with the made-up fleet (Grenada Transport Co.).
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });

test("office-passenger-card", async ({ page }) => {
  const data = fleetData();
  await mockFleet(page, { role: "admin", data });
  const people = [{ key: "user:u-pass", source: "user", id: "u-pass", type: "staff", name: "Rita Rider", email: "rita@test.local", company_id: "a", company_name: data.company.name, vehicle_id: "bus-a", assigned_vehicle: "Bus 1", registered: true, status: "Active" }];
  await page.route("**/functions/v1/nfcCards", (r) => {
    const body = r.request().postDataJSON() || {};
    if (body.action === "add_holder") {
      const p = { key: "contact:new-1", source: "contact", id: "new-1", type: "staff", name: body.full_name || "Maria Joseph", company_id: "a", company_name: data.company.name, vehicle_id: body.vehicle_id || "bus-a", assigned_vehicle: "Bus 1", registered: false, status: "Active" };
      people.unshift(p);
      return r.fulfill({ json: { ok: true, person: p } });
    }
    return r.fulfill({ json: { people, cards: [], vehicles: data.vehicles.map((v) => ({ id: v.id, name: v.name, company_id: "a" })), companies: [{ id: "a", name: data.company.name }] } });
  });
  await page.goto("/admin/directory");
  const add = page.getByRole("button", { name: "Add passenger with a bus" });
  await expect(add).toBeVisible({ timeout: 20000 });
  await add.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await shot(page, "office-passenger-card", "01", [add], { settle: 1500 });
  await add.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Full name").fill("Maria Joseph");
  const company = dialog.getByRole("combobox", { name: "Company" });
  if (await company.count()) { await company.click(); await page.getByRole("option", { name: data.company.name }).click(); }
  const bus = dialog.getByRole("combobox", { name: "Bus" });
  if (await bus.count()) { await bus.click(); await page.getByRole("option", { name: /Bus 1/ }).first().click(); }
  await shot(page, "office-passenger-card", "02", [dialog.getByRole("button", { name: "Add passenger" })]);
  await dialog.getByRole("button", { name: "Add passenger" }).click();
  await page.waitForTimeout(1500);
  const open = page.getByRole("button", { name: /^Open Maria Joseph|^Open Rita Rider/ }).first();
  await expect(open).toBeVisible();
  await shot(page, "office-passenger-card", "03", [open]);
  await open.click();
  const program = page.getByRole("button", { name: "Program card", exact: true });
  await expect(program).toBeVisible();
  await shot(page, "office-passenger-card", "04", [program], { settle: 1200 });
});

test("office-tracking-link", async ({ page }) => {
  const data = fleetData();
  await mockFleet(page, { role: "admin", data });
  await realMaps(page);
  await page.route("**/functions/v1/visitorTracking", (r) => r.fulfill({ json: { url: "https://app.mcsweenstransport.com/track#trip=" + "c".repeat(64), expires_at: new Date(Date.now() + 86_400_000).toISOString() } }));
  await page.goto("/admin/trips");
  const job = page.getByText("Mr and Mrs Lee").first();
  await expect(job).toBeVisible({ timeout: 20000 });
  await shot(page, "office-tracking-link", "01", [job], { settle: 1500 });
  await job.click();
  const copy = page.getByRole("button", { name: "Copy tracking link" });
  await expect(copy).toBeVisible();
  await copy.scrollIntoViewIfNeeded();
  await shot(page, "office-tracking-link", "02", [copy]);
  await copy.click();
  const link = page.getByRole("textbox", { name: "Private tracking link" });
  await expect(link).toBeVisible();
  await shot(page, "office-tracking-link", "03", [link], { settle: 1000 });
});

test("office-tablet-update", async ({ page }) => {
  let releaseAsked = false;
  const device = { id: "tablet-bus1", label: "Bus 1 driver tablet", company_id: "a", kiosk_type: "driver", vehicle_id: "bus-a", vehicle_name: "Bus 1", status: "active", paired: true, last_seen: new Date().toISOString(),
    helper_health: { reported_at: new Date().toISOString(), support_available: false, management_available: true, management_owner: true, management_locked: true, native_app_package: "com.transittrack.app", native_app_version: "2.2", native_app_code: 13, native_update_available: true } };
  await page.addInitScript(() => localStorage.setItem("sb-localhost-auth-token", JSON.stringify({ access_token: "isolated-test-session", refresh_token: "test-refresh-token", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user: { id: "test-user" } })));
  await page.route("https://api.mapbox.com/**", (r) => r.fulfill({ status: 404, body: "" }));
  await page.route("**/api/**", (r) => {
    const url = r.request().url(), b = r.request().postDataJSON() || {};
    if (url.includes("/functions/v1/tabletSupport")) return r.fulfill({ json: { enabled: false } });
    if (url.includes("/functions/v1/tabletControl")) {
      if (b.operation === "release") { releaseAsked = true; return r.fulfill({ json: { release: { id: "kiosk-build-14", version_name: "2.3", version_code: 14 } } }); }
      device.control_status = { id: "a".repeat(32), action: b.action, state: "waiting", requested_at: new Date().toISOString(), expires_at: new Date(Date.now() + 900000).toISOString() };
      return r.fulfill({ json: { ok: true, status: device.control_status } });
    }
    if (url.includes("/functions/v1/entityAccess")) {
      if (b.entity === "User") return r.fulfill({ json: { result: { id: "admin", role: "admin", full_name: "Office Admin" } } });
      if (b.entity === "AdminBootstrap") return r.fulfill({ json: { result: { datasets: Object.fromEntries((b.datasets || []).map((key) => [key, key === "kiosks" ? [device] : []])), errors: {} } } });
      if (b.entity === "KioskDevice") return r.fulfill({ json: { result: [device] } });
      return r.fulfill({ json: { result: [] } });
    }
    return r.fulfill({ json: { id: "test-app", public_settings: { authentication_required: false } } });
  });
  await page.goto("/admin/kiosks");
  const controls = page.getByRole("button", { name: "Tablet controls", exact: true });
  await expect(controls).toBeVisible({ timeout: 20000 });
  await shot(page, "office-tablet-update", "01", [controls], { settle: 1500 });
  await controls.click();
  const check = page.getByRole("button", { name: "Check native update", exact: true });
  await check.scrollIntoViewIfNeeded();
  await shot(page, "office-tablet-update", "02", [check]);
  await check.click();
  const request = page.getByRole("button", { name: "Request native update", exact: true });
  await expect(request).toBeVisible();
  await shot(page, "office-tablet-update", "03", [page.getByText(/Available: 2\.3/), request]);
  await request.click();
  await shot(page, "office-tablet-update", "04", [page.getByText(/Update requested/)], { settle: 1500 });
  expect(releaseAsked).toBe(true);
});
