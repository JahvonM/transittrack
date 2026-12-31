import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { mockFleet } from "./helpers/fleetFixture.js";

// Office displays (/display, /display/pair) in a browser, against a fake
// officeDisplay server. Simulated: no real TV, monitor or tablet camera.
// Screenshots go to SHOTS (docs/office-displays uses them).

const SHOTS = process.env.SHOTS || "";
const TOKEN = "d".repeat(64);
test.use({ timezoneId: "America/Grenada", locale: "en-US" });

function displayServer(overrides = {}) {
  const state = {
    approved: false, blanked: false, ended: false, failing: false, layout: "fleet", rotate: false, rotate_layouts: [],
    theme: "dark", text_size: "large", density: "comfortable", cameras: [], camera_choices: 2, calls: [], bodies: [], ...overrides,
  };
  const feed = () => {
    const now = Date.now(), at = (ms) => new Date(now + ms).toISOString(), MIN = 60_000;
    const display = { id: "d1", name: "Office TV", kind: "paired", layout: state.layout, rotate: state.rotate, rotate_layouts: state.rotate_layouts, rotate_seconds: 60,
      theme: state.theme, text_size: state.text_size, density: state.density, blanked: state.blanked, auto_schedule: state.auto_schedule || [], auto_on: state.auto_on !== false, show_weather: state.weather !== false, show_driver_names: true, show_client_names: true, show_guest_names: false, remote_command: state.remote_command || null, message: state.message || null, video: state.video || null };
    const head = { display, access_until: at(30 * 86_400_000), generated_at: at(0), next_feed_ms: 15_000, blanked: state.blanked || !!state.asleep, ...(state.asleep ? { asleep: state.asleep } : {}) };
    if (state.blanked || state.asleep) return head;
    return {
      ...head, unavailable: [],
      companies: [{ id: "a", name: "Mc Sween's Transport", logo_url: "" }],
      vehicles: [
        { id: "v1", name: "Bus 1", plate_number: "HB 211", company_id: "a", type: "bus", status: "on_trip", in_service: true, current_lat: 12.0526, current_lng: -61.7516, last_location_update: at(-20_000), tracking_active: true, driver_name: "Kevin Charles" },
        { id: "v2", name: "Bus 2", plate_number: "HB 305", company_id: "a", type: "bus", status: "idle", in_service: true, current_lat: 12.0221, current_lng: -61.7605, last_location_update: at(-18 * MIN), tracking_active: false, driver_name: "" },
        { id: "v3", name: "Bus 3", plate_number: "HB 412", company_id: "a", type: "bus", status: "emergency", in_service: true, current_lat: 12.0389, current_lng: -61.7402, last_location_update: at(-30_000), tracking_active: true, driver_name: "Marcia Phillip" },
        { id: "v4", name: "Bus 4", plate_number: "HB 518", company_id: "a", type: "bus", status: "offline", in_service: false, current_lat: null, current_lng: null, last_location_update: null, tracking_active: false, driver_name: "" },
        { id: "v5", name: "Bus 5", plate_number: "HB 620", company_id: "a", type: "bus", status: "on_trip", in_service: true, current_lat: 12.0045, current_lng: -61.7862, last_location_update: at(-40_000), tracking_active: true, driver_name: "Andre Mitchell" },
      ],
      tablets: [
        { id: "k1", vehicle_id: "v1", kiosk_type: "bus_boarding", label: "Boarding tablet", paired: true, status: "active", last_seen: at(-MIN), helper_health: { battery: 88, charging: true } },
        { id: "k2", vehicle_id: "v1", kiosk_type: "driver", label: "Driver tablet", paired: true, status: "active", last_seen: at(-MIN), helper_health: { battery: 70, charging: true } },
        { id: "k3", vehicle_id: "v2", kiosk_type: "driver", label: "Driver tablet", paired: true, status: "active", last_seen: at(-50 * MIN), helper_health: { battery: 14, charging: false } },
      ],
      on_board: { v1: 7 },
      shifts: [{ vehicle_id: "v1", started_at: at(-3 * 3_600_000), driver_name: "Kevin Charles" }, { vehicle_id: "v2", started_at: at(-3_600_000), driver_name: "Andre Mitchell" }],
      jobs: [
        { id: "j1", kind: "Airport pickup", status: "scheduled", scheduled_time: at(-25 * MIN), vehicle_id: "v2", vehicle_name: "Bus 2", driver_name: "Andre Mitchell", pickup_name: "Maurice Bishop Airport", dropoff_name: "Spice Island Beach Resort", guests: 4, flight_number: "BW 425", pickup_confirmed: false, dropoff_confirmed: false, client_name: "Spice Island Beach Resort", guest_name: "", past_time_not_started: true },
        { id: "j2", kind: "Transfer", status: "on_the_way", scheduled_time: at(-10 * MIN), vehicle_id: "v1", vehicle_name: "Bus 1", driver_name: "Kevin Charles", pickup_name: "Coyaba Beach Resort", dropoff_name: "St. George's", guests: 12, flight_number: "", pickup_confirmed: true, dropoff_confirmed: false, client_name: "Coyaba", guest_name: "", past_time_not_started: false },
        { id: "j3", kind: "Staff run", status: "arrived", scheduled_time: at(-3 * MIN), vehicle_id: "v5", vehicle_name: "Bus 5", driver_name: "Andre Mitchell", pickup_name: "Grand Anse", dropoff_name: "True Blue", guests: null, flight_number: "", pickup_confirmed: false, dropoff_confirmed: false, client_name: "", guest_name: "", past_time_not_started: false },
        ...[30, 55, 80, 120, 150, 190, 240, 300].map((m, i) => ({ id: `n${i}`, kind: i % 2 ? "Airport drop-off" : "Tour", status: "scheduled", scheduled_time: at(m * MIN), vehicle_id: i % 3 ? "v5" : "", vehicle_name: i % 3 ? "Bus 5" : "", driver_name: "", pickup_name: i % 2 ? "Sandals Grenada" : "Calabash Hotel", dropoff_name: i % 2 ? "Maurice Bishop Airport" : "Grand Etang", guests: 2 + i, flight_number: i % 2 ? "AA 1240" : "", pickup_confirmed: false, dropoff_confirmed: false, client_name: "", guest_name: "", past_time_not_started: false })),
        { id: "j9", kind: "Transfer", status: "completed", scheduled_time: at(-4 * 3_600_000), vehicle_id: "v1", vehicle_name: "Bus 1", pickup_name: "Airport", dropoff_name: "Hotel", past_time_not_started: false },
      ],
      exceptions: [
        { kind: "no_show", label: "Not at pickup", vehicle_id: "v1", vehicle_name: "Bus 1", at: at(-25 * MIN), person: "" },
        { kind: "got_on", label: "Got on (recorded by driver)", vehicle_id: "v5", vehicle_name: "Bus 5", at: at(-50 * MIN), person: "" },
      ],
      maintenance: {
        faults: [
          { id: "f1", vehicle_id: "v3", vehicle_name: "Bus 3", title: "Rear brake light out", severity: "high", status: "open", repair_required: true },
          { id: "f2", vehicle_id: "v2", vehicle_name: "Bus 2", title: "Air conditioning weak", severity: "medium", status: "in_progress", repair_required: false },
          { id: "f3", vehicle_id: "v5", vehicle_name: "Bus 5", title: "Seat belt stiff, row 4", severity: "low", status: "open", repair_required: false },
        ],
        due: [{ id: "m1", vehicle_id: "v4", vehicle_name: "Bus 4", service_type: "Oil and filter change", status: "overdue", last_service_date: at(-120 * 86_400_000) }, { id: "m2", vehicle_id: "v1", vehicle_name: "Bus 1", service_type: "Tyre rotation", status: "due", last_service_date: at(-90 * 86_400_000) }],
        failed_inspections: [{ id: "i1", vehicle_id: "v3", vehicle_name: "Bus 3", date: at(-86_400_000), needs_service: true }],
        unavailable: [{ id: "v4", name: "Bus 4" }],
      },
      ...(state.alerts ? { alerts: state.alerts } : {}),
      ...(state.extra || {}),
      ...(state.layout === "pickups" ? { pickups: [
        { id: "job:j2", kind: "job", at: at(-10 * MIN), title: "Coyaba", detail: "Coyaba Beach Resort", bus: "Bus 1", driver: "Kevin Charles", status: "on_the_way", guests: 12, late: false },
        { id: "shift:s1", kind: "shift", at: at(25 * MIN), title: "Afternoon shift", detail: "Sandals Grenada", bus: "Bus 2", driver: "", status: "scheduled", guests: 18, late: false },
        { id: "job:n1", kind: "job", at: at(55 * MIN), title: "Airport drop-off", detail: "Sandals Grenada", bus: "Bus 5", driver: "", status: "scheduled", guests: 3, late: false },
      ] } : {}),
      ...(state.staff ? { staff: state.staff } : {}),
      ...(state.layout === "cameras" ? { cameras: state.cameras, camera_choices: state.camera_choices } : {}),
    };
  };
  return {
    state,
    handle(body) {
      state.calls.push(body.action);
      state.bodies.push(body);
      if (body.action === "pair_start") return { status: 200, json: { code: "K7Q4MZ", poll_secret: "p".repeat(64), expires_at: new Date(Date.now() + 10 * 60_000).toISOString() } };
      if (body.action === "pair_poll") return state.approved ? { status: 200, json: { status: "paired", display_token: TOKEN } } : { status: 200, json: { status: "waiting" } };
      if (body.display_token !== TOKEN || state.ended) return { status: 401, json: { error: "This screen is no longer connected. Set it up again from Office displays.", code: "access_ended" } };
      if (state.failing) return { status: 503, json: { error: "Office displays are unavailable right now." } };
      if (body.action === "feed") return { status: 200, json: feed() };
      if (body.action === "camera_status") return { status: 200, json: { cameras: state.cameras } };
      if (body.action === "camera_end") return { status: 200, json: { ok: true } };
      return { status: 400, json: { error: "Invalid request" } };
    },
  };
}

