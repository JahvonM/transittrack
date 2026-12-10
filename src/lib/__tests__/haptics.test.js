import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const impact = vi.fn(), notification = vi.fn(), selectionChanged = vi.fn();
let native = false;
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => native, isPluginAvailable: () => native } }));
vi.mock("@capacitor/haptics", () => ({
  Haptics: { impact, notification, selectionChanged },
  ImpactStyle: { Light: "LIGHT" },
  NotificationType: { Success: "SUCCESS", Warning: "WARNING", Error: "ERROR" },
}));

const store = new Map();
beforeEach(() => {
  native = false; store.clear(); impact.mockClear(); notification.mockClear(); selectionChanged.mockClear();
  vi.stubGlobal("localStorage", { getItem: (k) => store.get(k) ?? null });
  vi.stubGlobal("navigator", { vibrate: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());

describe("haptics", () => {
  it("vibrates on the web", async () => {
    const { haptics } = await import("../haptics.js");
    haptics.tap(); haptics.error();
    expect(navigator.vibrate).toHaveBeenNthCalledWith(1, 8);
    expect(navigator.vibrate).toHaveBeenNthCalledWith(2, [40, 60, 40, 60, 40]);
  });
  it("uses the native engine in the app", async () => {
    native = true;
    const { haptics } = await import("../haptics.js");
    haptics.tap(); haptics.success(); haptics.selection(); haptics.error();
    await vi.waitFor(() => expect(selectionChanged).toHaveBeenCalled());
    expect(impact).toHaveBeenCalledWith({ style: "LIGHT" });
    expect(notification).toHaveBeenCalledWith({ type: "SUCCESS" });
    expect(notification).toHaveBeenCalledWith({ type: "ERROR" });
    expect(navigator.vibrate).not.toHaveBeenCalled();
  });
  it("stays quiet when switched off", async () => {
    store.set("tt-haptics", "off");
    const { haptics } = await import("../haptics.js");
    haptics.success();
    expect(navigator.vibrate).not.toHaveBeenCalled();
  });
  it("never throws when vibration is missing or throws", async () => {
    vi.stubGlobal("navigator", { vibrate: () => { throw new Error("no"); } });
    const { haptics } = await import("../haptics.js");
    expect(() => haptics.warning()).not.toThrow();
    vi.stubGlobal("navigator", {});
    expect(() => haptics.tap()).not.toThrow();
  });
});
