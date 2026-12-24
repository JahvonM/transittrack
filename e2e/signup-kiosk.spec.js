import fs from "node:fs";
import { test, expect } from "@playwright/test";

// A sign-up day iPad: connects from the QR link, staff sign up on it, the
// admin's live view gets what they type, and the admin chooses what it shows.
const PAIR = "ABCDEFGHJK12";
const TOKEN = "f".repeat(64);

async function ipad(page) {
  const s = { calls: [], screen: { kind: "none" }, registered: null };
  await page.route("https://api.mapbox.com/**", (r) => r.fulfill({ status: 404, body: "" }));
  await page.route("**/api/**", async (route) => {
    const url = route.request().url();
    let body = {};
    try { body = route.request().postDataJSON() || {}; } catch { /* not JSON */ }
    if (url.includes("/functions/v1/pairKioskDevice")) {
      s.calls.push({ pair: body });
      return route.fulfill({ json: body.pairing_code === PAIR ? { device_id: "ipad-1", device_token: TOKEN, kiosk_type: "signup" } : { error: "Invalid" } });
    }
    if (url.includes("/functions/v1/signupKiosk")) {
      s.calls.push(body);
      if (body.device_id !== "ipad-1" || body.device_token !== TOKEN) return route.fulfill({ status: 401, json: { error: "Not connected", code: "NOT_PAIRED" } });
      if (body.action === "state") return route.fulfill({ json: { open: s.open !== false, hotel: { name: s.hotel || "Hotel A" }, screen: s.screen, videos_at: "v1", videos: body.with_videos ? (s.videos || []) : undefined } });
      if (body.action === "live") return route.fulfill({ json: { ok: true } });
      if (body.action === "register") { s.registered = body; if (s.wait) return route.fulfill({ json: { ok: true, waiting: true, person_ref: "email:ana@test.invalid" } }); return route.fulfill({ json: { ok: true, person_ref: "email:ana@test.invalid", sign_in_code: s.noCode ? undefined : "K7QM-4P2X", existing: !!s.noCode, company_code: s.companyCode || "JOIN12345678", photo: !!s.photo } }); }
      if (body.action === "check") return route.fulfill({ json: s.answer === "approved" ? { ok: true, person_ref: "email:ana@test.invalid", sign_in_code: "K7QM-4P2X", company_code: "JOIN12345678", photo: true } : s.answer === "refused" ? { refused: true } : { waiting: true } });
      if (body.action === "photo") { s.photo_data = body.photo_data; return route.fulfill({ json: { ok: true, photo_url: "https://files.test/face.jpg" } }); }
      if (body.action === "pickup") return route.fulfill({ json: { ok: true } });
    }
    if (url.includes("/functions/v1/")) return route.fulfill({ json: {} });
    return route.fulfill({ json: { id: "test-app", public_settings: { authentication_required: false } } });
  });
  return s;
}