async function open(page, server, { path = "/display", stored = true, bridge = false } = {}) {
  await mockFleet(page, { signedIn: false });
  await page.route("https://api.open-meteo.com/**", (route) => route.fulfill({ json: { current: { temperature_2m: 29.4, weather_code: 2, wind_speed_10m: 17 }, hourly: { precipitation_probability: [10, 40, 25, 5, 0, 0] } } }));
  await page.route("**/functions/v1/officeDisplay", async (route) => {
    const { status, json } = server.handle(route.request().postDataJSON());
    await route.fulfill({ status, json });
  });
  if (stored) await page.addInitScript((t) => localStorage.setItem("tt-office-display-v1", JSON.stringify({ token: t, at: Date.now() })), TOKEN);
  if (bridge) await page.addInitScript((t) => { window.transittrackDisplay = { credential: async () => t }; }, TOKEN);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(path);
  return errors;
}

// Nothing cut off: every row the lists show sits wholly inside its list, and
// the page itself never scrolls.
async function fits(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    if (doc.scrollHeight > innerHeight + 1 || doc.scrollWidth > innerWidth + 1) return "page scrolls";
    const root = document.querySelector(".tt-display-root");
    if (root.scrollHeight > root.clientHeight + 1) return "display overflows";
    for (const ul of root.querySelectorAll("ul")) {
      const box = ul.getBoundingClientRect();
      for (const li of ul.children) {
        if (li.classList.contains("invisible")) continue;
        const r = li.getBoundingClientRect();
        if (r.bottom > box.bottom + 1 || r.right > box.right + 1) return `row cut off: ${li.textContent.slice(0, 40)}`;
      }
    }
    for (const section of root.querySelectorAll("section")) {
      const r = section.getBoundingClientRect();
      if (r.bottom > innerHeight + 1 || r.right > innerWidth + 1) return `panel off screen: ${section.getAttribute("aria-label")}`;
    }
    return "ok";
  });
}
const shot = (page, name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

test("a TV pairs with a code, then shows the fleet overview", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const server = displayServer();
  const errors = await open(page, server, { path: "/display/pair", stored: false });
  await expect(page.getByText("K7Q4MZ")).toBeVisible();
  await expect(page.getByText("Admin → Office displays")).toBeVisible();
  await shot(page, "pair-code");
  server.state.approved = true;
  await expect(page.getByRole("heading", { name: "Buses" })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/display$/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("tt-office-display-v1")).token)).toBe(TOKEN);
  await expect(page.getByText("Fleet overview")).toBeVisible();
  await expect(page.getByText("Bus 3: SOS from the driver")).toBeVisible();
  await expect(page.getByText("7 on board")).toBeVisible();
  await expect(page.getByText("1 job is past its time and not started")).toBeVisible();
  expect(errors).toEqual([]);
});

