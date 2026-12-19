import { describe, it, expect } from "vitest";
import { tileNetwork, tilePicture, tileIsMetered } from "../tileDetails";
describe("tile details", () => {
 it("names the network and shows signal only on mobile data", () => {
  expect(tileNetwork({ helper_health: { network_type: "mobile", cellular_bars: 3 } })).toBe("Mobile data · 3/4 signal");
  expect(tileNetwork({ helper_health: { network_type: "wifi", cellular_bars: 3 } })).toBe("Wi-Fi");
  expect(tileNetwork({ helper_health: { network_type: "weird" } })).toBe("Network unknown");
  expect(tileNetwork(null)).toBe("Network unknown");
 });
 it("describes the picture and flags metered links", () => {
  expect(tilePicture(false)).toMatch(/low-data/i);
  expect(tilePicture(true)).toMatch(/higher/i);
  expect(tileIsMetered({ helper_health: { network_type: "mobile" } })).toBe(true);
  expect(tileIsMetered(null)).toBe(false);
 });
});
