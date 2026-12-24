import { test, expect } from "@playwright/test";
import { fleetData, mockFleet } from "./helpers/fleetFixture.js";

// Sign-up day at a hotel: two helpers, each on their own device, work from
// the same list. One shared fake server stands in for nfcCards, so what one
// helper does shows up on the other's screen on its next refresh.

function hotelServer(companyName, joinCode) {
  const people = [
    { key: "contact:ana", ref: "email:ana@test.local", name: "Ana Joseph", email: "ana@test.local", phone: "473-555-0101", registered: true, app: "", pickup: false, pickup_name: "", card: "" },
    { key: "contact:ben", ref: "email:ben@test.local", name: "Ben Charles", email: "ben@test.local", phone: "473-555-0102", registered: false, app: "", pickup: false, pickup_name: "", card: "" },
    { key: "contact:cal", ref: "email:cal@test.local", name: "Cal Noel", email: "cal@test.local", registered: true, app: "alerts", pickup: true, pickup_name: "Grand Anse", card: "issued", card_tail: "7C1B" },
  ];
  const claims = new Map();
  const find = (ref) => people.find((p) => p.ref === ref);
  return {
    people,
    handle(body, helper) {
      switch (body.action) {
        case "signup_state":
          return { status: 200, json: { company: { id: "a", name: companyName, join_code: joinCode }, me: helper.name, buses: this.buses || [], day: this.day || null, history: [],
            people: people.map((p) => { const c = claims.get(p.ref); return { ...p, helper: c ? { name: c.name, mine: c.id === helper.id } : null }; }) } };
        case "signup_claim": {
          const c = claims.get(body.person_ref);
          if (body.release) { if (c?.id === helper.id || body.take_over) claims.delete(body.person_ref); return { status: 200, json: { ok: true } }; }
          if (c && c.id !== helper.id && !body.take_over) return { status: 409, json: { ok: false, code: "taken", helper_name: c.name, error: `${c.name} is already helping.` } };
          claims.set(body.person_ref, helper);
          return { status: 200, json: { ok: true } };
        }
        case "signup_remove": {
          const i = people.findIndex(p => p.ref === body.person_ref);
          if (i < 0) return { status: 404, json: { error: "Passenger not found" } };
          people.splice(i, 1); claims.delete(body.person_ref);
          return { status: 200, json: { ok: true } };
        }
        case "signup_edit": {
          const person = find(body.person_ref);
          if (!person) return { status: 404, json: { error: "Passenger not found" } };
          if (person.registered && body.email.toLowerCase() !== person.email.toLowerCase()) return { status: 409, json: { error: "Change their sign-in email through their account instead" } };
          person.name = body.name;
          person.email = body.email.toLowerCase();
          person.phone = body.phone;
          person.ref = person.email ? `email:${person.email}` : person.key;
          return { status: 200, json: { ok: true, person_ref: person.ref } };
        }
        case "set_bus": {
          const p = people.find((x) => x.key === body.person_key);
          const bus = (this.buses || []).find((b) => b.id === body.vehicle_id);
          p.vehicle_id = bus?.id || ""; p.bus = bus?.name || "";
          return { status: 200, json: { ok: true, person_key: p.key } };
        }
        case "signup_app": find(body.person_ref).app = body.has_app ? "ticked" : ""; return { status: 200, json: { ok: true } };
        case "signup_import":
          for (const row of body.rows) people.push({ key: `contact:${row.name}`, ref: row.email ? `email:${row.email}` : `contact:${row.name}`, name: row.name, email: row.email, registered: false, app: "", pickup: false, card: "" });
          return { status: 200, json: { ok: true, added: body.rows.length, skipped: [] } };
        case "issue": {
          const p = people.find((x) => x.key === body.person_key);
          p.card = "issued"; p.card_tail = body.uid.slice(-4);
          return { status: 200, json: { ok: true, sent_to_bus: 0 } };
        }
        case "signup_end_day": this.ended = true; this.day = null; return { status: 200, json: { ok: true, ipads: 2 } };
        default: return { status: 400, json: { error: "Unknown action" } };
      }
    },
  };
}

