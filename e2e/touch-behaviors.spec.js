import { test, expect } from "@playwright/test";
import { mockFleet } from "./helpers/fleetFixture.js";

// The phone habits added in TouchHelpers, HoldButton and SlideToConfirm,
// driven with real touch events (Chrome DevTools protocol) on a phone-sized screen.

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

async function passenger(page) {
  await mockFleet(page, { role: "staff" });
  await page.route("**/functions/v1/passengerAccount", (r) => r.fulfill({ json: { events: [], card: { issued: true, active: true, status: "Active" }, history: [] } }));
}

// One-finger swipe from (x1,y1) to (x2,y2) with a few steps in between.
async function swipe(page, [x1, y1], [x2, y2], steps = 6) {
  const cdp = await page.context().newCDPSession(page);
  const at = (i) => ({ x: x1 + ((x2 - x1) * i) / steps, y: y1 + ((y2 - y1) * i) / steps });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at(0)] });
  for (let i = 1; i <= steps; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [at(i)] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

test("swiping right anywhere goes back on a passenger screen, but not on a mostly-vertical swipe", async ({ page }) => {
  await passenger(page);
  await page.goto("/staff");
  await page.getByRole("navigation", { name: "Passenger sections" }).getByRole("button", { name: "My rides", exact: true }).click();
  await expect(page).toHaveURL(/\/rides$/);
  await swipe(page, [60, 400], [140, 560]);          // too steep: a scroll, not a swipe back
  await expect(page).toHaveURL(/\/rides$/);
  await swipe(page, [150, 400], [300, 410]);          // from the middle of the screen
  await expect(page).toHaveURL(/\/staff$/);
});

test("scrolling closes the keyboard on a text field, and data-keep-keyboard keeps it", async ({ page }) => {
  await passenger(page);
  await page.goto("/rides");
  await page.evaluate(() => {
    document.body.style.minHeight = "3000px";
    for (const [id, keep] of [["tt-a", false], ["tt-b", true]]) {
      const input = document.createElement("input");
      input.id = id; input.type = "text";
      if (keep) input.setAttribute("data-keep-keyboard", "");
      input.style.cssText = "position:fixed;top:120px;left:20px;width:200px;z-index:99999";
      document.body.appendChild(input);
    }
  });
  await page.focus("#tt-a");
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("tt-a");
  await swipe(page, [200, 600], [200, 380]);
  expect(await page.evaluate(() => document.activeElement?.id || "")).toBe("");
  await page.focus("#tt-b");
  await swipe(page, [200, 600], [200, 380]);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("tt-b");
});

test("tapping an empty part of a sticky top bar scrolls back to the top, but a button in it does not", async ({ page }) => {
  await passenger(page);
  await page.goto("/rides");
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => {
    const bar = document.createElement("header");
    bar.id = "tt-bar";
    bar.style.cssText = "position:sticky;top:0;z-index:99999;height:56px;background:#fff;display:flex;align-items:center;gap:8px;padding:0 12px";
    bar.innerHTML = '<button id="tt-btn" type="button">Menu</button><span style="flex:1"></span>';
    document.body.prepend(bar);
    const tall = document.createElement("div");
    tall.style.height = "4000px";
    document.body.appendChild(tall);
    window.scrollTo(0, 900);
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
  await page.touchscreen.tap(30, 28);                       // the button: does nothing to the scroll
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
  await page.touchscreen.tap(300, 28);                      // empty part of the bar
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 4000 }).toBeLessThan(5);
});

test("deleting your account needs a full hold, and letting go early does nothing", async ({ page }) => {
  await passenger(page);
  const deletes = [];
  await page.route("**/functions/v1/deleteAccount", (r) => { deletes.push(1); return r.fulfill({ json: { ok: true } }); });
  await page.goto("/account");
  await page.getByRole("button", { name: "Delete account" }).click();
  const hold = page.getByRole("button", { name: /Hold to delete account/ });
  await expect(hold).toBeVisible();
  const box = await hold.boundingBox();
  const centre = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(...centre); await page.mouse.down();
  await page.waitForTimeout(500);
  await page.mouse.up();
  await page.waitForTimeout(1200);
  expect(deletes).toHaveLength(0);
  await page.mouse.move(...centre); await page.mouse.down();
  await expect.poll(() => deletes.length, { timeout: 4000 }).toBe(1);
  await page.mouse.up();
});
