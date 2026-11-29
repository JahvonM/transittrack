import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { HOME_SCREEN_PAGES, homeScreenPage, withHomeScreenApp } from "../homeScreenPages.js";

const INDEX = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
const SW = readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8");

describe("Home Screen tablet pages", () => {
  it("each opens its own manifest, which starts on that page", () => {
    for (const app of HOME_SCREEN_PAGES) {
      const file = app.manifest.split("?")[0];
      const manifest = JSON.parse(readFileSync(new URL(`../../../public${file}`, import.meta.url), "utf8"));
      expect(manifest.start_url).toBe(app.path);
      expect(manifest.display).toBe("standalone");
    }
  });
  it("the page copy names that app's manifest and name, and nothing else changes", () => {
    const html = withHomeScreenApp(INDEX, homeScreenPage("/kiosk/signup"));
    expect(html).toContain('<link rel="manifest" href="/signup.webmanifest?v=signup1" />');
    expect(html).toContain('<meta name="apple-mobile-web-app-title" content="Sign-up" />');
    expect(html.replace("/signup.webmanifest?v=signup1", "/manifest.webmanifest?v=mcsween1").replace('content="Sign-up"', 'content="McSween"')).toBe(INDEX);
  });
  it("finds the page with or without a trailing slash, and only those pages", () => {
    expect(homeScreenPage("/kiosk/signup/")?.title).toBe("Sign-up");
    expect(homeScreenPage("/kiosk")).toBeNull();
    expect(homeScreenPage("/")).toBeNull();
  });
  it("the offline copy (public/sw.js) uses the same list and the main page's own manifest", () => {
    const list = SW.match(/const HOME_SCREEN_PAGES = (\[[\s\S]*?\]);/)[1];
    expect(new Function(`return ${list}`)()).toEqual(HOME_SCREEN_PAGES);
    const main = SW.match(/const MAIN_APP = (\{[^}]*\});/)[1];
    const { manifest, title } = new Function(`return ${main}`)();
    expect(INDEX).toContain(`<link rel="manifest" href="${manifest}" />`);
    expect(INDEX).toContain(`<meta name="apple-mobile-web-app-title" content="${title}" />`);
  });
});