test("an iPad connects from the QR, and staff sign up with both codes shown", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 }); // iPad
  const s = await ipad(page);
  await page.goto(`/kiosk/signup#pair=${PAIR}`);
  await expect(page.getByRole("button", { name: /Get your staff bus/ })).toBeVisible();
  expect(s.calls.find((c) => c.pair)?.pair).toMatchObject({ pairing_code: PAIR });
  // The pairing code leaves the address bar.
  expect(new URL(page.url()).hash).toBe("");
  await expect(page.getByText("Hotel A staff")).toBeVisible();
  // Added to the Home Screen, it is its own full-screen app that opens here.
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", /\/signup\.webmanifest/);
  const manifest = await (await page.request.get("/signup.webmanifest")).json();
  expect(manifest).toMatchObject({ start_url: "/kiosk/signup", display: "standalone", short_name: "Sign-up" });

  if (process.env.TT_SHOT) { await page.waitForTimeout(2000); await page.screenshot({ path: `${process.env.TT_SHOT}-1-welcome.png` }); }
  await page.getByRole("button", { name: /Get your staff bus/ }).click();
  await page.getByLabel("Full name").fill("Ana Joseph");
  // The email ending is a tap away, and a slip gets caught.
  await page.getByLabel("Email address").fill("ana@g");
  await page.getByRole("button", { name: "@gmail.com" }).click();
  await expect(page.getByLabel("Email address")).toHaveValue("ana@gmail.com");
  await page.getByLabel("Email address").fill("ana@gmial.com");
  await page.getByRole("button", { name: "Did you mean ana@gmail.com?" }).click();
  await expect(page.getByLabel("Email address")).toHaveValue("ana@gmail.com");
  if (process.env.TT_SHOT) { await page.getByLabel("Email address").fill("ana@"); await page.waitForTimeout(800); await page.screenshot({ path: `${process.env.TT_SHOT}-1b-details.png` }); }
  await page.getByLabel("Email address").fill("ana@test.invalid");
  // What they type reaches the admin's live view.
  await expect.poll(() => s.calls.filter((c) => c.action === "live").at(-1)?.draft).toMatchObject({ name: "Ana Joseph", email: "ana@test.invalid" });
  expect(s.calls.filter((c) => c.action === "live").at(-1).step).toBe("details");
  await page.getByRole("button", { name: "Next", exact: true }).click();

  await expect(page.getByText("K7QM-4P2X")).toBeVisible();
  await expect(page.getByText("JOIN12345678")).toBeVisible();
  await expect(page.getByRole("img", { name: "QR code to sign in on your phone" })).toBeVisible();
  await expect(page.getByRole("img", { name: "QR code to join Hotel A" }).first()).toBeVisible();
  if (process.env.TT_SHOT) { await page.waitForTimeout(1500); await page.screenshot({ path: `${process.env.TT_SHOT}-2-codes.png` }); }
  expect(s.registered).toMatchObject({ name: "Ana Joseph", email: "ana@test.invalid" });
  await page.getByRole("button", { name: /your pickup spot/ }).click();
  await expect(page.getByRole("heading", { name: "Where should the bus pick you up?" })).toBeVisible();
  // A quick name, then their own words after it.
  await page.getByRole("button", { name: "Church", exact: true }).click();
  await expect(page.getByLabel("Name for this spot")).toHaveValue("Church ");
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page.getByRole("heading", { name: "You're signed up, Ana" })).toBeVisible();
  await expect(page.getByRole("img", { name: /QR code to join Hotel A/ })).toBeVisible();
  await expect(page.getByText(/Back to the start in \d+:\d\d/)).toBeVisible();
  if (process.env.TT_SHOT) { await page.waitForTimeout(1200); await page.screenshot({ path: `${process.env.TT_SHOT}-4-done.png` }); }
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByRole("button", { name: /Get your staff bus/ })).toBeVisible();
});

test("the admin puts the company code or a message on the iPad", async ({ page }) => {
  const s = await ipad(page);
  await page.goto(`/kiosk/signup#pair=${PAIR}`);
  await expect(page.getByRole("button", { name: /Get your staff bus/ })).toBeVisible();
  s.screen = { kind: "company_code", company_code: "JOIN12345678", at: "1" };
  await expect(page.getByRole("dialog", { name: "Message from the sign-up desk" })).toContainText("JOIN12345678");
  if (process.env.TT_SHOT) { await page.waitForTimeout(1200); await page.screenshot({ path: `${process.env.TT_SHOT}-3-company-code.png` }); }
  s.screen = { kind: "message", text: "Please see the desk", at: "2" };
  await expect(page.getByRole("dialog")).toContainText("Please see the desk");
  s.screen = { kind: "none", at: "3" };
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Call the desk flags the iPad for the admin, and their answer clears it", async ({ page }) => {
  const s = await ipad(page);
  await page.goto(`/kiosk/signup#pair=${PAIR}`);
  await page.getByRole("button", { name: /Get your staff bus/ }).click();
  await page.getByRole("button", { name: "Call the desk" }).click();
  await expect.poll(() => s.calls.filter((c) => c.action === "live").at(-1)?.help).toBe(true);
  await expect(page.getByRole("button", { name: /Someone from the desk is coming/ })).toBeVisible();
  s.screen = { kind: "message", text: "Someone from the desk is on the way", at: "9" };
  await expect(page.getByRole("dialog")).toContainText("on the way");
  await expect.poll(() => s.calls.filter((c) => c.action === "live").at(-1)?.help).toBe(false);
  await expect(page.getByRole("button", { name: "Call the desk" })).toBeVisible();
});