for (const view of [{ width: 1920, height: 1080, name: "1080p" }, { width: 3840, height: 2160, name: "4k" }, { width: 1280, height: 720, name: "1080p-150pct" }]) {
  test(`all four layouts fit a ${view.name} screen without scrolling or cut-off rows`, async ({ page }) => {
    await page.setViewportSize({ width: view.width, height: view.height });
    for (const layout of ["fleet", "dispatch", "maintenance", "cameras"]) {
      const server = displayServer({ layout });
      const errors = await open(page, server);
      await expect(page.getByRole("heading", { name: { fleet: "Buses", dispatch: "Under way", maintenance: "Open faults", cameras: "No camera view running" }[layout] })).toBeVisible();
      await page.waitForTimeout(300);
      expect(await fits(page), layout).toBe("ok");
      expect(errors, layout).toEqual([]);
      if (view.name !== "1080p-150pct") await shot(page, `${layout}-${view.name}`);
      await page.unrouteAll({ behavior: "ignoreErrors" });
    }
  });
}

test("dispatch board states facts and keeps personal details out", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await open(page, displayServer({ layout: "dispatch" }));
  await expect(page.getByRole("heading", { name: "Past time, not started" })).toBeVisible();
  await expect(page.getByText("25 min past")).toBeVisible();
  await expect(page.getByText("Picked up, heading to drop-off")).toBeVisible();
  await expect(page.getByText("No bus assigned").first()).toBeVisible();
  await expect(page.getByText(/more not shown/)).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/\bETA\b|minutes late|occupancy/i);
});