async function helperDevice(browser, server, helper, viewport) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const data = fleetData();
  await mockFleet(page, { role: "admin", data });
  // Registered after the fleet mock, so it answers nfcCards first.
  await page.route("**/functions/v1/nfcCards", async (route) => {
    const { status, json } = server.handle(route.request().postDataJSON(), helper);
    await route.fulfill({ status, json });
  });
  await page.goto("/admin/signup-day");
  return { context, page };
}

test("two helpers on different devices share one live sign-up list", async ({ browser }) => {
  test.setTimeout(90_000);
  const data = fleetData();
  const server = hotelServer(data.company.name, data.company.access_code);
  const laptop = await helperDevice(browser, server, { id: "kerry", name: "Kerry" }, { width: 1280, height: 800 });
  const phone = await helperDevice(browser, server, { id: "jahvon", name: "Jahvon" }, { width: 390, height: 844 });

  for (const { page } of [laptop, phone]) {
    await expect(page.getByText("1 of 3 all set")).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole("button", { name: /Ben Charles/ })).toBeVisible();
  }
  expect(await phone.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await laptop.page.screenshot({ path: "/tmp/tt-signup-laptop.png" });
  await phone.page.screenshot({ path: "/tmp/tt-signup-phone.png" });

  // Kerry opens Ben on the laptop: that marks Ben as Kerry's.
  await laptop.page.getByRole("button", { name: /Ben Charles/ }).click();
  const sheet = laptop.page.getByRole("dialog", { name: "Ben Charles" });
  await expect(sheet.getByText("You're helping Ben.")).toBeVisible();
  await expect(sheet.getByAltText(/QR code to join/)).toBeVisible();
  await laptop.page.screenshot({ path: "/tmp/tt-signup-person.png" });

  // Jahvon's phone shows it on its next refresh, and Ben is no longer in To do.
  await expect(phone.page.getByRole("button", { name: /Ben Charles/ })).toHaveCount(0, { timeout: 8000 });
  await phone.page.getByRole("button", { name: /^Everyone/ }).click();
  await expect(phone.page.getByRole("button", { name: /Ben Charles.*Kerry is helping/ })).toBeVisible();
  await phone.page.getByRole("button", { name: /Ben Charles/ }).click();
  const phoneSheet = phone.page.getByRole("dialog", { name: "Ben Charles" });
  await expect(phoneSheet.getByText("is helping Ben.")).toBeVisible();
  await expect(phoneSheet.getByRole("button", { name: "Take over" })).toBeVisible();
  await phone.page.screenshot({ path: "/tmp/tt-signup-phone-person.png" });
  await phone.page.keyboard.press("Escape");

  // Kerry ticks the app and types Ben's card number (no reader on this laptop).
  await sheet.getByRole("switch", { name: "Ben has the app" }).click();
  await sheet.getByRole("button", { name: "Give card" }).click();
  await sheet.getByLabel("Card number").fill("04:A2:1B:7C");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByText("Card saved for Ben.")).toBeVisible();
  expect(server.people.find((p) => p.name === "Ben Charles")).toMatchObject({ app: "ticked", card: "issued", card_tail: "1B7C" });
  await sheet.getByRole("button", { name: "Set pickup spot" }).click();
  await expect(laptop.page.getByRole("dialog", { name: "Pickup spot for Ben Charles" })).toBeVisible();
  await laptop.page.keyboard.press("Escape");

  // Jahvon imports the rest of the hotel's list from a spreadsheet on the phone.
  await phone.page.getByRole("button", { name: "Import list" }).click();
  const dialog = phone.page.getByRole("dialog", { name: /staff list/ });
  await dialog.getByLabel("Staff list").fill("Name\tEmail\nDee Pierre\tdee@test.local\nEli Mark\teli@test.local\n");
  await expect(dialog.getByText("2 people found")).toBeVisible();
  await dialog.getByRole("button", { name: "Add 2 to the list" }).click();
  await expect(dialog.getByText("Added 2 people.")).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(laptop.page.getByText("1 of 5 all set")).toBeVisible({ timeout: 8000 });

  // The QR for the table.
  await laptop.page.keyboard.press("Escape");
  await laptop.page.getByRole("button", { name: "Table QR" }).click();
  await expect(laptop.page.getByRole("dialog", { name: "Table QR code" }).getByAltText(/QR code to join/)).toBeVisible();

  await laptop.context.close();
  await phone.context.close();
});