test("held sideways, nothing on the welcome screen overlaps", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 740 }); // iPad landscape, browser bars showing
  const s = await ipad(page);
  s.hotel = "Six Senses/Intercontinental";
  await page.goto(`/kiosk/signup#pair=${PAIR}`);
  await expect(page.getByText("Six Senses/Intercontinental staff")).toBeVisible();
  await page.waitForTimeout(1800);
  const box = async (loc) => loc.boundingBox();
  const start = await box(page.locator(".sk-welcome .sk-btn"));
  const hotel = await box(page.getByText("Six Senses/Intercontinental staff"));
  const title = await box(page.locator(".sk-welcome .sk-title"));
  expect(start.y + start.height).toBeLessThanOrEqual(hotel.y);
  expect(title.y).toBeGreaterThan(30);
  expect(title.height).toBeLessThan(260); // two lines, not four
  if (process.env.TT_SHOT) await page.screenshot({ path: `${process.env.TT_SHOT}-5-landscape.png` });
});

test("an iPad that was disconnected asks to be connected again", async ({ page }) => {
  await ipad(page);
  await page.addInitScript(() => localStorage.setItem("tt_signup_kiosk", JSON.stringify({ device_id: "ipad-old", device_token: "e".repeat(64) })));
  await page.goto("/kiosk/signup");
  await expect(page.getByRole("heading", { name: "Connect this iPad" })).toBeVisible();
});

test("on the phone, the code from the iPad signs them in", async ({ page }) => {
  const seen = { redeem: null, verify: null };
  await page.route("**/api/**", async (route) => {
    const url = route.request().url();
    let body = {};
    try { body = route.request().postDataJSON() || {}; } catch { /* not JSON */ }
    if (url.includes("/functions/v1/signupKiosk") && body.action === "redeem") {
      seen.redeem = body;
      return route.fulfill({ json: { token_hash: "hashed-sign-in" } });
    }
    if (url.includes("/auth/v1/verify")) {
      seen.verify = body;
      return route.fulfill({ json: { access_token: "a.b.c", refresh_token: "refresh-token-x", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user: { id: "u1", email: "ana@test.invalid" } } });
    }
    if (url.includes("/auth/v1/settings")) return route.fulfill({ json: { external: {} } });
    if (url.includes("/functions/v1/")) return route.fulfill({ status: 401, json: { error: "Not signed in" } });
    return route.fulfill({ json: { id: "test-app", public_settings: "public_without_login" } });
  });
  // Scanned the QR on the iPad: the code is already typed in.
  await page.goto("/login#kiosk_code=K7QM-4P2X");
  const box = page.getByLabel("Sign-up code");
  await expect(box).toHaveValue("K7QM-4P2X");
  expect(new URL(page.url()).hash).toBe("");
  await box.fill("k7qm-4p2x");
  await expect(box).toHaveValue("K7QM-4P2X");
  await page.getByRole("button", { name: "Sign in with this code" }).click();
  await expect.poll(() => seen.verify).toMatchObject({ token_hash: "hashed-sign-in", type: "magiclink" });
  expect(seen.redeem).toMatchObject({ action: "redeem", code: "K7QM-4P2X" });
});

