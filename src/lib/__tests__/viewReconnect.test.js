import { describe, it, expect } from "vitest";
import { reconnectDelay, canAutoReconnect, isTransient } from "../viewReconnect";
describe("view reconnect rules", () => {
  it("backs off 5s, 10s, 20s, 40s and then holds at 60s", () => {
    expect([0, 1, 2, 3, 4, 10].map(reconnectDelay)).toEqual([5000, 10000, 20000, 40000, 60000, 60000]);
  });
  it("restarts cameras only, never screen sharing", () => {
    expect(canAutoReconnect("camera_back")).toBe(true);
    expect(canAutoReconnect("camera_front")).toBe(true);
    expect(canAutoReconnect("screen")).toBe(false);
  });
  it("retries network failures but not server refusals", () => {
    expect(isTransient(new TypeError("Failed to fetch"))).toBe(true);
    expect(isTransient(Object.assign(new Error("A viewing session is already open"), { server: true }))).toBe(true);
    expect(isTransient(Object.assign(new Error("Administrators only"), { server: true }))).toBe(false);
  });
});

import { VIEW_REFRESH_MS } from "../viewReconnect";
describe("refreshing before the relay credential runs out", () => {
  it("refreshes with margin before the credential expires", () => {
    expect(VIEW_REFRESH_MS).toBeLessThan(60 * 60_000 - 5 * 60_000 /* relay credentials last 1 hour */);
  });
});
