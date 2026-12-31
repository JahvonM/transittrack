import { test, expect } from "@playwright/test";
import { mockFleet } from "./helpers/fleetFixture.js";

// /tv-remote: the wall iPad that is only the office TV's remote, against a
// fake officeDisplay server. Simulated: no real iPad or TV.

const SHOTS = process.env.SHOTS || "";
const TOKEN = "a1".repeat(32);
// The iPad Air (landscape) by default; the office iPad is a 9.7-inch (1024 x 768, or 768 x 1024 upright).
const VIEW = { ipad: { width: 1024, height: 768 }, portrait: { width: 768, height: 1024 } }[process.env.WALL_VIEW || ""] || { width: 1180, height: 820 };
test.use({ timezoneId: "America/Grenada", locale: "en-US" });

function wallServer() {
  const s = {
    approved: false, ended: false, calls: [],
    display: { id: "d1", name: "Office TV", layout: "fleet", rotate: false, rotate_layouts: [], rotate_seconds: 60, blanked: false, asleep: null, office_hours: { on: false },
      message: null, auto_schedule: [], auto_on: true, connected: true, online: true, remote_command: null },
    notes: [{ id: "n1", kind: "todo", text: "Wash bus 3", done: false }],
    late: [], bookings: [], fuel: [],
    parts: [{ id: "p1", name: "Front brake pads", qty: 4, min: 2, bin: "Shelf B2" }, { id: "p2", name: "Oil filter", qty: 0, min: 3, bin: "Shelf A1" }], part_uses: [],
    buses: [
      { id: "v1", name: "Bus 1", plate_number: "HB 123", in_service: true, speed: 12, last_location_update: new Date().toISOString(), tracking_active: true, driver_name: "Kevin Charles", driver_phone: "+1 473 555 0101", shift_started_at: new Date(Date.now() - 3 * 3_600_000).toISOString(), current_job: { id: "j9", title: "Coyaba", status: "on_the_way", to: "Airport" }, next_job: null },
      { id: "v2", name: "Bus 2", in_service: true, speed: 0, last_location_update: null, driver_name: "", driver_phone: "", shift_started_at: null, current_job: null, next_job: { id: "j2", at: new Date(Date.now() + 45 * 60_000).toISOString(), title: "Sandals", from: "Sandals Grenada" } },
    ],
    jobs: [
      { id: "j1", at: new Date(Date.now() - 20 * 60_000).toISOString(), title: "Airport pickup", from: "Airport", to: "Coyaba", status: "scheduled", bus: "", vehicle_id: "", driver: "", guests: 3, late: true },
      { id: "j2", at: new Date(Date.now() + 45 * 60_000).toISOString(), title: "Sandals", from: "Sandals Grenada", to: "Town", status: "scheduled", bus: "Bus 2", vehicle_id: "v2", driver: "", guests: 12, late: false },
    ],
    assign: { buses: [{ id: "v1", name: "Bus 1" }, { id: "v2", name: "Bus 2" }], drivers: [{ id: "d1", name: "Kevin Charles" }, { id: "d2", name: "Ann Joseph" }] },
    alerts: { late_jobs: 1, buses_out: [], buses_out_count: 0, bookings_waiting: 0, newest_booking_ms: null, maintenance_overdue: ["Bus 4"], maintenance_overdue_count: 1, inspections_failed: [], inspections_failed_count: 0 },
  };
  s.handle = (body) => {
    s.calls.push(body);
    if (body.action === "remote_pair_start") return { json: { code: "W4LL2K", poll_secret: "p".repeat(64), expires_at: new Date(Date.now() + 600_000).toISOString() } };
    if (body.action === "remote_pair_poll") return { json: s.approved ? { status: "paired", remote_token: TOKEN, display_name: "Office TV" } : { status: "waiting" } };
    if (body.remote_token !== TOKEN || s.ended) return { status: 401, json: { error: "This iPad is no longer the TV remote.", code: "access_ended" } };
    const d = s.display;
    switch (body.action) {
      case "wall_state": return { json: { display: d, alerts: s.alerts, notes: s.notes, poke_channel: null, next_state_ms: 15_000,
        late: s.late, buses: s.buses, jobs: s.jobs, bookings: s.bookings, assign: s.assign, fuel: s.fuel, parts: s.parts, part_uses: s.part_uses } };
      case "job_assign": { const j = s.jobs.find((x) => x.id === body.trip_id); if (body.vehicle_id !== undefined) j.bus = s.assign.buses.find((b) => b.id === body.vehicle_id)?.name || ""; if (body.driver_id) j.driver = s.assign.drivers.find((x) => x.id === body.driver_id).name; return { json: { ok: true } }; }
      case "job_done": s.jobs = s.jobs.filter((x) => x.id !== body.trip_id); return { json: { ok: true } };
      case "drivers_message": return { json: { ok: true, sent: body.vehicle_id ? 1 : 2 } };
      case "fuel_add": { const f = { id: `f${s.calls.length}`, bus: s.assign.buses.find((b) => b.id === body.vehicle_id).name, litres: Number(body.litres), cost: Number(body.cost), filled_at: new Date().toISOString() }; s.fuel = [f, ...s.fuel]; return { json: { ok: true, entry: f } }; }
      case "part_use": { const p = s.parts.find((x) => x.id === body.part_id); if (!p || body.qty > p.qty) return { status: 409, json: { error: `Only ${p?.qty ?? 0} in stock.` } }; p.qty -= body.qty; s.part_uses = [{ id: `u${s.calls.length}`, part: p.name, qty: body.qty, bus: s.assign.buses.find((b) => b.id === body.vehicle_id)?.name || "", note: body.note || "", at: new Date().toISOString() }, ...s.part_uses]; return { json: { ok: true } }; }
      case "part_use_undo": { const u = s.part_uses.find((x) => x.id === body.use_id); s.parts.find((x) => x.name === u.part).qty += u.qty; s.part_uses = s.part_uses.filter((x) => x !== u); return { json: { ok: true } }; }
      case "tv_key": return { json: { ok: true } };
      case "tv_overlay": d.overlay_until = body.on === false ? null : new Date(Date.now() + body.hours * 3_600_000).toISOString(); return { json: { display: d } };
      case "show": d.layout = body.layout; d.rotate = false; return { json: { display: d } };
      case "command": if (body.command === "next") d.layout = "calendar"; return { json: { display: d } };

      case "blank": d.blanked = body.blanked; if (!body.blanked) d.asleep = null; return { json: { display: d } };
      case "rotation": if (body.on === false) d.rotate = false; else Object.assign(d, { rotate: true, rotate_layouts: body.layouts, rotate_seconds: body.seconds }); return { json: { display: d } };
      case "video": d.video = body.clear ? null : { id: "v1", video_id: "dQw4w9WgXcQ", list: null, sound: true, until: new Date(Date.now() + body.hours * 3_600_000).toISOString() }; return { json: { display: d } };
      case "message": d.message = body.clear ? null : { id: "m1", kind: body.kind || "message", text: body.text, until: new Date(Date.now() + body.minutes * 60_000).toISOString() }; return { json: { display: d } };
      case "notes_add": { const n = { id: `n${s.calls.length}`, kind: body.kind, text: body.text, done: false }; s.notes = [n, ...s.notes]; return { json: { note: n } }; }
      case "notes_update": { const n = s.notes.find((x) => x.id === body.note_id); n.done = body.done; return { json: { note: n } }; }
      case "notes_delete": s.notes = s.notes.filter((x) => x.id !== body.note_id); return { json: { ok: true } };
      default: return { status: 403, json: { error: "The wall remote can only control its own screen." } };
    }
  };
  return s;
}

