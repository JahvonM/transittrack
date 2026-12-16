import { test, expect } from "@playwright/test";
import { fleetData, mockFleet } from "../helpers/fleetFixture.js";
import { shot, realMaps, mapbox, center } from "./shots.js";

// Passenger (hotel staff) videos: Rita Rider on Bus 1, Coastal route, all
// made up (e2e/helpers/fleetFixture.js).
test.use({ viewport: { width: 390, height: 844 } });
const tab = (page, name) => page.getByRole("button", { name, exact: true });
const hero = (page) => page.getByRole("region", { name: "Your next bus" });

async function rita(page, data = fleetData()) {
  await mockFleet(page, { role: "staff", data });
  await realMaps(page);
  await mapbox(page);
  await page.route("**/functions/v1/generateOneTimeCode", (r) => r.fulfill({ json: { qr_token: "a1b2c3d4".repeat(8), has_code: true } }));
  await page.route("**/functions/v1/passengerAccount", (r) => {
    const body = r.request().postDataJSON() || {};
    if (body.action === "today" || body.action === "rides") return r.fulfill({ json: { events: data.today || [] } });
    return r.fulfill({ json: { card: { issued: true, active: true, status: "Active" }, history: [] } });
  });
  return data;
}

test("passenger-pickup", async ({ page }) => {
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = (ok) => ok({ coords: { latitude: 12.021, longitude: -61.7555, accuracy: 5 } }); });
  await rita(page);
  await page.route("https://api.mapbox.com/**", (r) => {
    const url = r.request().url();
    if (url.includes("/walking/")) {
      const [from, to] = decodeURIComponent(url.split("/walking/")[1].split("?")[0]).split(";").map((p) => p.split(",").map(Number));
      const dist = Math.round(Math.hypot((to[1] - from[1]) * 111000, (to[0] - from[0]) * 108000));
      return r.fulfill({ json: { routes: [{ distance: dist, duration: dist / 1.3, geometry: { coordinates: [from, to] }, legs: [{ steps: [{ mode: "walking", maneuver: { instruction: "Walk to the main road" } }] }] }], waypoints: [{ location: from }, { location: to }] } });
    }
    return r.fallback();
  });
  await page.goto("/staff");
  await expect(hero(page)).toBeVisible();
  const pickup = page.getByRole("region", { name: "Pickup and drop-off" });
  await center(pickup.getByRole("button", { name: "Change" }));
  await shot(page, "passenger-pickup", "01", [pickup.getByRole("button", { name: "Change" })]);
  await pickup.getByRole("button", { name: "Change" }).click();
  const dialog = page.getByRole("dialog");
  await shot(page, "passenger-pickup", "02", [dialog.getByRole("button", { name: "Use my location", exact: true })]);
  await dialog.getByRole("button", { name: "Use my location", exact: true }).click();
  const spots = dialog.getByRole("region", { name: "Nearby pickup spots" }).getByRole("button");
  await expect(spots.nth(1)).toBeVisible();
  await page.waitForTimeout(1500);
  await center(spots.nth(1));
  await shot(page, "passenger-pickup", "03", [spots.nth(1)]);
  await spots.nth(1).click();
  await shot(page, "passenger-pickup", "04", [dialog.getByRole("button", { name: "Review this pickup", exact: true })], { settle: 1200 });
  await dialog.getByRole("button", { name: "Review this pickup", exact: true }).click();
  await page.waitForTimeout(1200);
  await center(dialog.getByRole("button", { name: "Use this pickup" }));
  await shot(page, "passenger-pickup", "05", [dialog.getByRole("button", { name: "Use this pickup" })], { settle: 1500 });
  await dialog.getByRole("button", { name: "Use this pickup" }).click();
  await expect(dialog).toHaveCount(0, { timeout: 10000 });
  await pickup.scrollIntoViewIfNeeded();
  await shot(page, "passenger-pickup", "06", [pickup]);
});

test("passenger-boarding", async ({ page }) => {
  await rita(page);
  await page.goto("/staff");
  await expect(hero(page)).toBeVisible();
  await shot(page, "passenger-boarding", "01", [tab(page, "My pass")]);
  await tab(page, "My pass").click();
  const qr = page.getByRole("img", { name: /boarding QR/i });
  await expect(qr).toBeVisible();
  await shot(page, "passenger-boarding", "02", [page.getByText("Rita Rider").first()]);
  await qr.scrollIntoViewIfNeeded();
  await shot(page, "passenger-boarding", "03", [qr]);
  const ble = page.getByText(/board by Bluetooth/i).first();
  if (await ble.count()) { await center(ble); await shot(page, "passenger-boarding", "04", [ble]); }
});

