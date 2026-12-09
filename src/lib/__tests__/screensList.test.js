import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LIST_FILE, buildScreensList, readMinAppBuild, screensVersion, shouldList, writeScreensList } from "../../../tools/passenger-app/screens-list.mjs";
import { parseScreensList } from "@/lib/screenUpdates";

const dirs = [];
const site = (files) => {
  const dir = mkdtempSync(join(tmpdir(), "screens-"));
  dirs.push(dir);
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
};
afterEach(() => { while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true }); });

const page = '<!doctype html><html><head><script type="module" crossorigin src="/assets/index-D6zojv6K.js"></script></head><body><div id="root"></div></body></html>';

describe("the phone app's list of screens", () => {
  it("is named after the main script, as the app names its own version", () => {
    expect(screensVersion(page)).toBe("index-D6zojv6K");
    expect(screensVersion('<script src="/assets/index-Ab12_-x9.js" type="module"></script>')).toBe("index-Ab12_-x9");
    expect(screensVersion("<html></html>")).toBeNull();
  });

  it("leaves out what the phone app never opens", () => {
    expect(shouldList("index.html")).toBe(true);
    expect(shouldList("assets/index-D6zojv6K.js")).toBe(true);
    expect(shouldList("help-videos/driver-shift-landscape.mp4")).toBe(true);
    expect(shouldList("_headers")).toBe(false);
    expect(shouldList("app-update/latest.json")).toBe(false);
    expect(shouldList("kiosk/signup.html")).toBe(false);
    expect(shouldList("workshop.html")).toBe(false);
    expect(shouldList(".well-known/x")).toBe(false);
    expect(shouldList("assets/index.js.map")).toBe(false);
  });

  it("lists every file with its fingerprint, in a fixed order, and the app accepts it", () => {
    const dir = site({
      "index.html": page,
      "assets/index-D6zojv6K.js": "console.log(1)",
      "assets/b-x.css": "body{}",
      "brand/logo.svg": "<svg/>",
      "_headers": "/*\n  X-Frame-Options: SAMEORIGIN",
      "kiosk/signup.html": page,
    });
    const list = buildScreensList(dir, { minAppBuild: 3, built: "2026-12-09T00:00:00.000Z" });
    expect(list).toMatchObject({ kind: "mcsween-phone-screens", version: "index-D6zojv6K", minAppBuild: 3, built: "2026-12-09T00:00:00.000Z" });
    expect(list.files.map((f) => f.file)).toEqual(["assets/b-x.css", "assets/index-D6zojv6K.js", "brand/logo.svg", "index.html"]);
    const js = list.files.find((f) => f.file === "assets/index-D6zojv6K.js");
    expect(js.sha256).toBe(createHash("sha256").update("console.log(1)").digest("hex"));
    expect(js.size).toBe(14);
    expect(parseScreensList(JSON.stringify(list))).toMatchObject({ version: "index-D6zojv6K", minAppBuild: 3 });
  });

  it("is written into the site, and not at all without the main script", () => {
    const dir = site({ "index.html": page, "assets/index-D6zojv6K.js": "x" });
    writeScreensList(dir, { minAppBuild: 1 });
    expect(JSON.parse(readFileSync(join(dir, LIST_FILE), "utf8")).version).toBe("index-D6zojv6K");
    // Written again, the list never lists itself.
    expect(writeScreensList(dir).files.map((f) => f.file)).toEqual(["assets/index-D6zojv6K.js", "index.html"]);
    expect(writeScreensList(site({ "index.html": "<html></html>" }))).toBeNull();
  });

  it("reads the oldest app build the screens run on, 1 if unset or wrong", () => {
    expect(readMinAppBuild(join(site({ "screens.json": '{"minAppBuild": 4}' }), "screens.json"))).toBe(4);
    expect(readMinAppBuild(join(site({ "screens.json": '{"minAppBuild": "4"}' }), "screens.json"))).toBe(1);
    expect(readMinAppBuild("/nowhere/screens.json")).toBe(1);
    expect(readMinAppBuild(new URL("../../../passenger-app/screens.json", import.meta.url).pathname)).toBe(1);
  });
});