// The bottom bar: Home, Screens, Remote and Office.
const section = (page, name) => page.getByRole("tab", { name, exact: true }).click();

async function open(page, server, { stored = true, failHeaderCalls = false } = {}) {
  await page.setViewportSize(VIEW);
  await mockFleet(page, { signedIn: false });
  await page.route("**/functions/v1/officeDisplay", async (route) => {
    const r = server.handle(route.request().postDataJSON());
    await route.fulfill({ status: r.status || 200, json: r.json });
  });
  // An older iPad that fails any call carrying extra headers ("Load failed").
  if (failHeaderCalls) await page.route("**/functions/v1/officeDisplay", (route) => (route.request().headers()["apikey"] ? route.abort("failed") : route.fallback()));
  if (stored) await page.addInitScript((t) => localStorage.setItem("tt-wall-remote-v1", JSON.stringify({ token: t, at: Date.now() })), TOKEN);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/tv-remote");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", /tv-remote\.webmanifest/);
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute("content", "TV Remote");
  return errors;
}

test("when it can't reach the server, the pairing page says so and gives the cause", async ({ page }) => {
  await page.route("**/functions/v1/officeDisplay", (route) => route.abort("failed"));
  await page.goto("/tv-remote");
  const alert = page.getByText(/Can't reach TransitTrack/).first();
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("(");
});

test("an iPad that fails calls with extra headers still pairs, by a plain call", async ({ page }) => {
  const server = wallServer();
  await open(page, server, { stored: false, failHeaderCalls: true });
  await expect(page.getByLabel("Pairing code W 4 L L 2 K")).toBeVisible();
  server.approved = true;
  await expect(page.getByRole("heading", { name: "Office TV" })).toBeVisible({ timeout: 10_000 });
});

test("pairs with a code, then the whole screen is the remote", async ({ page }) => {
  const server = wallServer();
  const errors = await open(page, server, { stored: false });
  await expect(page.getByRole("heading", { name: "Make this iPad the TV remote" })).toBeVisible();
  await expect(page.getByLabel("Pairing code W 4 L L 2 K")).toBeVisible();
  // No sign-in, no app menus.
  await expect(page.getByRole("navigation")).toHaveCount(0);
  server.approved = true;
  await expect(page.getByRole("heading", { name: "Office TV" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("region", { name: "TV remote" })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("tt-wall-remote-v1")).token)).toBe(TOKEN);
  expect(errors).toEqual([]);
});

test("tiles, take turns, a message, notes, alerts and screen off; no cameras or settings", async ({ page }) => {
  const server = wallServer();
  const errors = await open(page, server);
  const remote = page.getByRole("region", { name: "TV remote" });
  await expect(remote).toBeVisible();
  await expect(page.getByRole("status", { name: "Alerts" })).toContainText("Service overdue: Bus 4");
  await expect(remote.getByRole("button", { name: /^Bus cameras/ })).toHaveCount(0);
  await expect(page.getByRole("navigation")).toHaveCount(0);
  if (SHOTS) {
    for (const name of ["Home", "Screens", "Remote", "Office"]) {
      await section(page, name);
      await page.screenshot({ path: `${SHOTS}/wall-${name.toLowerCase()}.png` });
    }
    await section(page, "Home");
  }

  await section(page, "Screens");
  await remote.getByRole("button", { name: /^Pickups/ }).click();
  await expect(remote.getByRole("button", { name: /^Pickups/ })).toHaveAttribute("aria-pressed", "true");
  expect(server.calls.find((c) => c.action === "show")).toMatchObject({ layout: "pickups", remote_token: TOKEN });

  await remote.getByRole("button", { name: /Pick screens to show in turn/ }).click();
  const turns = remote.getByRole("group", { name: "Screens that take turns" });
  await turns.getByRole("button", { name: "Calendar" }).click();
  await turns.getByRole("button", { name: "Staff" }).click();
  await turns.getByRole("button", { name: "2 min" }).click();
  await turns.getByRole("button", { name: /^Take turns \(3\)/ }).click();
  expect(server.calls.find((c) => c.action === "rotation")).toMatchObject({ layouts: ["pickups", "calendar", "staff"], seconds: 120 });

  await section(page, "Remote");
  await remote.getByRole("button", { name: /^Message/ }).click();
  await remote.getByLabel("Message to show big on Office TV").fill("Bus 4 is running 20 minutes late");
  await remote.getByRole("button", { name: "5 min", exact: true }).click();
  await remote.getByRole("button", { name: "Show on the TV", exact: true }).click();
  await section(page, "Home");
  await expect(remote.getByText(/On the TV until .*Bus 4 is running 20 minutes late/)).toBeVisible();
  await remote.getByRole("button", { name: "Take it down" }).click();
  await expect(remote.getByText(/On the TV until/)).toHaveCount(0);

  await section(page, "Office");
  const notes = page.getByRole("region", { name: "Notes and to-do" });
  await notes.getByLabel("New to-do").fill("Fuel bus 2");
  await notes.getByRole("button", { name: "Add", exact: true }).click();
  await expect(notes.getByText("Fuel bus 2")).toBeVisible();
  await notes.getByLabel("Done: Wash bus 3").check();
  await notes.getByRole("button", { name: "Delete: Fuel bus 2" }).click();
  await expect(notes.getByText("Fuel bus 2")).toHaveCount(0);

  await section(page, "Home");
  await remote.getByRole("button", { name: "Screen off" }).click();
  await expect(remote.getByText("Office TV is turned off: it shows nothing.")).toBeVisible();
  await remote.getByRole("button", { name: "Turn screen on" }).click();
  await expect(remote.getByText("Office TV is turned off: it shows nothing.")).toHaveCount(0);
  // Every call carried the wall credential; none asked for anything else.
  expect(server.calls.every((c) => c.remote_token === TOKEN)).toBe(true);
  expect([...new Set(server.calls.map((c) => c.action))].sort()).toEqual(["blank", "message", "notes_add", "notes_delete", "notes_update", "rotation", "show", "wall_state"]);
  expect(errors).toEqual([]);
});

test("scenes: Opening, Busy day and Closing set the TV in one tap", async ({ page }) => {
  const server = wallServer();
  await open(page, server);
  const scenes = page.getByRole("region", { name: "TV remote" }).getByRole("group", { name: "Scenes" });
  await expect(scenes.getByRole("button")).toHaveText([/^Opening/, /^Busy day/, /^Closing/]);
  await scenes.getByRole("button", { name: "Opening" }).click();
  await expect.poll(() => server.calls.find((c) => c.action === "show")?.layout).toBe("briefing");
  await scenes.getByRole("button", { name: "Busy day" }).click();
  await expect.poll(() => server.calls.find((c) => c.action === "rotation")).toMatchObject({ layouts: ["dispatch", "pickups", "fleet", "calendar"], seconds: 60 });
  await scenes.getByRole("button", { name: "Closing" }).click();
  await expect.poll(() => server.calls.filter((c) => c.action === "show").at(-1)?.layout).toBe("report");
});

test("mark a part as used on a bus from the wall iPad, and undo a mistake", async ({ page }) => {
  const server = wallServer();
  await open(page, server);
  await section(page, "Office");
  const office = page.getByRole("region", { name: "Office" });
  await office.getByRole("tab", { name: "Parts" }).click();
  await office.getByLabel("Find the part").fill("brake");
  await expect(office.getByRole("list", { name: "Parts" }).getByRole("button")).toHaveCount(1);
  await office.getByRole("button", { name: /Front brake pads/ }).click();
  await office.getByRole("button", { name: "One more" }).click();
  await expect(office.getByLabel("Quantity used")).toHaveText("2");
  await office.getByLabel("Used on which bus").selectOption("v2");
  await office.getByLabel("What for (optional)").fill("Front brakes");
  await office.getByRole("button", { name: "Mark as used" }).click();
  expect(server.calls.find((c) => c.action === "part_use")).toMatchObject({ part_id: "p1", qty: 2, vehicle_id: "v2", note: "Front brakes" });
  await expect(office.getByText(/2 × Front brake pads on Bus 2 · Front brakes/)).toBeVisible();
  await expect(office.getByText("2 left")).toBeVisible();
  await office.getByRole("button", { name: "Undo 2 Front brake pads" }).click();
  expect(server.calls.find((c) => c.action === "part_use_undo")).toMatchObject({ use_id: expect.any(String) });
  await expect(office.getByText("Used recently")).toHaveCount(0);
  await expect(office.getByText("4 left")).toBeVisible();
});

test("outside office hours it says when the TV comes back; removed, it asks to pair again", async ({ page }) => {
  const server = wallServer();
  server.display.asleep = { until: new Date(Date.now() + 10 * 3_600_000).toISOString() };
  await open(page, server);
  const remote = page.getByRole("region", { name: "TV remote" });
  await expect(remote.getByText(/is off outside office hours until/)).toBeVisible();
  await remote.getByRole("button", { name: "Turn screen on" }).click();
  await expect(remote.getByText(/is off outside office hours/)).toHaveCount(0);
  expect(server.calls.find((c) => c.action === "blank")).toMatchObject({ blanked: false });
  await section(page, "Screens");
  server.ended = true;
  await remote.getByRole("button", { name: /^Calendar/ }).click();
  await expect(page.getByRole("heading", { name: "This iPad is no longer the TV remote" })).toBeVisible();
  await page.getByRole("button", { name: "Pair again" }).click();
  await expect(page.getByRole("heading", { name: "Make this iPad the TV remote" })).toBeVisible();
});

test("late bus with a call button, jobs (assign and done), buses, a message to the drivers and fuel", async ({ page }) => {
  const server = wallServer();
  server.late = [{ id: "j1", minutes_late: 20, title: "Airport pickup", from: "Airport", bus: "Bus 1", driver: "Kevin Charles", driver_phone: "+1 473 555 0101" }];
  const errors = await open(page, server);
  const late = page.getByRole("region", { name: "Late buses" });
  await expect(late).toContainText("Bus 1 is 20 min late for Airport pickup at Airport");
  await expect(late.getByRole("link", { name: "Call Kevin" })).toHaveAttribute("href", "tel:+14735550101");
  await section(page, "Office");
  const office = page.getByRole("region", { name: "Office" });

  await office.getByRole("tab", { name: /^Jobs/ }).click();
  await office.getByRole("button", { name: "Assign" }).first().click();
  await office.getByLabel("Bus").selectOption("v1");
  await office.getByLabel("Driver").selectOption("d2");
  await office.getByRole("button", { name: "Save" }).click();
  expect(server.calls.find((c) => c.action === "job_assign")).toMatchObject({ trip_id: "j1", vehicle_id: "v1", driver_id: "d2" });
  await expect(office.getByText(/Bus 1 · Ann Joseph/)).toBeVisible();
  await office.getByRole("button", { name: "Done" }).first().click();
  expect(server.calls.find((c) => c.action === "job_done")).toMatchObject({ trip_id: "j1" });
  await expect(office.getByText("Airport pickup")).toHaveCount(0);

  await office.getByRole("tab", { name: "Buses" }).click();
  await office.getByRole("button", { name: /Bus 1/ }).click();
  await expect(office.getByText(/Kevin Charles · in since/)).toBeVisible();
  await expect(office.getByText("43 km/h")).toBeVisible();
  await expect(office.getByRole("link", { name: "Call Kevin" })).toBeVisible();

  await office.getByRole("tab", { name: "Message drivers" }).click();
  await office.getByLabel("Message", { exact: true }).fill("Road closed at Grand Anse, use the back road");
  await office.getByRole("button", { name: "Send to every bus" }).click();
  expect(server.calls.find((c) => c.action === "drivers_message")).toMatchObject({ text: "Road closed at Grand Anse, use the back road" });
  expect(server.calls.find((c) => c.action === "drivers_message").vehicle_id).toBeUndefined();

  await office.getByRole("tab", { name: "Fuel" }).click();
  await office.getByLabel("Bus").selectOption("v2");
  await office.getByLabel("Litres").fill("45");
  await office.getByLabel("Cost (XCD)").fill("330");
  await office.getByLabel("Odometer (km)").fill("12500");
  await office.getByRole("button", { name: "Log fuel" }).click();
  expect(server.calls.find((c) => c.action === "fuel_add")).toMatchObject({ vehicle_id: "v2", litres: "45", cost: "330", odometer: "12500" });
  await expect(office.getByText(/45 L · \$330/)).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/wall-office.png` });

  await office.getByRole("tab", { name: "Notes" }).click();
  await office.getByRole("button", { name: "Dates" }).click();
  await office.getByLabel("New date").fill("Kevin's birthday");
  await office.getByLabel("Date", { exact: true }).fill("2027-03-14");
  await office.getByRole("button", { name: "Add", exact: true }).click();
  expect(server.calls.find((c) => c.action === "notes_add" && c.kind === "event")).toMatchObject({ text: "Kevin's birthday", date: "2027-03-14", repeat_yearly: true });
  expect(errors).toEqual([]);
});

test("welcome a visitor from the message panel", async ({ page }) => {
  const server = wallServer();
  await open(page, server);
  const remote = page.getByRole("region", { name: "TV remote" });
  await section(page, "Remote");
  await remote.getByRole("button", { name: /^Message/ }).click();
  await remote.getByRole("button", { name: "Welcome a visitor" }).click();
  await remote.getByLabel("Who to welcome on Office TV").fill("The Coyaba Resort team");
  await remote.getByRole("button", { name: "Show the welcome" }).click();
  expect(server.calls.find((c) => c.action === "message")).toMatchObject({ kind: "welcome", text: "The Coyaba Resort team", minutes: 60 });
});

test("open an app on the TV and play YouTube from a link", async ({ page }) => {
  const server = wallServer();
  server.display.tv_apps = [{ package: "com.google.android.youtube.tv", label: "YouTube" }, { package: "com.spotify.tv.android", label: "Spotify" }, { package: "org.videolan.vlc", label: "VLC" }];
  await open(page, server);
  const remote = page.getByRole("region", { name: "TV remote" });
  await section(page, "Remote");
  const apps = remote.getByRole("group", { name: "Apps on the TV" });
  await expect(apps.getByRole("button")).toHaveText(["YouTube", "Spotify", "VLC"]);
  await apps.getByRole("button", { name: "Spotify" }).click();
  expect(server.calls.find((c) => c.action === "command" && c.command === "open_app")).toMatchObject({ app: "com.spotify.tv.android" });
  await remote.getByRole("button", { name: /^YouTube link/ }).click();
  await remote.getByLabel("YouTube link: a song, a playlist or a video").fill("https://youtu.be/dQw4w9WgXcQ");
  await remote.getByRole("button", { name: "1 hour" }).click();
  await remote.getByRole("group", { name: "How it shows" }).getByRole("button", { name: "Behind the screens" }).click();
  await remote.getByRole("button", { name: "Play on the TV" }).click();
  expect(server.calls.find((c) => c.action === "video")).toMatchObject({ url: "https://youtu.be/dQw4w9WgXcQ", hours: 1, mode: "backdrop" });
  await section(page, "Home");
  await expect(remote.getByText(/YouTube is playing on the TV until/)).toBeVisible();
  await remote.getByRole("button", { name: "Stop the video" }).click();
  await expect(remote.getByText(/YouTube is playing on the TV until/)).toHaveCount(0);
});

test("the playback pad presses play, skip, seek and volume on the TV", async ({ page }) => {
  const server = wallServer();
  await open(page, server);
  await section(page, "Remote");
  const play = page.getByRole("region", { name: "TV remote" }).getByRole("region", { name: "Playback" });
  const keys = () => server.calls.filter((c) => c.action === "tv_key").map((c) => c.key);
  for (const name of ["Play or pause", "Next", "Previous", "Rewind", "Fast-forward", "Volume up", "Volume up", "Volume down", "Mute"]) await play.getByRole("button", { name, exact: true }).click();
  await expect.poll(keys).toEqual(["play_pause", "next", "previous", "rewind", "forward", "volume_up", "volume_up", "volume_down", "mute"]);
  // Pressing never locks the pad and never opens a pop-up.
  await expect(play.getByRole("button", { name: "Volume up" })).toBeEnabled();
  expect(server.calls.every((c) => c.remote_token === TOKEN)).toBe(true);
});

test("an airport board goes on the TV full screen", async ({ page }) => {
  const server = wallServer();
  await open(page, server);
  await section(page, "Remote");
  const boards = page.getByRole("region", { name: "TV remote" }).getByRole("group", { name: "Airport boards on the TV" });
  await expect(boards.getByRole("button")).toHaveCount(4);
  await boards.getByRole("button", { name: /^Flightradar24/ }).click();
  expect(server.calls.find((c) => c.action === "command")).toMatchObject({ command: "web", board: "fr24" });
});

test("alerts can float over YouTube on the TV, and each airport board can also open on the iPad", async ({ page }) => {
  const server = wallServer();
  await open(page, server);
  const remote = page.getByRole("region", { name: "TV remote" });
  const tile = remote.getByRole("button", { name: /^Alerts over YouTube/ });
  await tile.click();
  await expect(tile).toHaveAttribute("aria-pressed", "true");
  expect(server.calls.find((c) => c.action === "tv_overlay")).toMatchObject({ on: true, hours: 4 });
  await tile.click();
  await expect(tile).toHaveAttribute("aria-pressed", "false");
  expect(server.calls.filter((c) => c.action === "tv_overlay").at(-1)).toMatchObject({ on: false });
  await section(page, "Remote");
  const here = remote.getByRole("link", { name: "Open FlightAware on this iPad" });
  await expect(here).toHaveAttribute("href", "https://www.flightaware.com/live/airport/TGPY");
  await expect(here).toHaveAttribute("target", "_blank");
});