// The bus validator's side: a card tap, then the welcome.
test("passenger-boarding-validator", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const TOKEN = "a".repeat(64);
  const device = { device_id: "tab-1", paired: true, status: "active", kiosk_type: "bus_boarding", company_id: "a", company_name: "Grenada Transport Co.", vehicle_id: "bus-a", vehicle_name: "Bus 1",
    context: { vehicle: { id: "bus-a", name: "Bus 1", capacity: 25, current_lat: 12.05, current_lng: -61.75 }, route: { stops: [{ name: "Grand Anse", lat: 12.01, lng: -61.77 }] }, ads: [], occupancy: 4, today_count: 9 } };
  await page.addInitScript((TOKEN) => { localStorage.setItem("tt_kiosk_device_id", "tab-1"); localStorage.setItem(`tt_device_token_tab-1`, TOKEN); }, TOKEN);
  await page.route("https://api.mapbox.com/**", (r) => r.fulfill({ status: 404, body: "" }));
  await page.route("**/api.open-meteo.com/**", (r) => r.fulfill({ json: { current: { temperature_2m: 29, weather_code: 1 } } }));
  await page.route("**/api/**", (route) => {
    const url = route.request().url();
    let body = {};
    try { body = route.request().postDataJSON() || {}; } catch { /* none */ }
    if (url.includes("/functions/v1/kioskHeartbeat")) return route.fulfill({ json: device });
    if (url.includes("/functions/v1/kioskCheckIn")) {
      if (body.action === "lookup_tag") return route.fulfill({ json: { staff: { id: "u-pass", full_name: "Rita Rider", photo_url: "" }, next_status: "boarded", verification_grant: "b".repeat(64), automatic: true } });
      if (body.action === "check_in") return route.fulfill({ json: { record: { staff_name: "Rita Rider", status: body.status }, occupancy: 5, today_count: 10 } });
      return route.fulfill({ json: { staff: [] } });
    }
    return route.fulfill({ json: { id: "test-app", public_settings: { authentication_required: false } } });
  });
  await page.goto("/kiosk");
  await expect(page.getByText("Slide to enter a code", { exact: true })).toBeVisible();
  await shot(page, "passenger-boarding", "05", [], { settle: 1500 });
  await page.evaluate(() => { localStorage.setItem("tt_badge_reader", "1"); window.dispatchEvent(new CustomEvent("tt-badge", { detail: "04FFEE123456" })); });
  await expect(page.getByText(/Welcome aboard, Rita!/)).toBeVisible();
  await shot(page, "passenger-boarding", "06", [page.getByText(/Welcome aboard, Rita!/)], { settle: 300 });
});

test("passenger-tracking", async ({ page }) => {
  const data = fleetData();
  await rita(page, data);
  await page.goto("/staff");
  await expect(hero(page)).toBeVisible();
  await shot(page, "passenger-tracking", "01", [hero(page)], { settle: 1500 });
  await tab(page, "Home").click();
  await page.getByRole("link", { name: "View journey", exact: true }).click();
  await page.getByRole("button", { name: "View live map", exact: true }).click();
  const map = page.getByLabel("Live journey map");
  await expect(map).toBeVisible();
  await map.scrollIntoViewIfNeeded();
  await shot(page, "passenger-tracking", "02", [map], { settle: 3500 });
  // The bus nearly at Grand Anse, Rita's pickup.
  Object.assign(data.vehicles[0], { current_lat: 12.0112, current_lng: -61.7688, last_location_update: new Date().toISOString() });
  await page.goto("/staff");
  await expect(hero(page)).toBeVisible();
  await shot(page, "passenger-tracking", "03", [hero(page)], { settle: 2500 });
  const alerts = page.getByText("Pickup alerts", { exact: true }).first();
  if (await alerts.count()) { await center(alerts); await shot(page, "passenger-tracking", "04", [alerts]); }
});

test("passenger-help", async ({ page }) => {
  await rita(page);
  await page.goto("/help");
  await expect(page.getByRole("heading", { name: "Help", exact: true })).toBeVisible();
  const missed = page.getByRole("button", { name: /^Missed pickup/ });
  await shot(page, "passenger-help", "01", [missed]);
  await missed.click();
  const form = page.getByRole("region", { name: "Missed pickup" });
  await form.getByLabel("What happened").fill("The bus left before I got to the stop at Grand Anse.");
  await form.scrollIntoViewIfNeeded();
  await shot(page, "passenger-help", "02", [form.getByRole("button", { name: "Send request" })]);
  await form.getByRole("button", { name: "Send request" }).click();
  const ref = page.getByText(/Reference TT-TEST/).first();
  await expect(ref).toBeVisible();
  await shot(page, "passenger-help", "03", [ref]);
  await page.keyboard.press("Escape");
  await page.goto("/help");
  const team = page.getByText("Message your bus team", { exact: true }).first();
  await center(team);
  await shot(page, "passenger-help", "04", [team]);
  await team.click();
  await shot(page, "passenger-help", "05", [page.getByText("Running 5 minutes late")], { settle: 1500 });
});
