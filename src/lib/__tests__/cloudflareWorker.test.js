import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import worker from "../../../cloudflare/worker.js";

// Cloudflare runs cloudflare/worker.js only for a request no file matches
// that isn't a page being opened. A missing build file must say "not found",
// never hand back the app's page as a script; everything else is passed on.
const asset = (body) => ({ fetch: async (req) => new Response(body, { status: 200, headers: { "Content-Type": "text/html", "X-From": "assets", "X-Url": req.url } }) });

describe("Cloudflare: missing files", () => {
  it("a missing build file answers 404, not the app's page", async () => {
    const res = await worker.fetch(new Request("https://app.example/assets/Admin-OLD.js"), { ASSETS: asset("<html>app</html>") });
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("text/plain");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("every other address is passed to the assets unchanged", async () => {
    for (const path of ["/admin", "/driver?code=X", "/images/missing.webp", "/assetsx/thing.js"]) {
      const res = await worker.fetch(new Request("https://app.example" + path), { ASSETS: asset("<html>app</html>") });
      expect(res.status).toBe(200);
      expect(res.headers.get("x-from")).toBe("assets");
      expect(res.headers.get("x-url")).toBe("https://app.example" + path);
    }
  });

  it("a missing build file keeps its 404 even with the tablet update route in place", async () => {
    const res = await worker.fetch(new Request("https://app.example/assets/native-releases/kiosk-build-13.apk"), { ASSETS: asset("") });
    expect(res.status).toBe(404);
  });

  it("is wired up: the worker, its assets binding, and the app's page for opened pages", () => {
    const config = readFileSync(new URL("../../../cloudflare/wrangler.jsonc", import.meta.url), "utf8");
    expect(config).toMatch(/"main":\s*"worker\.js"/);
    expect(config).toMatch(/"binding":\s*"ASSETS"/);
    expect(config).toMatch(/"not_found_handling":\s*"single-page-application"/);
    // Opened pages only skip the worker from this date on (Cloudflare's
    // assets_navigation_prefers_asset_serving); before it, every missing
    // address would run it.
    expect(config.match(/"compatibility_date":\s*"(\d{4}-\d{2}-\d{2})"/)[1] >= "2025-04-01").toBe(true);
  });
});

// Tablet app updates: /native-releases/kiosk-build-<n>.apk comes straight from
// the GitHub release of that name, as one direct 200 (the tablet refuses a
// redirect), and nothing else can be fetched through this address.
describe("Cloudflare: tablet app update files", () => {
  afterEach(() => vi.unstubAllGlobals());
  const github = (status = 200, body = "APK-BYTES") => {
    const calls = [];
    vi.stubGlobal("fetch", async (url, init) => {
      calls.push({ url, init });
      return new Response(status === 200 ? body : "missing", { status, headers: { "Content-Length": String(body.length), "Content-Type": "application/octet-stream" } });
    });
    return calls;
  };

  it("passes the release file through as one direct answer", async () => {
    const calls = github();
    const res = await worker.fetch(new Request("https://app.mcsweenstransport.com/native-releases/kiosk-build-13.apk"), { ASSETS: asset("") });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("APK-BYTES");
    expect(res.headers.get("content-type")).toBe("application/vnd.android.package-archive");
    expect(res.headers.get("content-length")).toBe("9");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://github.com/JahvonM/transittrack/releases/download/kiosk-build-13/kiosk-build-13.apk");
    expect(calls[0].init.redirect).toBe("follow");
  });

  it("answers a size check without the file", async () => {
    github();
    const res = await worker.fetch(new Request("https://app.mcsweenstransport.com/native-releases/kiosk-build-13.apk", { method: "HEAD" }), { ASSETS: asset("") });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-length")).toBe("9");
    expect(await res.text()).toBe("");
  });

  it("says not found for a missing release, and fetches nothing for any other name", async () => {
    let calls = github(404);
    expect((await worker.fetch(new Request("https://app.mcsweenstransport.com/native-releases/kiosk-build-99.apk"), { ASSETS: asset("") })).status).toBe(404);
    calls = github();
    for (const path of ["/native-releases/desktop-v1.0.0.apk", "/native-releases/kiosk-build-13.apk.exe", "/native-releases/kiosk-build-.apk",
      "/native-releases/kiosk-build-13/kiosk-build-13.apk", "/native-releases/KIOSK-build-13.apk", "/native-releases/"]) {
      const res = await worker.fetch(new Request("https://app.mcsweenstransport.com" + path), { ASSETS: asset("") });
      expect(res.status, path).toBe(404);
    }
    // "/native-releases/../x" is just "/x" by the time it arrives: the app's own files.
    const res = await worker.fetch(new Request("https://app.mcsweenstransport.com/native-releases/../kiosk-build-13.apk"), { ASSETS: asset("") });
    expect(res.headers.get("x-url")).toBe("https://app.mcsweenstransport.com/kiosk-build-13.apk");
    expect(calls).toHaveLength(0);
  });

  it("only reads release files", async () => {
    const calls = github();
    const res = await worker.fetch(new Request("https://app.mcsweenstransport.com/native-releases/kiosk-build-13.apk", { method: "POST", body: "x" }), { ASSETS: asset("") });
    expect(res.status).toBe(405);
    expect(calls).toHaveLength(0);
  });
});

// With the GITHUB_RELEASES_TOKEN secret the same files come through GitHub's
// API, so the repository can be private. The token goes only to GitHub's API,
// never to the download address GitHub redirects to, nor to anyone else.
describe("Cloudflare: release files from a private repository", () => {
  afterEach(() => vi.unstubAllGlobals());
  const API = "https://api.github.com/repos/JahvonM/transittrack";
  const TOKEN = "github_pat_synthetic_never_real";
  const env = () => ({ ASSETS: asset(""), GITHUB_RELEASES_TOKEN: TOKEN });
  const privateGithub = ({ assetUrl = `${API}/releases/assets/77`, name = "kiosk-build-13.apk", tag = "kiosk-build-13" } = {}) => {
    const calls = [];
    vi.stubGlobal("fetch", async (url, init = {}) => {
      calls.push({ url, init });
      if (url === `${API}/releases/tags/${tag}`) return Response.json({ tag_name: tag, assets: [{ name, state: "uploaded", url: assetUrl }] });
      if (url === assetUrl) return new Response(null, { status: 302, headers: { Location: "https://objects.githubusercontent.example/signed?x=1" } });
      if (url === "https://objects.githubusercontent.example/signed?x=1") return new Response("FILE-BYTES", { status: 200, headers: { "Content-Length": "10" } });
      return new Response("missing", { status: 404 });
    });
    return calls;
  };

  it("reads a tablet update through the API and sends the token only to the API", async () => {
    const calls = privateGithub();
    const res = await worker.fetch(new Request("https://app.mcsweenstransport.com/native-releases/kiosk-build-13.apk"), env());
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("FILE-BYTES");
    expect(res.headers.get("content-type")).toBe("application/vnd.android.package-archive");
    expect(calls.map((c) => c.url)).toEqual([`${API}/releases/tags/kiosk-build-13`, `${API}/releases/assets/77`, "https://objects.githubusercontent.example/signed?x=1"]);
    expect(calls[0].init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(calls[1].init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(calls[1].init.redirect).toBe("manual");
    expect(calls[2].init.headers.Authorization).toBeUndefined();
    expect(JSON.stringify(res.headers)).not.toContain(TOKEN);
  });

  it("refuses an asset address that isn't GitHub's API, without sending the token there", async () => {
    const calls = privateGithub({ assetUrl: "https://evil.example/steal" });
    const res = await worker.fetch(new Request("https://app.mcsweenstransport.com/native-releases/kiosk-build-13.apk"), env());
    expect(res.status).toBe(404);
    expect(calls.map((c) => c.url)).toEqual([`${API}/releases/tags/kiosk-build-13`]);
  });

  it("serves a desktop installer as a download, privately or publicly", async () => {
    let calls = privateGithub({ tag: "desktop-v0.3.0", name: "TransitTrack-Desktop-Setup-0.3.0.exe" });
    let res = await worker.fetch(new Request("https://app.mcsweenstransport.com/native-releases/desktop-v0.3.0/TransitTrack-Desktop-Setup-0.3.0.exe"), env());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="TransitTrack-Desktop-Setup-0.3.0.exe"');
    expect(calls[0].url).toBe(`${API}/releases/tags/desktop-v0.3.0`);
    calls = [];
    vi.stubGlobal("fetch", async (url, init) => { calls.push({ url, init }); return new Response("EXE", { status: 200 }); });
    res = await worker.fetch(new Request("https://app.mcsweenstransport.com/native-releases/desktop-v0.3.0/TransitTrack-Desktop-Setup-0.3.0.exe"), { ASSETS: asset("") });
    expect(res.status).toBe(200);
    expect(calls[0].url).toBe("https://github.com/JahvonM/transittrack/releases/download/desktop-v0.3.0/TransitTrack-Desktop-Setup-0.3.0.exe");
  });

  it("serves nothing but those names", async () => {
    const calls = privateGithub();
    for (const path of ["/native-releases/desktop-v0.3.0/TransitTrack-Desktop-Setup-0.3.1.exe", "/native-releases/desktop-v0.3.0/other.exe",
      "/native-releases/desktop-v01.3.0/TransitTrack-Desktop-Setup-01.3.0.exe", "/native-releases/kiosk-build-13/kiosk-build-13.apk", "/native-releases/desktop-releases.json.bak"]) {
      expect((await worker.fetch(new Request("https://app.mcsweenstransport.com" + path), env())).status, path).toBe(404);
    }
    expect(calls).toHaveLength(0);
  });

  it("lists desktop releases only, each with just its installer, linked through the website", async () => {
    const calls = [];
    vi.stubGlobal("fetch", async (url, init) => {
      calls.push({ url, init });
      return Response.json([
        { tag_name: "desktop-v0.3.0", draft: false, prerelease: false, published_at: "2026-12-10T12:00:00Z", body: "notes", author: { login: "x" },
          assets: [{ name: "TransitTrack-Desktop-Setup-0.3.0.exe", state: "uploaded", size: 123, digest: "sha256:" + "a".repeat(64), url: `${API}/releases/assets/1`, browser_download_url: "https://github.com/x" },
            { name: "latest.yml", state: "uploaded", size: 1 }] },
        { tag_name: "kiosk-build-17", assets: [{ name: "kiosk-build-17.apk" }] },
        { tag_name: "desktop-vX", assets: [] },
      ]);
    });
    const res = await worker.fetch(new Request("https://app.mcsweenstransport.com/native-releases/desktop-releases.json"), env());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
    expect(await res.json()).toEqual([{ tag_name: "desktop-v0.3.0", draft: false, prerelease: false, published_at: "2026-12-10T12:00:00Z",
      assets: [{ name: "TransitTrack-Desktop-Setup-0.3.0.exe", state: "uploaded", size: 123, digest: "sha256:" + "a".repeat(64),
        browser_download_url: "https://app.mcsweenstransport.com/native-releases/desktop-v0.3.0/TransitTrack-Desktop-Setup-0.3.0.exe" }] }]);
    expect(calls[0].url).toBe(`${API}/releases?per_page=30`);
    expect(calls[0].init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("says busy when GitHub limits it, and keeps a good list for five minutes", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 403 }));
    let res = await worker.fetch(new Request("https://app.mcsweenstransport.com/native-releases/desktop-releases.json"), env());
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("60");
    const stored = new Map();
    vi.stubGlobal("caches", { default: { match: async (k) => stored.get(k.url)?.clone() || null, put: async (k, r) => { stored.set(k.url, r); } } });
    let calls = 0;
    vi.stubGlobal("fetch", async () => { calls += 1; return Response.json([]); });
    for (let i = 0; i < 3; i++) {
      res = await worker.fetch(new Request("https://app.mcsweenstransport.com/native-releases/desktop-releases.json"), env());
      expect(res.status).toBe(200);
    }
    expect(calls).toBe(1);
  });
});

// mcsweenstransport.com/tv: the short address typed into Downloader on the
// office TV hands over the newest McSween TV app (release tv-app).
describe("Cloudflare: the McSween TV app download", () => {
  afterEach(() => vi.unstubAllGlobals());
  const github = (status = 200) => {
    const calls = [];
    vi.stubGlobal("fetch", async (url, init) => {
      calls.push({ url, init });
      return new Response(status === 200 ? "TV-APK" : "missing", { status, headers: { "Content-Length": "6" } });
    });
    return calls;
  };

  it("/tv downloads mcsween-tv.apk from the tv-app release", async () => {
    for (const path of ["/tv", "/tv/"]) {
      const calls = github();
      const res = await worker.fetch(new Request("https://mcsweenstransport.com" + path), { ASSETS: asset("") });
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("TV-APK");
      expect(res.headers.get("content-type")).toBe("application/vnd.android.package-archive");
      expect(res.headers.get("content-disposition")).toBe('attachment; filename="mcsween-tv.apk"');
      expect(res.headers.get("cache-control")).toBe("public, max-age=300");
      expect(calls.map((c) => c.url)).toEqual(["https://github.com/JahvonM/transittrack/releases/download/tv-app/mcsween-tv.apk"]);
    }
  });

  it("says so plainly before the first build, and only /tv itself is the download", async () => {
    github(404);
    const res = await worker.fetch(new Request("https://mcsweenstransport.com/tv"), { ASSETS: asset("") });
    expect(res.status).toBe(404);
    expect(await res.text()).toMatch(/hasn't been built yet/);
    const calls = github();
    for (const path of ["/tvx", "/tv/app", "/display/tv"]) {
      const other = await worker.fetch(new Request("https://mcsweenstransport.com" + path), { ASSETS: asset("<html>app</html>") });
      expect(other.headers.get("x-from"), path).toBe("assets");
    }
    expect(calls).toHaveLength(0);
  });

  it("runs the worker for /tv even when it's opened as a page", () => {
    const config = readFileSync(new URL("../../../cloudflare/wrangler.jsonc", import.meta.url), "utf8");
    expect(config).toMatch(/"run_worker_first":\s*\["\/tv",\s*"\/tv\/"\]/);
  });
});