test("helpers can remove a mistaken sign-up entry after confirmation", async ({ browser }) => {
  const server = hotelServer("Hotel A", "JOIN12345678");
  const { context, page } = await helperDevice(browser, server, { id: "helper", name: "Helper" }, { width: 1280, height: 800 });
  await page.getByRole("button", { name: /Ben Charles/ }).click();
  const sheet = page.getByRole("dialog", { name: "Ben Charles" });
  await expect(sheet.getByRole("button", { name: "Remove passenger" })).toBeEnabled();
  await sheet.getByRole("button", { name: "Remove passenger" }).click();
  const confirmation = page.getByRole("alertdialog");
  await confirmation.getByRole("button", { name: "Remove and delete login", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Ben Charles/ })).toHaveCount(0);
  expect(server.people.some(p => p.name === "Ben Charles")).toBe(false);
  await context.close();
});

test("helpers can correct a staff member's name, email and phone number", async ({ browser }) => {
  const server = hotelServer("Hotel A", "JOIN12345678");
  const { context, page } = await helperDevice(browser, server, { id: "helper", name: "Helper" }, { width: 1280, height: 800 });
  await page.getByRole("button", { name: /Ben Charles/ }).click();
  const sheet = page.getByRole("dialog", { name: "Ben Charles" });
  await sheet.getByRole("button", { name: "Edit contact details" }).click();
  await sheet.getByLabel("Name", { exact: true }).fill("Ben Charles Jr");
  await sheet.getByLabel("Email", { exact: true }).fill("ben.corrected@test.local");
  await sheet.getByLabel("Phone number", { exact: true }).fill("473-555-0199");
  await sheet.getByRole("button", { name: "Save details" }).click();
  const updatedSheet = page.getByRole("dialog", { name: "Ben Charles Jr" });
  await expect(updatedSheet).toBeVisible();
  await expect(updatedSheet.getByText("ben.corrected@test.local, 473-555-0199")).toBeVisible();
  expect(server.people.find((p) => p.key === "contact:ben")).toMatchObject({
    ref: "email:ben.corrected@test.local", name: "Ben Charles Jr", email: "ben.corrected@test.local", phone: "473-555-0199",
  });
  await context.close();
});

test("registered staff can correct contact details without changing their sign-in email", async ({ browser }) => {
  const server = hotelServer("Hotel A", "JOIN12345678");
  const { context, page } = await helperDevice(browser, server, { id: "helper", name: "Helper" }, { width: 1280, height: 800 });
  await page.getByRole("button", { name: /Ana Joseph/ }).click();
  const sheet = page.getByRole("dialog", { name: "Ana Joseph" });
  await sheet.getByRole("button", { name: "Edit contact details" }).click();
  await expect(sheet.getByLabel("Email", { exact: true })).toBeDisabled();
  await expect(sheet.getByText("Their sign-in email can only be changed through their account.")).toBeVisible();
  await context.close();
});

