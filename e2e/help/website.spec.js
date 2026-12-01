import { test, expect } from "@playwright/test";
import { shot, mapbox } from "./shots.js";

// Website customer videos: requesting a ride on mcsweenstransport.com (seen
// under /site here), and the private tracking link. Made-up guest: Ana Joseph.
test.use({ viewport: { width: 390, height: 844 } });

async function site(page) {
  await page.route("**/api/**", (r) => {
    const url = r.request().url();
    if (url.includes("/functions/v1/appSupport")) return r.fulfill({ json: { whatsapp_number: "14734066279" } });
    if (url.includes("/functions/v1/bookingRequest")) return r.fulfill({ json: { ok: true, id: "req1" } });
    return r.fulfill({ json: { id: "test-app", public_settings: { authentication_required: false } } });
  });
}

test("website-booking", async ({ page }) => {
  await site(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/site");
  const request = page.getByRole("link", { name: "Request airport pickup" });
  await request.scrollIntoViewIfNeeded();
  await shot(page, "website-booking", "01", [request], { settle: 1500 });
  await request.click();
  await expect(page).toHaveURL(/\/site\/book/);
  await shot(page, "website-booking", "02", [page.getByRole("radio", { name: /Airport pickup/ })], { settle: 1200 });
  // The ride's day and time, with the form's own picker: three days on, 2:30 pm.
  const dayLabel = await page.evaluate(() => new Date(Date.now() - 4 * 3600_000 + 3 * 86400_000)
    .toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }));
  const time = page.getByRole("group", { name: /Landing time|Pickup time/ });
  await time.getByRole("button", { name: dayLabel, exact: true }).click();
  await time.getByLabel("Hour").selectOption("2");
  await time.getByLabel("Minutes").selectOption("30");
  await time.getByRole("button", { name: "PM", exact: true }).click();
  const flight = page.getByLabel(/Flight/);
  if (await flight.count()) await flight.first().fill("BW 431");
  const from = page.getByLabel("Pick up from");
  if (await from.isEditable().catch(() => false) && !(await from.inputValue())) await from.fill("Maurice Bishop International Airport");
  await page.getByLabel("Going to").fill("Spice Island Beach Resort");
  await page.getByLabel("Passengers").fill("2");
  await time.scrollIntoViewIfNeeded();
  await shot(page, "website-booking", "03", [time, page.getByLabel("Going to")]);
  await page.getByLabel("Your name").fill("Ana Joseph");
  await page.getByLabel("Phone or WhatsApp").fill("+1 473 555 0101");
  await page.getByLabel("Email").fill("ana@example.com");
  const send = page.getByRole("button", { name: "Send request" });
  await page.getByLabel("Your name").scrollIntoViewIfNeeded();
  await shot(page, "website-booking", "04", [page.getByLabel("Your name"), page.getByLabel("Email")]);
  await send.scrollIntoViewIfNeeded();
  await shot(page, "website-booking", "05", [send]);
  await send.click();
  await expect(page.getByRole("heading", { level: 1, name: "Request sent" })).toBeVisible();
  await shot(page, "website-booking", "06", [page.getByRole("heading", { level: 1, name: "Request sent" })]);
});

test("website-tracking", async ({ page }) => {
  const pickup = { lat: 12.004, lng: -61.786 }, hotel = { lat: 12.03, lng: -61.76 };
  const base = { pickup: "Maurice Bishop International Airport", dropoff: "Spice Island Beach Resort", scheduled_time: new Date(Date.now() + 15 * 60_000).toISOString(),
    vehicle_name: "Bus 1", plate_number: "PA 101", pickup_confirmed: false, dropoff_confirmed: false };
  const at = (lat, lng) => ({ lat, lng, updated_at: new Date().toISOString() });
  const views = {
    coming: { ...base, status: "on_the_way", stage: "to_pickup", location: at(12.021, -61.772), location_status: "live", eta: { to: "pickup", ...pickup } },
    pickup: { ...base, status: "on_the_way", stage: "at_pickup", location: at(12.0045, -61.7855), location_status: "live", eta: null },
    riding: { ...base, status: "on_the_way", stage: "to_dropoff", pickup_confirmed: true, location: at(12.012, -61.776), location_status: "live", eta: { to: "dropoff", ...hotel } },
  };
  let now = views.coming;
  await page.route("**/api/**", (r) => {
    if (r.request().url().includes("/functions/v1/visitorTracking")) return r.fulfill({ json: now });
    return r.fulfill({ json: { id: "test-app", public_settings: { authentication_required: false } } });
  });
  await mapbox(page, { driveSecs: 720, coords: [[-61.772, 12.021], [-61.786, 12.004]] });
  await page.goto("/track#trip=" + "c".repeat(64));
  const minutes = page.getByText(/minutes away|minute away/);
  await expect(minutes).toBeVisible();
  await shot(page, "website-tracking", "01", [minutes], { settle: 3500 });
  now = views.pickup;
  await page.reload();
  await expect(page.getByText("Your ride is at your pickup")).toBeVisible();
  await shot(page, "website-tracking", "02", [page.getByText("Your ride is at your pickup")], { settle: 3000 });
  now = views.riding;
  await mapbox(page, { driveSecs: 540, coords: [[-61.776, 12.012], [-61.76, 12.03]] });
  await page.reload();
  await expect(page.getByText("On the way to your drop-off")).toBeVisible();
  await shot(page, "website-tracking", "03", [page.getByText(/minutes away/)], { settle: 3000 });
});
