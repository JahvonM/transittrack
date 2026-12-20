import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { HOW_TO_VIDEOS, videoFiles, videoFormat, videoOrigin } from "../howToVideos.js";

describe("how-to videos", () => {
  it("plays portrait on an upright phone and landscape everywhere else", () => {
    expect(videoFormat("passenger-pickup", { width: 390, height: 844 })).toBe("portrait");
    expect(videoFormat("passenger-pickup", { width: 1440, height: 900 })).toBe("landscape");
    expect(videoFormat("passenger-pickup", {})).toBe("landscape");
    // Tablet and desktop videos are landscape only, even on a phone.
    expect(videoFormat("driver-shift", { width: 390, height: 844 })).toBe("landscape");
    expect(videoFormat("nope", { width: 390, height: 844 })).toBeNull();
    expect(videoFiles("website-booking", { width: 390, height: 844 })).toEqual({
      format: "portrait", src: "/help-videos/website-booking-portrait.mp4", poster: "/help-videos/website-booking-portrait.jpg" });
  });

  it("has every video and poster it lists, and they stay small enough for mobile data", () => {
    for (const [key, { formats }] of Object.entries(HOW_TO_VIDEOS)) {
      for (const format of formats) {
        const base = new URL(`../../../public/help-videos/${key}-${format}`, import.meta.url);
        expect(fs.existsSync(new URL(base.href + ".jpg")), `${key}-${format}.jpg`).toBe(true);
        const size = fs.statSync(new URL(base.href + ".mp4")).size;
        expect(size, `${key}-${format}.mp4`).toBeLessThan(3 * 1024 * 1024);
      }
    }
  });

  it("plays the website's copies in the Android phone app, which leaves them out", () => {
    const phone = (platform, origin = "https://localhost") => ({ location: { origin }, Capacitor: { isNativePlatform: () => true, getPlatform: () => platform } });
    expect(videoOrigin(phone("android"))).toBe("https://app.mcsweenstransport.com");
    // The iPhone app carries them; tablets and browsers are on the website already.
    expect(videoOrigin(phone("ios", "capacitor://localhost"))).toBe("");
    expect(videoOrigin(phone("android", "https://app.mcsweenstransport.com"))).toBe("");
    expect(videoOrigin({ location: { origin: "https://app.mcsweenstransport.com" } })).toBe("");
    expect(videoOrigin(null)).toBe("");
    expect(videoFiles("passenger-signup", { width: 390, height: 844 }, "https://app.mcsweenstransport.com").src)
      .toBe("https://app.mcsweenstransport.com/help-videos/passenger-signup-portrait.mp4");
  });
});
