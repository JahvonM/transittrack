import { describe, expect, it, vi } from "vitest";
import { LIST_PATH, QUIET_MS, RETRY_MS, SCREENS_ORIGIN, bundlesToRemove, shouldCheck, checkOnce, fileUrl, parseScreensList, planUpdate, safeFileName, screensReady } from "@/lib/screenUpdates";

const hash = (c) => c.repeat(64);
const goodList = (more = {}) => ({
  kind: "mcsween-phone-screens", version: "index-NEW12345", built: "2026-12-09T00:00:00Z", minAppBuild: 1,
  files: [
    { file: "index.html", sha256: hash("a"), size: 10 },
    { file: "assets/index-NEW12345.js", sha256: hash("b"), size: 20 },
    { file: "help-videos/driver-shift-landscape.mp4", sha256: hash("c"), size: 30 },
  ],
  ...more,
});

describe("reading the list of screens", () => {
  it("takes the website's list as text or already read", () => {
    const parsed = parseScreensList(goodList());
    expect(parsed).toEqual({ version: "index-NEW12345", minAppBuild: 1, files: [
      { file: "index.html", sha256: hash("a") },
      { file: "assets/index-NEW12345.js", sha256: hash("b") },
      { file: "help-videos/driver-shift-landscape.mp4", sha256: hash("c") },
    ] });
    expect(parseScreensList(JSON.stringify(goodList()))).toEqual(parsed);
  });

  it("refuses a list that could put a file outside the screens' folder, or isn't whole", () => {
    for (const file of ["../escape.js", "/etc/passwd", "assets/../../x", ".hidden", "a\\b.js", "a//b.js", "assets/ x.js", "", "x".repeat(301)]) {
      expect(safeFileName(file)).toBe(false);
      expect(parseScreensList(goodList({ files: [...goodList().files, { file, sha256: hash("d") }] }))).toBeNull();
    }
    const bad = [
      goodList({ kind: "something-else" }),
      goodList({ version: "../index" }),
      goodList({ minAppBuild: 0 }),
      goodList({ minAppBuild: "1" }),
      goodList({ files: [] }),
      goodList({ files: [{ file: "assets/a.js", sha256: hash("a") }] }), // no index.html
      goodList({ files: [{ file: "index.html", sha256: "abc" }] }),
      goodList({ files: [{ file: "index.html", sha256: hash("A") }] }),
      goodList({ files: [{ file: "index.html", sha256: hash("a") }, { file: "index.html", sha256: hash("b") }] }),
      "not json", null, 42,
    ];
    for (const list of bad) expect(parseScreensList(list)).toBeNull();
  });

  it("downloads each file from the website, the page from its address", () => {
    expect(SCREENS_ORIGIN).toBe("https://app.mcsweenstransport.com");
    expect(fileUrl(SCREENS_ORIGIN, "index.html")).toBe("https://app.mcsweenstransport.com/");
    expect(fileUrl(SCREENS_ORIGIN, "assets/index-NEW12345.js")).toBe("https://app.mcsweenstransport.com/assets/index-NEW12345.js");
    expect(fileUrl("http://localhost:8787", "help-videos/a b.mp4")).toBe("http://localhost:8787/help-videos/a%20b.mp4");
  });
});

describe("deciding", () => {
  const list = parseScreensList(goodList({ minAppBuild: 2 }));
  it("downloads newer screens the app can run", () => {
    expect(planUpdate({ list, current: "index-OLD12345", appBuild: 2 })).toEqual({ action: "download", reason: "newer screens" });
  });
  it("does nothing when they're the same, failed before, or need a newer app from the App Store", () => {
    expect(planUpdate({ list, current: "index-NEW12345", appBuild: 2 }).reason).toBe("up to date");
    expect(planUpdate({ list, current: "index-OLD12345", appBuild: 2, failed: ["index-NEW12345"] }).reason).toBe("failed before");
    expect(planUpdate({ list, current: "index-OLD12345", appBuild: 1 }).reason).toBe("needs a newer app");
    expect(planUpdate({ list, current: "index-OLD12345", appBuild: Number.NaN }).reason).toBe("needs a newer app");
    expect(planUpdate({ list: null, current: "index-OLD12345", appBuild: 2 }).reason).toBe("no list");
  });
  it("clears out downloads nobody will open, but remembers a failed version while it's still the published one", () => {
    const bundles = [
      { id: "builtin", version: "builtin", status: "success" },
      { id: "cur", version: "index-CUR12345", status: "success" },
      { id: "old", version: "index-OLD12345", status: "pending" },
      { id: "bad1", version: "index-BAD12345", status: "error" },
      { id: "bad2", version: "index-NEW12345", status: "error" },
      { id: "dl", version: "index-DL123456", status: "downloading" },
    ];
    expect(bundlesToRemove(bundles, { listVersion: "index-NEW12345", currentId: "cur" }).map((b) => b.id)).toEqual(["old", "bad1"]);
  });
});

