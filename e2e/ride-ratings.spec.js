import { test, expect } from "@playwright/test";
import { mockFleet } from "./helpers/fleetFixture.js";
import { ratingSummary } from "../base44/shared/rideRatings.ts";

// Fleet analysis → Ride ratings: passengers' ratings by bus and by driver.
const SHOTS = process.env.TT_SHOT_DIR || "";
const ago = (h) => new Date(Date.now() - h * 3600_000).toISOString();

test("Fleet analysis shows ride ratings by bus and driver, for the chosen period", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const { calls } = await mockFleet(page);
  const cases = [
    { kind: "feedback", rating: 5, vehicle_id: "bus-a", vehicle_name: "Bus 1", ride_boarded_at: ago(5), details: "Smooth ride, thank you" },
    { kind: "feedback", rating: 4, vehicle_id: "bus-a", vehicle_name: "Bus 1", ride_boarded_at: ago(30) },
    { kind: "feedback", rating: 2, vehicle_id: "bus-b", vehicle_name: "Bus 2", ride_boarded_at: ago(52), details: "Waited 20 minutes at the stop" },
  ];
  const shifts = [
    { vehicle_id: "bus-a", driver_name: "Kevin Thomas", started_at: ago(60) },
    { vehicle_id: "bus-b", driver_name: "Ana Joseph", started_at: ago(55), ended_at: ago(40) },
  ];
  await page.route("**/functions/v1/passengerCases", async (route) => {
    const body = route.request().postDataJSON() || {};
    calls.push({ fn: "passengerCases", body });
    if (body.action === "ratings") return route.fulfill({ json: { days: body.days, summary: ratingSummary(cases, shifts, { comments: 15 }) } });
    return route.fulfill({ json: { cases: [] } });
  });
  await page.goto("/admin/fleet-analytics");
  const panel = page.getByRole("region", { name: "Ride ratings" });
  await expect(panel).toContainText("3.7");
  await expect(panel.getByRole("list", { name: "Each bus, lowest first" }).getByRole("listitem").first()).toContainText("Bus 2");
  await expect(panel.getByRole("list", { name: "Each driver, lowest first" }).getByRole("listitem").first()).toContainText("Ana Joseph");
  await expect(panel.getByRole("list", { name: "Latest comments" })).toContainText("Waited 20 minutes at the stop");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/ride-ratings.png`, fullPage: true });
  await panel.getByRole("button", { name: "90 days" }).click();
  await expect.poll(() => calls.filter((c) => c.fn === "passengerCases" && c.body?.action === "ratings").at(-1)?.body.days).toBe(90);
});