test("when nobody uses it, the iPad plays the hotel's videos, and a tap starts a sign-up", async ({ page }) => {
  await page.clock.install();
  const s = await ipad(page);
  s.videos = [{ uri: "storage://private/uploads/2026-11/a.mp4", name: "Welcome", url: "https://example.supabase.co/signed/a.mp4" }];
  await page.route("https://example.supabase.co/**", (r) => r.fulfill({ status: 404, body: "" }));
  await page.goto(`/kiosk/signup#pair=${PAIR}`);
  await expect(page.getByRole("button", { name: /Get your staff bus/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tap to sign up" })).toHaveCount(0);
  await page.clock.fastForward(25_000);
  const player = page.getByRole("button", { name: "Tap to sign up" });
  await expect(player).toBeVisible();
  await expect(player.locator("video")).toHaveAttribute("src", "https://example.supabase.co/signed/a.mp4");
  // iPad Safari starts a video by itself only when muted is on the element itself.
  await expect(player.locator("video")).toHaveAttribute("muted", "");
  await expect(player.locator("video")).toHaveAttribute("playsinline", "");
  // One video loops instead of stopping on its last frame.
  await expect(player.locator("video")).toHaveAttribute("loop", "");
  expect(await player.locator("video").evaluate((v) => v.muted)).toBe(true);
  await player.click();
  await expect(page.getByLabel("Full name")).toBeVisible();
});

test("the idle video really plays, and the screen goes dark only once it does", async ({ page }) => {
  await page.clock.install();
  const s = await ipad(page);
  s.videos = [{ uri: "storage://private/uploads/2026-11/a.webm", name: "Welcome", url: "https://example.supabase.co/signed/idle.webm" }];
  const clip = fs.readFileSync(new URL("./fixtures/idle.webm", import.meta.url));
  await page.route("https://example.supabase.co/**", (r) => r.fulfill({ status: 200, contentType: "video/webm", body: clip }));
  await page.goto(`/kiosk/signup#pair=${PAIR}`);
  await expect(page.getByRole("button", { name: /Get your staff bus/ })).toBeVisible();
  await page.clock.fastForward(25_000);
  const player = page.getByRole("button", { name: "Tap to sign up" });
  await expect(player).toBeVisible();
  await page.clock.resume();
  await expect(player).toHaveClass(/sk-video-on/, { timeout: 10_000 });
  expect(await player.locator("video").evaluate((v) => !v.paused)).toBe(true);
});

for (const [name, size] of [["upright", { width: 820, height: 1180 }], ["sideways", { width: 1180, height: 740 }]]) {
  test(`a long company code fits beside its QR (${name})`, async ({ page }) => {
    await page.setViewportSize(size);
    const s = await ipad(page);
    Object.assign(s, { noCode: true, companyCode: "6EDLBPQC3VWX" });
    await page.goto(`/kiosk/signup#pair=${PAIR}`);
    await page.getByRole("button", { name: /Get your staff bus/ }).click();
    await page.getByLabel("Full name").fill("Gem Test");
    await page.getByLabel("Email address").fill("gem@test.invalid");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    const code = page.locator('[aria-label="6EDLBPQC3VWX"]');
    await expect(code).toBeVisible();
    await page.waitForTimeout(1200);
    const qr = page.getByRole("img", { name: /QR code to join/ }).first();
    const right = await code.evaluate((el) => Math.max(...[...el.children].map((c) => c.getBoundingClientRect().right)));
    const qrLeft = (await qr.boundingBox()).x;
    expect(right).toBeLessThanOrEqual(qrLeft);
    if (process.env.TT_SHOT) await page.screenshot({ path: `${process.env.TT_SHOT}-7-longcode-${name}.png` });
  });
}

test("the pickup map goes full screen and back", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 740 });
  await ipad(page);
  await page.goto(`/kiosk/signup#pair=${PAIR}`);
  await page.getByRole("button", { name: /Get your staff bus/ }).click();
  await page.getByLabel("Full name").fill("Ana Joseph");
  await page.getByLabel("Email address").fill("ana@test.invalid");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: /your pickup spot/ }).click();
  const map = page.getByRole("region", { name: "Pickup map" });
  await expect(map).toBeVisible();
  await page.getByRole("button", { name: "Full screen" }).click();
  await expect.poll(async () => (await map.boundingBox())?.height).toBe(740);
  if (process.env.TT_SHOT) await page.screenshot({ path: `${process.env.TT_SHOT}-6-fullscreen.png` });
  expect((await map.boundingBox()).width).toBe(1180);
  await page.getByRole("button", { name: "Done" }).click();
  await expect.poll(async () => (await map.boundingBox())?.height).toBeLessThan(740);
  await page.getByRole("button", { name: "Full screen" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await map.boundingBox())?.height).toBeLessThan(740);
});


