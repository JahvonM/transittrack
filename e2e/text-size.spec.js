import { test, expect } from "@playwright/test";
import { fleetData, mockFleet } from "./helpers/fleetFixture.js";

// Text size (lib/textSize.js): chosen in Account, kept on this device, and the
// staff app grows without running off a phone's screen.
const SHOTS = process.env.TT_SHOT_DIR || "";

test("Extra large text in the staff app, chosen in Account", async ({ page }) => {
  await mockFleet(page, { role: "staff", data: fleetData() });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/staff");
  const hero = page.getByRole("region", { name: "Your next bus" });
  await expect(hero).toBeVisible();
  // Reading text (headlines are already sized to fit the screen and stay as they are).
  const bodySize = () => page.evaluate(() => { const p = [...document.querySelectorAll("main p, main li, main span")].find((el) => el.offsetParent && el.textContent.trim().length > 12); return p ? parseFloat(getComputedStyle(p).fontSize) : 0; });
  const before = await bodySize();
  expect(before).toBeGreaterThan(0);
  await page.goto("/account");
  await page.getByRole("radiogroup", { name: "Text size" }).getByRole("radio", { name: "Extra large" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-text-size", "xl");
  await page.goto("/staff");
  await expect(page.locator("html")).toHaveAttribute("data-text-size", "xl");
  await expect(hero).toBeVisible();
  const after = await bodySize();
  expect(after).toBeGreaterThan(before * 1.2);
  // Bigger, but nothing runs off the side of the phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/text-size-xl.png` });
  // Back to Normal.
  await page.goto("/account");
  await page.getByRole("radiogroup", { name: "Text size" }).getByRole("radio", { name: "Normal" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-text-size", /./);
});
