import { afterEach, describe, expect, it, vi } from "vitest";
import { isBundledApp, siteOrigin } from "@/lib/appOrigin";
import { APP_ORIGIN } from "@/lib/bookingSite";
import { reloadForUpdate } from "@/lib/updateReload";
import { companyJoinUrl } from "@/lib/companyJoin";
import { phoneStartUrl } from "@/components/driver/PhoneUnlock";

const phoneApp = (origin = "capacitor://localhost") => ({ location: { origin }, Capacitor: { isNativePlatform: () => true } });

describe("the phone app's own pages and the website", () => {
  it("knows it's the phone app only when its pages are on the phone and it runs natively", () => {
    expect(isBundledApp(phoneApp())).toBe(true);
    expect(isBundledApp(phoneApp("https://localhost"))).toBe(true);
    // The live website, the tablets and the Driver app (they open the website).
    expect(isBundledApp(phoneApp("https://app.mcsweenstransport.com"))).toBe(false);
    // A browser on a developer's machine isn't the app.
    expect(isBundledApp({ location: { origin: "https://localhost" } })).toBe(false);
    expect(isBundledApp({ location: { origin: "capacitor://localhost" }, Capacitor: { isNativePlatform: () => false } })).toBe(false);
    expect(isBundledApp(null)).toBe(false);
  });

  it("links that leave the phone point at the website; on the web they keep the page's own address", () => {
    expect(siteOrigin(phoneApp())).toBe(APP_ORIGIN);
    expect(APP_ORIGIN).toBe("https://app.mcsweenstransport.com");
    expect(siteOrigin({ location: { origin: "https://new.mcsweenstransport.com" } })).toBe("https://new.mcsweenstransport.com");
    expect(siteOrigin(null)).toBe(APP_ORIGIN);
  });
});

describe("inside the phone app", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("join and phone-unlock links point at the website", () => {
    vi.stubGlobal("window", { ...phoneApp(), localStorage: globalThis.localStorage });
    expect(companyJoinUrl("ABC123")).toBe("https://app.mcsweenstransport.com/join#code=ABC123");
    expect(phoneStartUrl("XYZ")).toBe("https://app.mcsweenstransport.com/driver-phone/start?code=XYZ");
  });

  it("never reloads to look for newer screens: a reload brings the same ones back", () => {
    const reload = vi.fn();
    const storage = { getItem: () => null, setItem: vi.fn() };
    expect(reloadForUpdate({ bundled: true, online: true, storage, reload })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(reloadForUpdate({ bundled: false, online: true, storage, reload, now: 1 })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