test("passenger directory assigns a company with confirmation", async ({ page }) => {
  const data = fleetData();
  await mockFleet(page, { role: "admin", data });
  let assignment;
  const person = { key: "contact:walk-in", source: "contact", id: "walk-in", type: "staff", name: "Walk In", directory_type: "passenger", company_id: "" };
  await page.route("**/functions/v1/nfcCards", route => {
    const body = route.request().postDataJSON();
    if (body.action === "set_company") {
      assignment = body; person.company_id = body.company_id;
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: { people: [person], vehicles: [] } });
  });
  await page.goto("/admin/directory");
  await page.getByRole("button", { name: "Open Walk In", exact: true }).click();
  await page.getByRole("combobox", { name: "Company for Walk In", exact: true }).click();
  await page.getByRole("option", { name: data.company.name, exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Assign company", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Company for Walk In", exact: true })).toContainText(data.company.name);
  expect(assignment).toMatchObject({ action: "set_company", person_key: "contact:walk-in", company_id: data.company.id });
});

test("the pickup step suggests the bus whose route passes the spot, one tap away", async ({ browser }) => {
  const server = hotelServer("Hotel A", "JOIN12345678");
  server.buses = [
    { id: "bus-hills", name: "Bus Hills", route: { id: "r2", name: "Hills", path: [{ lat: 12.08, lng: -61.76 }, { lat: 12.08, lng: -61.74 }] } },
    { id: "bus-coast", name: "Bus Coast", route: { id: "r1", name: "Coast road", path: [{ lat: 12.03, lng: -61.76 }, { lat: 12.03, lng: -61.74 }] } },
  ];
  Object.assign(server.people.find((p) => p.name === "Ana Joseph"), { pickup: true, pickup_name: "Coast stop", pickup_lat: 12.0305, pickup_lng: -61.75, vehicle_id: "", bus: "" });
  const { context, page } = await helperDevice(browser, server, { id: "helper", name: "Helper" }, { width: 390, height: 844 });
  await page.getByRole("button", { name: /Ana Joseph/ }).click();
  const sheet = page.getByRole("dialog", { name: "Ana Joseph" });
  await expect(sheet.getByText("Coast road passes Ana's pickup spot", { exact: false })).toBeVisible();
  if (process.env.TT_SHOT) await page.screenshot({ path: process.env.TT_SHOT.replace(".png", "-before.png") });
  await sheet.getByRole("button", { name: "Put Ana on Bus Coast" }).click();
  await expect(sheet.getByText("Ana rides Bus Coast.")).toBeVisible();
  expect(server.people.find((p) => p.name === "Ana Joseph").vehicle_id).toBe("bus-coast");
  await expect(sheet.getByRole("button", { name: "Put Ana on Bus Coast" })).toHaveCount(0);
  if (process.env.TT_SHOT) await page.screenshot({ path: process.env.TT_SHOT });
  await context.close();
});