test("rotation steps through approved layouts and can be paused", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await open(page, displayServer({ rotate: true, rotate_layouts: ["fleet", "dispatch", "maintenance"] }));
  await expect(page.getByText("Fleet overview")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("Dispatch board")).toBeVisible();
  await page.keyboard.press(" ");
  await expect(page.getByRole("button", { name: "Resume rotation" })).toBeVisible();
  await page.getByRole("button", { name: "Resume rotation" }).click();
  await expect(page.getByRole("button", { name: "Pause rotation" })).toBeVisible();
});

test("says when it stops updating, hides old content after 15 minutes, and recovers", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.clock.install();
  // The dispatch board (no map) keeps this about the connection, not map tiles.
  const server = displayServer({ layout: "dispatch" });
  await open(page, server);
  await expect(page.getByRole("heading", { name: "Under way" })).toBeVisible();
  server.state.failing = true;
  await page.clock.fastForward("01:30");
  await expect(page.getByText(/Not updating\. Showing the last update from/)).toBeVisible();
  await shot(page, "not-updating");
  await page.clock.fastForward("15:00");
  await expect(page.getByRole("heading", { name: "Connection lost" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Coyaba");
  server.state.failing = false;
  await page.clock.fastForward("01:05");
  await expect(page.getByRole("heading", { name: "Under way" })).toBeVisible();
  await expect(page.getByText(/Updated/)).toBeVisible();
});

test("shows McSween Transport's ads along the bottom, taking turns, and sends how often each showed with its next update", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.clock.install();
  const server = displayServer({ layout: "dispatch", extra: { ads: [
    { id: "tv1", title: "Island tours", message: "Saturdays from Grand Anse.", image_url: "https://files.test/poster.webp", video_url: "https://files.test/clip.mp4", seconds: 5 },
    { id: "tv2", title: "Airport pickups", message: "20% off this month.", image_url: "", seconds: 5 },
  ] } });
  // The picture shows while the video loads; this video never does.
  const poster = fs.readFileSync(new URL("../public/images/boarding-coast.webp", import.meta.url));
  await page.context().route("https://files.test/**", (r) => r.request().url().endsWith(".webp") ? r.fulfill({ body: poster, headers: { "content-type": "image/webp" } }) : r.fulfill({ status: 404, body: "" }));
  await open(page, server);
  const ad = page.getByRole("complementary", { name: "Advertisement" });
  await expect(ad).toContainText("Island tours");
  await expect(ad.locator("video")).toHaveJSProperty("muted", true);
  await expect(page.getByRole("heading", { name: "Under way" })).toBeVisible();
  expect(await fits(page)).toBe("ok");
  await shot(page, "office-ad");
  await page.clock.fastForward(5000);
  await expect(ad).toContainText("Airport pickups");
  await expect(ad.locator("video")).toHaveCount(0);
  const feeds = () => server.state.bodies.filter((b) => b.action === "feed");
  expect(feeds()[0].ad_views).toBeUndefined();
  await page.clock.fastForward(11000);
  await expect.poll(() => feeds().length).toBe(2);
  expect(feeds()[1].ad_views.tv1).toBeGreaterThanOrEqual(1);
  expect(feeds()[1].ad_views.tv2).toBeGreaterThanOrEqual(1);
  // No ads today: the strip goes.
  server.state.extra.ads = [];
  await page.clock.fastForward(16000);
  await expect(ad).toHaveCount(0);
});

test("clears the screen and forgets its credential when access ends", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const server = displayServer();
  await open(page, server);
  await expect(page.getByRole("heading", { name: "Buses" })).toBeVisible();
  server.state.ended = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("heading", { name: "This screen is no longer connected" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Bus 1");
  expect(await page.evaluate(() => localStorage.getItem("tt-office-display-v1"))).toBeNull();
  await expect(page.getByRole("button", { name: "Pair this screen again" })).toBeVisible();
});

test("Refresh from the iPad reloads the screen once", async ({ page }) => {
  const server = displayServer({ layout: "fleet", remote_command: { id: "cmd-1", name: "refresh", at: new Date().toISOString() } });
  let loads = 0;
  page.on("load", () => { loads += 1; });
  await open(page, server);
  await expect.poll(() => loads, { timeout: 10_000 }).toBe(2);
  await expect(page.locator("main")).toBeVisible();
  await page.waitForTimeout(1500);
  expect(loads).toBe(2);
});

test("the alerts banner says what needs attention and stays out of the way when nothing does", async ({ page }) => {
  const server = displayServer({ layout: "fleet", alerts: { late_jobs: 2, buses_out: ["Bus 4"], buses_out_count: 1, bookings_waiting: 3, newest_booking_ms: 120_000 } });
  await open(page, server);
  const banner = page.getByRole("status", { name: "Alerts" });
  await expect(banner).toContainText("2 jobs are past their time and not started");
  await expect(banner).toContainText("Bus 4 out of service");
  await expect(banner).toContainText("New: 3 booking requests waiting");
  server.state.alerts = { late_jobs: 0, buses_out: [], buses_out_count: 0, bookings_waiting: 0, newest_booking_ms: null };
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 }).or(page.locator("main"))).toBeVisible();
  await expect(page.getByRole("status", { name: "Alerts" })).toHaveCount(0);
});