// A 2×2 JPEG, as the iPad camera would hand over (made small before sending).
const FACE = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAACAAIBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==", "base64");

test("with no sign-up day running, the iPad says sign-up is closed", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  const s = await ipad(page);
  s.open = false;
  await page.goto(`/kiosk/signup#pair=${PAIR}`);
  await expect(page.getByRole("status").filter({ hasText: "Sign-up isn't open right now" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Get your staff bus/ })).toBeDisabled();
  await page.getByRole("button", { name: /Get your staff bus/ }).click({ force: true });
  await expect(page.getByLabel("Full name")).toHaveCount(0);
  if (process.env.TT_SHOT) await page.screenshot({ path: `${process.env.TT_SHOT}-0-closed.png` });
});

test("a sign-up that waits for the desk, then their codes and their photo", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  const s = await ipad(page);
  s.wait = true;
  await page.goto(`/kiosk/signup#pair=${PAIR}`);
  await page.getByRole("button", { name: /Get your staff bus/ }).click();
  await page.getByLabel("Full name").fill("Ana Joseph");
  await page.getByLabel("Email address").fill("ana@test.invalid");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("heading", { name: "One moment, Ana" })).toBeVisible();
  await expect.poll(() => s.calls.filter((c) => c.action === "check").length).toBeGreaterThan(0);
  expect(s.calls.find((c) => c.action === "check")).toMatchObject({ person_ref: "email:ana@test.invalid" });
  if (process.env.TT_SHOT) await page.screenshot({ path: `${process.env.TT_SHOT}-5-waiting.png` });
  s.answer = "approved";
  await expect(page.getByText("K7QM-4P2X")).toBeVisible({ timeout: 10000 });
  await page.getByRole("button", { name: "Next: your photo" }).click();
  await expect(page.getByRole("heading", { name: "Add your photo" })).toBeVisible();
  await page.getByLabel("Take my photo").setInputFiles({ name: "face.jpg", mimeType: "image/jpeg", buffer: FACE });
  await expect(page.getByRole("img", { name: "Your photo" })).toBeVisible();
  expect(s.photo_data).toMatch(/^data:image\/jpeg;base64,/);
  if (process.env.TT_SHOT) { await page.waitForTimeout(800); await page.screenshot({ path: `${process.env.TT_SHOT}-6-photo.png` }); }
  // Upright on an iPad, the top bar fits: nothing runs off the side.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(820);
  await page.getByRole("button", { name: "Next: your pickup spot" }).click();
  await expect(page.getByRole("heading", { name: "Where should the bus pick you up?" })).toBeVisible();
});

test("a refused sign-up sends them to the desk", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  const s = await ipad(page);
  s.wait = true; s.answer = "refused";
  await page.goto(`/kiosk/signup#pair=${PAIR}`);
  await page.getByRole("button", { name: /Get your staff bus/ }).click();
  await page.getByLabel("Full name").fill("Ana Joseph");
  await page.getByLabel("Email address").fill("ana@test.invalid");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Please see the desk" })).toBeVisible({ timeout: 10000 });
  await page.getByRole("button", { name: "Start again" }).click();
  await expect(page.getByRole("button", { name: /Get your staff bus/ })).toBeVisible();
});