function fakes({ list = goodList(), status = 200, bundles = [], build = "1", current = { id: "builtin", version: "builtin" } } = {}) {
  const updater = {
    list: vi.fn(async () => ({ bundles })),
    current: vi.fn(async () => ({ bundle: current, native: "1.0" })),
    delete: vi.fn(async () => {}),
    download: vi.fn(async ({ version }) => ({ id: "new1", version, status: "pending" })),
    next: vi.fn(async () => ({})),
  };
  const http = { get: vi.fn(async () => ({ status, data: list })) };
  const app = { getInfo: vi.fn(async () => ({ build, version: "1.0" })) };
  return { updater, http, app };
}

describe("one check", () => {
  it("downloads only what the list names, from the website, and opens it next time", async () => {
    const f = fakes();
    const result = await checkOnce({ ...f, current: "index-OLD12345", now: 5 });
    expect(result).toEqual({ action: "next", reason: "downloaded", version: "index-NEW12345" });
    expect(f.http.get.mock.calls[0][0].url).toBe(`https://app.mcsweenstransport.com${LIST_PATH}?t=5`);
    const options = f.updater.download.mock.calls[0][0];
    expect(options.version).toBe("index-NEW12345");
    expect(options.manifest).toEqual([
      { file_name: "index.html", file_hash: hash("a"), download_url: "https://app.mcsweenstransport.com/" },
      { file_name: "assets/index-NEW12345.js", file_hash: hash("b"), download_url: "https://app.mcsweenstransport.com/assets/index-NEW12345.js" },
      { file_name: "help-videos/driver-shift-landscape.mp4", file_hash: hash("c"), download_url: "https://app.mcsweenstransport.com/help-videos/driver-shift-landscape.mp4" },
    ]);
    expect(f.updater.next).toHaveBeenCalledWith({ id: "new1" });
  });

  it("uses screens already downloaded instead of fetching them again", async () => {
    const f = fakes({ bundles: [{ id: "w1", version: "index-NEW12345", status: "pending" }] });
    expect(await checkOnce({ ...f, current: "index-OLD12345" })).toMatchObject({ action: "next", reason: "already downloaded" });
    expect(f.updater.download).not.toHaveBeenCalled();
    expect(f.updater.next).toHaveBeenCalledWith({ id: "w1" });
  });

  it("never tries screens that failed again, and clears out older leftovers", async () => {
    const f = fakes({ bundles: [{ id: "x", version: "index-NEW12345", status: "error" }, { id: "y", version: "index-OLD99999", status: "error" }] });
    expect(await checkOnce({ ...f, current: "index-OLD12345" })).toMatchObject({ action: "none", reason: "failed before" });
    expect(f.updater.delete.mock.calls).toEqual([[{ id: "y" }]]);
    expect(f.updater.download).not.toHaveBeenCalled();
  });

  it("leaves an app that's too old for the new screens alone", async () => {
    const f = fakes({ list: goodList({ minAppBuild: 5 }), build: "4" });
    expect(await checkOnce({ ...f, current: "index-OLD12345" })).toMatchObject({ action: "none", reason: "needs a newer app" });
    expect(f.updater.download).not.toHaveBeenCalled();
  });

  it("does nothing when the website doesn't answer or the list is wrong", async () => {
    const down = fakes({ status: 503 });
    expect(await checkOnce({ ...down, current: "index-OLD12345" })).toMatchObject({ action: "none", reason: "list answered 503" });
    const wrong = fakes({ list: goodList({ files: [{ file: "../x", sha256: hash("a") }] }) });
    expect(await checkOnce({ ...wrong, current: "index-OLD12345" })).toMatchObject({ action: "none", reason: "no list" });
    expect(down.updater.download).not.toHaveBeenCalled();
    expect(wrong.updater.download).not.toHaveBeenCalled();
    expect(wrong.updater.delete).not.toHaveBeenCalled();
  });
});

describe("how often it looks", () => {
  const now = 1_000_000_000;
  it("looks on first open, and again soon after a download", () => {
    expect(shouldCheck({ now })).toBe(true);
    expect(shouldCheck({ now, lastAttempt: 0, lastQuiet: 0 })).toBe(true);
  });
  it("waits 6 hours after finding nothing new, and 30 minutes after a try in the same run", () => {
    expect(QUIET_MS).toBe(6 * 60 * 60_000);
    expect(shouldCheck({ now, lastQuiet: now - QUIET_MS + 1 })).toBe(false);
    expect(shouldCheck({ now, lastQuiet: now - QUIET_MS })).toBe(true);
    expect(shouldCheck({ now, lastAttempt: now - RETRY_MS + 1 })).toBe(false);
    expect(shouldCheck({ now, lastAttempt: now - RETRY_MS })).toBe(true);
    // A phone clock set back doesn't stop it for good.
    expect(shouldCheck({ now, lastQuiet: now + 60_000 })).toBe(true);
  });
});

describe("outside the phone app", () => {
  it("nothing runs on the website, the tablets or the Driver app", async () => {
    expect(await screensReady({ bundled: false })).toBe(false);
  });
});