test("staff on shift shows each shift with its times and bus, and names only when allowed", async ({ page }) => {
  const staff = { date: "2026-12-22", holiday: "", shifts: [
    { id: "s1", name: "Morning", company_name: "Coyaba", workplace_name: "Front desk", pickup: "6:30 AM", dropoff: "3:00 PM", buses: ["Bus 1"], count: 4, people: [] },
    { id: "s2", name: "Evening", company_name: "Coyaba", workplace_name: "", pickup: "1:30 PM", dropoff: "10:00 PM", buses: ["Bus 2"], count: 2, people: ["Ann Guest", "Bo Guest"] },
  ] };
  await open(page, displayServer({ layout: "staff", staff }));
  const main = page.locator("main");
  await expect(main).toContainText("Staff on shift today");
  await expect(main).toContainText("Morning · Front desk");
  await expect(main).toContainText("Pickup 6:30 AM");
  await expect(main).toContainText("Bus 1");
  await expect(main).toContainText("Ann Guest · Bo Guest");
  await expect(main).not.toContainText("undefined");
});

test("drivers board, clock and day report show their facts", async ({ page }) => {
  await open(page, displayServer({ layout: "drivers" }));
  await expect(page.locator("main")).toContainText("Who drives which bus");
  await expect(page.locator("main")).toContainText("Kevin Charles");
  await page.goto("about:blank");
  await open(page, displayServer({ layout: "clock" }));
  await expect(page.locator("main")).toContainText("Next pickups");
  await expect(page.locator("main")).toContainText(/In \d+ min/);
  await page.goto("about:blank");
  await open(page, displayServer({ layout: "report" }));
  await expect(page.locator("main")).toContainText("Jobs done");
  await expect(page.locator("main")).toContainText("Exceptions today");
});

test("the timetable picks the screen by the time of day, and the remote's choice overrides it", async ({ page }) => {
  const server = displayServer({ layout: "fleet", auto_schedule: [{ from: "00:00", layout: "clock" }] });
  await open(page, server);
  await expect(page.locator("main")).toContainText("Next pickups");
  server.state.auto_on = false;
  await page.reload();
  await expect(page.locator("main")).not.toContainText("Next pickups");
});

test("the weather strip shows the temperature, rain chance and wind, and can be switched off", async ({ page }) => {
  await open(page, displayServer({ layout: "fleet" }));
  const strip = page.getByRole("status", { name: "Weather" });
  await expect(strip).toContainText("29°C · Partly cloudy");
  await expect(strip).toContainText("40% rain");
  await expect(strip).toContainText("17 km/h");
  await page.goto("about:blank");
  await open(page, displayServer({ layout: "fleet", weather: false }));
  await expect(page.locator("main")).toBeVisible();
  await expect(page.getByRole("status", { name: "Weather" })).toHaveCount(0);
});

