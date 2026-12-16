import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { shot, realMaps, center } from "./shots.js";

// Driver videos on the bus tablet (landscape): unlock with the PIN, start the
// shift, then the stops and directions. Made up: Kevin on Bus 1, Coastal route.
test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 });

const kiosk = { id: "driver-test", kiosk_type: "driver", vehicle_id: "bus-a", company_id: "company-a", company_name: "Grenada Transport Co.", status: "active", paired: true };
const ROAD = [{ lat: 12.05, lng: -61.75 }, { lat: 12.02, lng: -61.76 }, { lat: 12.0, lng: -61.78 }];
const onFirstLeg = (t) => ({ lat: 12.05 - 0.03 * t, lng: -61.75 - 0.01 * t });
const route = { id: "route-a", name: "Coastal", path: ROAD, path_via: [ROAD[0], onFirstLeg(0.1), ROAD[1], ROAD[2]], stops: [
  { name: "St. George's", lat: 12.05, lng: -61.75, order: 0 }, { name: "True Blue", lat: 12.02, lng: -61.76, order: 1 }, { name: "Grand Anse", lat: 12.0, lng: -61.78, order: 2 }] };
const roadStops = { stops: [
  { key: "fixed:St. George's", name: "St. George's", ...ROAD[0], along: 0, fixed: true, riders: [] },
  { key: "pickup:user:cara", name: "Pickup 1", ...onFirstLeg(0.2), along: 698, fixed: false, riders: [{ ref: "cara", name: "Cara Diaz", moved_m: 0 }] },
  { key: "pickup:user:ann", name: "Pickup 2", ...onFirstLeg(0.5), along: 1745, fixed: false, riders: [{ ref: "ann", name: "Ann Lee", moved_m: 0 }, { ref: "ben", name: "Ben Cole", moved_m: 66 }] },
  { key: "fixed:True Blue", name: "True Blue", ...ROAD[1], along: 3491, fixed: true, riders: [] },
  { key: "fixed:Grand Anse", name: "Grand Anse", ...ROAD[2], along: 6560, fixed: true, riders: [] },
], off_road: [] };
const staff = [{ id: "ann", full_name: "Ann Lee" }, { id: "ben", full_name: "Ben Cole" }, { id: "cara", full_name: "Cara Diaz" }];
const vehicle = { id: "bus-a", name: "Bus 1", plate_number: "PA 101", company_id: "company-a", capacity: 25, status: "idle", route_id: "route-a", tracking_active: false };

async function tablet(page, context, { bus = onFirstLeg(0.02) } = {}) {
  const live = { vehicle: { ...vehicle, current_lat: bus.lat, current_lng: bus.lng, last_location_update: new Date().toISOString() }, driver_name: "Kevin Thomas", has_driver_pin: true,
    occupancy: 0, check_ins: [], broadcasts: [], group_messages: [], trips: [], inspection_templates: [], recent_inspections: [], open_shift: null,
    emergency_contacts: { boss_phone: "", secretary_phone: "" }, staff, route, road_stops: roadStops, company_name: "Grenada Transport Co." };
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: bus.lat, longitude: bus.lng, accuracy: 5 });
  await page.route("**/api/**", (r) => {
    const url = r.request().url();
    let body = {};
    try { body = r.request().postDataJSON() || {}; } catch { /* none */ }
    if (url.includes("/functions/v1/kioskHeartbeat")) return r.fulfill({ json: kiosk });
    if (url.includes("/functions/v1/appSupport")) return r.fulfill({ json: { whatsapp_number: "14734066279" } });
    if (url.includes("/functions/v1/driverSession")) {
      if (body.action === "verify_pin") return r.fulfill({ json: { ok: true, driver_grant: "a".repeat(64) } });
      if (/shift/.test(body.action || "")) {
        live.open_shift = body.action.includes("end") ? null : { id: "sh-1", started_at: new Date().toISOString(), driver_name: "Kevin Thomas" };
        return r.fulfill({ json: { ok: true, shift: live.open_shift, open_shift: live.open_shift } });
      }
      return r.fulfill({ json: live });
    }
    if (url.includes("/entities/")) return r.fulfill({ status: 403, json: {} });
    return r.fulfill({ json: { id: "test-app", public_settings: { authentication_required: false } } });
  });
  const fixture = JSON.parse(readFileSync("src/lib/__tests__/fixtures/route-short.json", "utf8"));
  await page.route("https://api.mapbox.com/**", (r) => r.request().url().includes("/directions/") ? r.fulfill({ json: fixture }) : r.continue());
  await page.addInitScript(() => { localStorage.setItem("tt_driver_device_id", "driver-test"); localStorage.setItem("tt-map-engine", "basic"); });
  await realMaps(page);
  return live;
}

test("driver-shift", async ({ page, context }) => {
  await tablet(page, context);
  await page.goto("/driver/track");
  const pin = page.locator("input[type=password]");
  await expect(pin).toBeVisible();
  await shot(page, "driver-shift", "01", [pin], { settle: 1200 });
  await pin.fill("1234");
  await shot(page, "driver-shift", "02", [page.getByRole("button", { name: "Unlock", exact: true })]);
  await page.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(page.getByRole("button", { name: /Start shift/ }).first()).toBeVisible({ timeout: 20000 });
  await shot(page, "driver-shift", "03", [page.getByRole("button", { name: /Start shift/ })], { settle: 2500 });
  await page.getByRole("button", { name: /Start shift/ }).first().click();
  const confirm = page.getByRole("button", { name: /^(Start shift|Start|Yes)/ }).last();
  if (await page.getByRole("dialog").count()) { await shot(page, "driver-shift", "04", [confirm]); await confirm.click(); }
  await shot(page, "driver-shift", "05", [page.getByRole("button", { name: /End shift|On shift/ })], { settle: 2500 });
});

test("driver-pickups", async ({ page, context }) => {
  await tablet(page, context);
  await page.goto("/driver/track");
  await page.locator("input[type=password]").fill("1234");
  await page.getByRole("button", { name: "Unlock", exact: true }).click();
  const navigate = page.getByRole("button", { name: "Navigate", exact: true });
  await expect(navigate).toBeVisible({ timeout: 20000 });
  await shot(page, "driver-pickups", "01", [page.getByText(/next pickup/i).first()], { settle: 3000 });
  const nav = page.getByRole("navigation", { name: "Driver sections" });
  await nav.getByRole("button", { name: "Bus stops", exact: true }).click();
  await expect(page.getByText("Ann Lee").first()).toBeVisible();
  await center(page.getByText("Ann Lee"));
  await shot(page, "driver-pickups", "02", [page.getByText("Ann Lee").first(), page.getByText("Ben Cole").first()], { settle: 1500 });
  await nav.getByRole("button", { name: "Drive", exact: true }).click();
  await expect(navigate).toBeVisible();
  await shot(page, "driver-pickups", "03", [navigate], { settle: 1500 });
  await navigate.click();
  await shot(page, "driver-pickups", "04", [], { settle: 4000 });
});