test("the map shows everyone's pickup spots and opens a person from their pin", async ({ browser }) => {
  const server = hotelServer("Hotel A", "JOIN12345678");
  server.buses = [{ id: "bus-coast", name: "Bus Coast", route: { id: "r1", name: "Coast road", path: [{ lat: 12.03, lng: -61.76 }, { lat: 12.03, lng: -61.74 }] } }];
  Object.assign(server.people.find((p) => p.name === "Ana Joseph"), { pickup: true, pickup_name: "Coast stop", pickup_lat: 12.0305, pickup_lng: -61.75, vehicle_id: "", bus: "" });
  Object.assign(server.people.find((p) => p.name === "Ben Charles"), { pickup: true, pickup_name: "Hill stop", pickup_lat: 12.04, pickup_lng: -61.745, vehicle_id: "bus-coast", bus: "Bus Coast" });
  const { context, page } = await helperDevice(browser, server, { id: "helper", name: "Helper" }, { width: 390, height: 844 });
  await page.getByRole("group", { name: "Layout" }).getByRole("button", { name: "Map" }).click();
  await expect(page.getByRole("button", { name: "Ana Joseph: Coast stop, needs a bus" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ben Charles: Hill stop, rides Bus Coast" })).toBeVisible();
  await expect(page.getByLabel("Map key")).toContainText("Coast road (Bus Coast)");
  await expect(page.getByLabel("Map key")).toContainText("Needs a bus (1)");
  if (process.env.TT_SHOT) { await page.getByLabel("Map key").scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.TT_SHOT }); }
  await page.getByRole("button", { name: "Ana Joseph: Coast stop, needs a bus" }).click();
  await expect(page.getByRole("dialog", { name: "Ana Joseph" })).toBeVisible();
  await context.close();
});

test("Sign-up iPads: add one by QR, watch typing live, and choose what it shows", async ({ browser }) => {
  const server = hotelServer("Hotel A", "JOIN12345678");
  const { context, page } = await helperDevice(browser, server, { id: "helper", name: "Helper" }, { width: 1280, height: 900 });
  const sent = [];
  const kiosk = { id: "ipad-1", label: "Sign-up iPad 1", paired: true, online: true, screen: { kind: "none" }, live: { step: "details", draft: { name: "Ana Jo", email: "ana@test.invalid" } } };
  await page.route("**/functions/v1/signupKiosk", async (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    if (body.action === "list") return route.fulfill({ json: { kiosks: [kiosk] } });
    if (body.action === "pair_start") return route.fulfill({ json: { device_id: "ipad-2", pairing_code: "ABCDEFGHJK12", expires_at: new Date(Date.now() + 900000).toISOString() } });
    if (body.action === "screen") { kiosk.screen = body.screen; return route.fulfill({ json: { ok: true } }); }
    return route.fulfill({ json: { ok: true } });
  });
  // The iPads fold away behind one button; it says how many are online.
  await page.getByRole("button", { name: /^Sign-up iPads/ }).click();
  const panel = page.getByRole("region", { name: "Sign-up iPads" });
  await expect(panel.getByText("Typing their details")).toBeVisible();
  await expect(panel.getByText("Ana Jo")).toBeVisible();
  await panel.getByRole("button", { name: "Add an iPad" }).click();
  await expect(panel.getByRole("img", { name: "QR to connect a sign-up iPad" })).toBeVisible();
  await panel.getByRole("button", { name: "Show company code" }).click();
  await expect.poll(() => sent.find((b) => b.action === "screen")?.screen).toEqual({ kind: "company_code" });
  await expect(panel.getByText("Showing: Company code")).toBeVisible();
  await panel.getByLabel("Message for Sign-up iPad 1").fill("Please see the desk");
  await panel.getByRole("button", { name: "Show", exact: true }).click();
  await expect.poll(() => sent.filter((b) => b.action === "screen").at(-1)?.screen).toEqual({ kind: "message", text: "Please see the desk" });
  // Ana is typing on the iPad: she is at the top of To do, then pops up as signed up.
  await expect(page.getByText("Signing up now on Sign-up iPad 1 · Typing their details")).toBeVisible();
  kiosk.live = { step: "codes", draft: { name: "Ana Jo", email: "ana@test.invalid" } };
  await expect(page.getByText("Ana Jo signed up", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Signing up now on Sign-up iPad 1 · Looking at their codes")).toBeVisible();
  if (process.env.TT_SHOT_DIR) await page.screenshot({ path: `${process.env.TT_SHOT_DIR}/admin-todo.png` });
  kiosk.live = { step: "details", draft: { name: "Ana Jo", email: "ana@test.invalid" } };
  // They tapped Call the desk on the iPad.
  kiosk.live = { ...kiosk.live, help: true };
  await expect(panel.getByRole("alert")).toContainText("Needs help: Ana Jo", { timeout: 15_000 });
  await panel.getByRole("button", { name: "I'm on my way" }).click();
  await expect.poll(() => sent.filter((b) => b.action === "screen").at(-1)?.screen).toEqual({ kind: "message", text: "Someone from the desk is on the way" });
  await context.close();
});

test("Sign-up iPads: upload a video for the iPads to play", async ({ browser }) => {
  const server = hotelServer("Hotel A", "JOIN12345678");
  const { context, page } = await helperDevice(browser, server, { id: "helper", name: "Helper" }, { width: 1280, height: 900 });
  let videos = [];
  const added = [];
  await page.route("**/functions/v1/integrations", (route) => route.fulfill({ json: { file_uri: "https://example.supabase.co/storage/v1/object/sign/private/uploads/2026-11/0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0.mp4?token=t" } }));
  await page.route("**/functions/v1/signupKiosk", async (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "list") return route.fulfill({ json: { kiosks: [] } });
    if (body.action === "videos") return route.fulfill({ json: { videos } });
    if (body.action === "video_add") { added.push(body); videos = [{ uri: body.file_uri, name: body.name, url: "https://example.invalid/v.mp4" }]; return route.fulfill({ json: { videos } }); }
    return route.fulfill({ json: { ok: true } });
  });
  // The iPads fold away behind one button; it says how many are online.
  await page.getByRole("button", { name: /^Sign-up iPads/ }).click();
  const panel = page.getByRole("region", { name: "Sign-up iPads" });
  await expect(panel.getByText("No videos yet.")).toBeVisible();
  await panel.getByLabel("Upload a video for the iPads").setInputFiles({ name: "Welcome clip.mp4", mimeType: "video/mp4", buffer: Buffer.from("not really a video") });
  await expect(panel.getByRole("status")).toContainText("Welcome clip added. The iPads start playing it within a few minutes.");
  await expect(panel.getByText("New", { exact: true })).toBeVisible();
  if (process.env.TT_SHOT_DIR) await page.screenshot({ path: `${process.env.TT_SHOT_DIR}/video-added.png` });
  expect(added[0]).toMatchObject({ company_id: "a", name: "Welcome clip", file_uri: expect.stringContaining("/uploads/2026-11/0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0.mp4") });
  await context.close();
});

test("Sign-up iPads: a video that can't be added says so in the box", async ({ browser }) => {
  const server = hotelServer("Hotel A", "JOIN12345678");
  const { context, page } = await helperDevice(browser, server, { id: "helper", name: "Helper" }, { width: 1280, height: 900 });
  await page.route("**/functions/v1/integrations", (route) => route.fulfill({ json: { file_uri: "https://example.supabase.co/storage/v1/object/sign/private/uploads/2026-11/0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0.mp4?token=t" } }));
  await page.route("**/functions/v1/signupKiosk", async (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "list") return route.fulfill({ json: { kiosks: [] } });
    if (body.action === "videos") return route.fulfill({ json: { videos: [] } });
    if (body.action === "video_add") return route.fulfill({ status: 400, json: { error: "At most 10 videos. Remove one first." } });
    return route.fulfill({ json: { ok: true } });
  });
  // The iPads fold away behind one button; it says how many are online.
  await page.getByRole("button", { name: /^Sign-up iPads/ }).click();
  const panel = page.getByRole("region", { name: "Sign-up iPads" });
  await expect(panel.getByText("No videos yet.")).toBeVisible();
  await panel.getByLabel("Upload a video for the iPads").setInputFiles({ name: "Welcome clip.mp4", mimeType: "video/mp4", buffer: Buffer.from("not really a video") });
  await expect(panel.getByRole("alert")).toContainText("Couldn't add Welcome clip. At most 10 videos. Remove one first.");
  if (process.env.TT_SHOT_DIR) await page.screenshot({ path: `${process.env.TT_SHOT_DIR}/video-failed.png` });
  // Not a video at all: said in the box, nothing uploaded.
  await panel.getByLabel("Upload a video for the iPads").setInputFiles({ name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF") });
  await expect(panel.getByRole("alert")).toContainText("notes.pdf isn't a video the iPads can play");
  await context.close();
});

test("Sign-up iPads: approve a waiting sign-up, set the staff number rules, and end the day", async ({ browser }) => {
  const server = hotelServer("Hotel A", "JOIN12345678");
  server.day = { id: "day-1", name: "December sign-up", active: true, started_at: "2026-12-20T08:00:00Z" };
  const { context, page } = await helperDevice(browser, server, { id: "helper", name: "Helper" }, { width: 1280, height: 900 });
  const sent = [];
  let waiting = [{ id: "w1", name: "Dee Mark", email: "dee@test.invalid", employee_id: "X77", reason: "not_on_list", device_id: "ipad-1" }];
  let rules = { check: "off", approval: false, staff_ids: [] };
  const kiosk = { id: "ipad-1", label: "Sign-up iPad 1", paired: true, online: true, screen: { kind: "none" }, live: { step: "waiting", draft: { name: "Dee Mark" } } };
  await page.route("**/functions/v1/signupKiosk", async (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    if (body.action === "list") return route.fulfill({ json: { kiosks: [kiosk], open: !server.ended, waiting } });
    if (body.action === "rules") return route.fulfill({ json: rules });
    if (body.action === "save_rules") { rules = { check: body.check ?? rules.check, approval: body.approval ?? rules.approval, staff_ids: body.staff_ids !== undefined ? String(body.staff_ids).split(/\n/).filter(Boolean) : rules.staff_ids }; return route.fulfill({ json: rules }); }
    if (body.action === "approve") { waiting = []; return route.fulfill({ json: { ok: true } }); }
    if (body.action === "videos") return route.fulfill({ json: { videos: [] } });
    return route.fulfill({ json: { ok: true } });
  });
  // Folded away, the iPads button still says someone is waiting.
  await expect(page.getByRole("button", { name: /^Sign-up iPads/ })).toContainText("1 waiting for approval");
  await page.getByRole("button", { name: /^Sign-up iPads/ }).click();
  const panel = page.getByRole("region", { name: "Sign-up iPads" });
  const queue = panel.getByRole("region", { name: "Waiting for approval" });
  await expect(queue).toContainText("Dee Mark");
  await expect(queue).toContainText("Staff number not on the list");
  await expect(panel.getByText("Waiting for you to approve them")).toBeVisible();
  if (process.env.TT_SHOT_DIR) await page.screenshot({ path: `${process.env.TT_SHOT_DIR}/ipad-approval.png` });
  await queue.getByRole("button", { name: "Approve" }).click();
  await expect.poll(() => sent.find((b) => b.action === "approve")).toMatchObject({ person_id: "w1", approve: true });
  await expect(queue).toHaveCount(0);
  // The staff number list and how it's checked.
  await panel.getByText("Who can sign up on the iPads").click();
  await panel.getByLabel(/The hotel's staff numbers/).fill("E1024\nE1025");
  await panel.getByRole("button", { name: "Save staff numbers" }).click();
  await expect.poll(() => sent.find((b) => b.action === "save_rules" && b.staff_ids)).toMatchObject({ company_id: "a", staff_ids: "E1024\nE1025" });
  await panel.getByRole("button", { name: "Only people on the list" }).click();
  await expect.poll(() => sent.find((b) => b.action === "save_rules" && b.check)).toMatchObject({ check: "require" });
  await expect(panel.getByText(/can't sign up on an iPad/)).toBeVisible();
  if (process.env.TT_SHOT_DIR) await page.screenshot({ path: `${process.env.TT_SHOT_DIR}/ipad-rules.png` });
  // End the day: the iPads stop.
  await page.getByRole("button", { name: "End sign-up day" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "End sign-up day" }).click();
  await expect.poll(() => server.ended).toBe(true);
  await expect(page.getByText("2 iPads were disconnected. The list is saved in history.")).toBeVisible();
  await expect(panel.getByText("Sign-up is closed on the iPads until you start a sign-up day.")).toBeVisible();
  await context.close();
});