test("the flights board lists flights with their time, guests, bus and state", async ({ page }) => {
  await open(page, displayServer({ layout: "flights" }));
  const main = page.locator("main");
  await expect(main).toContainText("Flights today");
  await expect(main).toContainText("BW 425");
  await expect(main).toContainText("Lands");
  await expect(main).toContainText("Departs");
  await expect(main).not.toContainText("undefined");
});

test("a blanked screen shows nothing from the fleet", async ({ page }) => {
  await open(page, displayServer({ blanked: true }));
  await expect(page.getByText("Paused from Office displays")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Bus 1");
});

test("camera panels wait, end at the end time, and never start a view themselves", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const soon = new Date(Date.now() + 10 * 60_000).toISOString();
  const server = displayServer({ layout: "cameras", cameras: [
    { session_id: "s1", device_id: "k2", state: "requested", expires_at: soon, offer_ready: false, answered: false },
    { session_id: "s2", device_id: "k3", state: "expired", expires_at: new Date(Date.now() - 1000).toISOString(), offer_ready: false, answered: false },
  ] });
  await open(page, server);
  await expect(page.getByText("Waiting for the tablet to check in…")).toBeVisible();
  await expect(page.locator("figure").filter({ hasText: "Viewing session ended" })).toHaveCount(1);
  await shot(page, "cameras-waiting");
  server.state.cameras = server.state.cameras.map((c) => ({ ...c, state: "expired" }));
  await expect(page.locator("figure").filter({ hasText: "Viewing session ended" })).toHaveCount(2, { timeout: 10_000 });
  expect(server.state.calls).not.toContain("camera_viewer");
  expect(server.state.calls).not.toContain("camera_start");
});

test("a Windows display window uses the app's bridge, not stored sign-ins", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await open(page, displayServer(), { stored: false, bridge: true });
  await expect(page.getByRole("heading", { name: "Buses" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("tt-office-display-v1"))).toBeNull();
  expect(await page.evaluate(() => typeof window.__ttDisplayClose)).toBe("function");
});

test("light theme and extra-large text", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await open(page, displayServer({ theme: "light", text_size: "xlarge", layout: "maintenance" }));
  await expect(page.getByRole("heading", { name: "Open faults" })).toBeVisible();
  await expect(page.locator(".tt-display-root")).toHaveClass(/\blight\b/);
  expect(await page.evaluate(() => parseFloat(document.documentElement.style.fontSize))).toBeGreaterThan(24);
  expect(await fits(page)).toBe("ok");
  await shot(page, "maintenance-light-xlarge");
});

test("a screen with no credential offers pairing", async ({ page }) => {
  await open(page, displayServer(), { stored: false });
  await expect(page.getByRole("heading", { name: "This screen isn't set up yet" })).toBeVisible();
  await page.getByRole("button", { name: "Pair this screen" }).click();
  await expect(page.getByText("K7Q4MZ")).toBeVisible();
});

test("the pickups board, a message from the iPad, and resting outside office hours", async ({ page }) => {
  const server = displayServer({ layout: "pickups" });
  const errors = await open(page, server);
  await expect(page.getByText("Next pickup", { exact: true })).toBeVisible();
  await expect(page.getByText("Afternoon shift · Sandals Grenada")).toBeVisible();
  await expect(page.getByText("On the way").first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/display-pickups.png` });
  server.state.message = { id: "m1", text: "Bus 4 is running 20 minutes late", until: new Date(Date.now() + 5 * 60_000).toISOString() };
  await page.evaluate(() => window.__ttDisplayRefresh?.());
  await expect(page.getByRole("alert")).toContainText("Bus 4 is running 20 minutes late");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/display-message.png` });
  server.state.message = null;
  server.state.asleep = { until: new Date(Date.now() + 9 * 3_600_000).toISOString() };
  await page.evaluate(() => window.__ttDisplayRefresh?.());
  await expect(page.getByText(/Outside office hours\. Back at/)).toBeVisible();
  await expect(page.getByText("Next pickup", { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the office tools screens: briefing, check-ins, week, scoreboard, notices, due soon and fuel", async ({ page }) => {
  const server = displayServer({ layout: "briefing" });
  const MIN = 60_000, at = (ms) => new Date(Date.now() + ms).toISOString();
  const day = (i) => new Date(Date.now() - 4 * 3_600_000 + i * 86_400_000).toISOString().slice(0, 10);
  server.state.extra = {
    briefing: { jobs_today: 14, jobs_left: 9, guests_today: 126, buses_working: 6, first_pickup: { at: at(35 * MIN), title: "Coyaba", bus: "Bus 1" }, drivers: { in: 5, late: 1, expected: 2, finished: 0 },
      today: [{ text: "Kevin's birthday", kind: "event" }], documents_soon: 1, services_overdue: 1, open_todos: 3, alerts: { late: [], buses_out: ["Bus 7"], buses_out_count: 1, bookings_waiting: 2 } },
    checkins: { drivers: [
      { id: "d1", name: "Ann Joseph", status: "late", since: null, bus: "Bus 2", next_job_at: at(15 * MIN), jobs: 3 },
      { id: "d2", name: "Kevin Charles", status: "in", since: at(-180 * MIN), bus: "Bus 1", next_job_at: at(35 * MIN), jobs: 4 },
      { id: "d3", name: "Mark Paul", status: "finished", since: at(-30 * MIN), bus: "", next_job_at: null, jobs: 0 },
    ], counts: { in: 1, late: 1, expected: 0, finished: 1 }, buses_without_driver: ["Bus 5", "Bus 6"], buses_without_driver_count: 2 },
    week: { days: [0, 1, 2, 3, 4, 5, 6].map((i) => ({ date: day(i), jobs: 10 - i, guests: 80 - i * 5, buses: 5, first: [{ id: `w${i}`, at: at(i * 1440 * MIN + 60 * MIN), title: "Coyaba", bus: "Bus 1" }], dates: i === 3 ? [{ text: "Christmas Day", kind: "holiday" }] : [] })),
      documents: [{ id: "x1", who: "Ann Joseph", what: "Driving licence", date: day(4), expired: false, days: 4 }], services: [{ id: "s1", vehicle_name: "Bus 4", service_type: "Oil change", status: "overdue" }] },
    scoreboard: { month: day(0).slice(0, 7), jobs_done: 312, jobs_cancelled: 4, guests: 2841, on_time_pct: 91, on_time_of: 290, top_drivers: [{ name: "Kevin Charles", jobs: 61 }, { name: "Ann Joseph", jobs: 54 }, { name: "Mark Paul", jobs: 40 }], top_buses: [{ name: "Bus 1", jobs: 70 }, { name: "Bus 2", jobs: 66 }] },
    dates: [{ id: "e1", date: day(0), text: "Kevin's birthday", kind: "event", yearly: true }, { id: "h1", date: day(3), text: "Christmas Day", kind: "holiday", yearly: false }, { id: "e2", date: day(9), text: "Staff meeting", kind: "event", yearly: false }],
    expiry: { documents: [{ id: "x1", who: "Ann Joseph", what: "Driving licence", date: day(4), expired: false, days: 4 }, { id: "x2", who: "Mark Paul", what: "Permit", date: day(-3), expired: true, days: -3 }], documents_expired: 1,
      services: [{ id: "s1", vehicle_name: "Bus 4", service_type: "Oil change", status: "overdue" }, { id: "s2", vehicle_name: "Bus 2", service_type: "Tyres", status: "due" }], services_overdue: 1 },
    fuel: { buses: [{ id: "v1", name: "Bus 1", fills: 4, litres: 210, cost: 1540, km: 1800, per_100km: 11.7, odometer: 52000, high: false }, { id: "v2", name: "Bus 2", fills: 3, litres: 260, cost: 1900, km: 1500, per_100km: 17.3, odometer: 61000, high: true }],
      total_litres: 470, total_cost: 3440, average_per_100km: 14.5, days: 30 },
  };
  const errors = await open(page, server);
  const check = async (layout, text) => {
    server.state.layout = layout;
    await page.evaluate(() => window.__ttDisplayRefresh?.());
    await expect(page.getByText(text).first()).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/display-${layout}.png` });
  };
  await check("briefing", "Needs attention");
  await check("checkins", "Not in yet");
  await check("week", "Today");
  await check("scoreboard", "Busiest buses");
  await check("notices", "Coming up");
  await check("expiry", "Driver documents, next 30 days");
  await check("fuel", "L/100 km · high");
  server.state.extra.timeoff = { days: 7, today: [{ id: "t1", kind: "day_off", who: "Kevin Charles", with: "", from: day(0), until: day(1) }], upcoming: [{ id: "t2", kind: "swap", who: "Ann Joseph", with: "Bo Charles", from: day(3), until: day(3) }] };
  await check("timeoff", "Off today");
  await expect(page.locator("main")).toContainText("Kevin Charles");
  await expect(page.locator("main")).toContainText("swapping with Bo Charles");
  server.state.extra.stock = { low: 2, out: 1, tracked: 9, items: [{ id: "p1", name: "Front brake pads", qty: 0, min: 4, bin: "Shelf B2", supplier: "Island Parts", out: true, low: true }, { id: "p2", name: "Oil filter", qty: 2, min: 5, bin: "Shelf A1", supplier: "", out: false, low: true }] };
  await check("stock", "Parts to reorder");
  await expect(page.locator("main")).toContainText("Front brake pads");
  await expect(page.locator("main")).toContainText("Shelf B2");
  await expect(page.locator("main")).toContainText("2 left");
  expect(errors).toEqual([]);
});

test("a late bus flashes across the screen, and a visitor welcome fills it", async ({ page }) => {
  const server = displayServer({ layout: "clock" });
  server.state.alerts = { late_jobs: 0, buses_out: [], buses_out_count: 0, bookings_waiting: 0, newest_booking_ms: null, late: [] };
  const errors = await open(page, server);
  await expect(page.getByText("Now", { exact: true }).first()).toBeVisible();
  server.state.alerts = { ...server.state.alerts, late_jobs: 1, late: [{ id: "j1", minutes_late: 12, title: "Coyaba", from: "Airport", bus: "Bus 4", driver: "" }] };
  await page.evaluate(() => window.__ttDisplayRefresh?.());
  await expect(page.getByRole("alert")).toContainText("Bus 4 is 12 minutes late for Coyaba at Airport");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/display-late.png` });
  server.state.message = { id: "w1", kind: "welcome", text: "The Coyaba Resort team", until: new Date(Date.now() + 3_600_000).toISOString() };
  await page.evaluate(() => window.__ttDisplayRefresh?.());
  await expect(page.getByText("Welcome", { exact: true })).toBeVisible();
  await expect(page.getByText("The Coyaba Resort team")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/display-welcome.png` });
  expect(errors).toEqual([]);
});

test("a YouTube video from the iPad plays over the office screen (muted in a browser)", async ({ page }) => {
  const server = displayServer({ layout: "clock" });
  await page.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<html><body style='background:#000'></body></html>" }));
  const errors = await open(page, server);
  server.state.video = { id: "v1", video_id: "dQw4w9WgXcQ", list: null, sound: true, until: new Date(Date.now() + 3_600_000).toISOString() };
  await page.evaluate(() => window.__ttDisplayRefresh?.());
  const frame = page.locator('iframe[title="YouTube on the office screen"]');
  await expect(frame).toHaveAttribute("src", /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?.*autoplay=1.*mute=1/);
  server.state.video = null;
  await page.evaluate(() => window.__ttDisplayRefresh?.());
  await expect(frame).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("YouTube can play as sound only, in a small corner, or behind the fleet map", async ({ page }) => {
  const server = displayServer({ layout: "fleet" });
  await page.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<html><body style='background:#000'></body></html>" }));
  const errors = await open(page, server);
  const frame = page.locator('iframe[title="YouTube on the office screen"]');
  const play = async (mode) => {
    server.state.video = { id: `v-${mode}`, video_id: "dQw4w9WgXcQ", list: null, sound: true, mode, until: new Date(Date.now() + 3_600_000).toISOString() };
    await page.evaluate(() => window.__ttDisplayRefresh?.());
    await expect(frame).toHaveCount(1);
    await expect(page.locator("main")).toHaveAttribute("data-video", mode);
  };
  const box = async () => (await frame.evaluate((el) => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height, x: r.x, y: r.y, o: getComputedStyle(el.parentElement).opacity }; }));
  const vp = page.viewportSize();
  await play("sound");
  expect((await box()).o).toBe("0");
  await expect(page.getByRole("region", { name: "Buses" })).toBeVisible();
  await play("corner");
  const c = await box();
  expect(c.w).toBeLessThan(vp.width * 0.4);
  expect(c.x + c.w).toBeGreaterThan(vp.width * 0.6);
  await expect(page.getByRole("region", { name: "Buses" })).toBeVisible();
  await play("backdrop");
  const b = await box();
  expect(b.w).toBeGreaterThanOrEqual(vp.width - 2);
  await expect(page.locator('main[data-video="backdrop"]')).toBeVisible();
  // The panels are still on top and readable over it.
  await expect(page.getByRole("region", { name: "Buses" })).toBeVisible();
  await page.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/backdrop.png` : "/dev/null" }).catch(() => {});
  expect(errors).toEqual([]);
});
