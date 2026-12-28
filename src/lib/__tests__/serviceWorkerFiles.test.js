import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// After a release, a browser still on the old version asks for a file the
// server no longer has. Some hosts (app.mcsweenstransport.com) answer with
// the app's page, status 200, instead of "not found". The service worker must
// never save that or hand it to the app as a script, or a reload opens the
// same broken copy again ("Failed to fetch dynamically imported module").
const source = readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8");
const ORIGIN = "https://app.example";
const page = () => new Response("<!doctype html><html>app</html>", { status: 200, headers: { "Content-Type": "text/html" } });
const script = (body = "export default 1") => new Response(body, { status: 200, headers: { "Content-Type": "text/javascript" } });
const key = (r) => new URL(typeof r === "string" ? r : r.url, ORIGIN).pathname;

function memoryCaches() {
  const stores = new Map();
  const open = async (name) => {
    if (!stores.has(name)) {
      const m = new Map();
      stores.set(name, {
        m,
        put: async (r, res) => { m.set(key(r), res.clone()); },
        match: async (r) => m.get(key(r))?.clone() || undefined,
        delete: async (r) => m.delete(key(r)),
        keys: async () => [...m.keys()].map((p) => new Request(ORIGIN + p)),
      });
    }
    return stores.get(name);
  };
  const match = async (r, opts = {}) => {
    const names = opts.cacheName ? [opts.cacheName] : [...stores.keys()];
    for (const n of names) { const hit = await stores.get(n)?.match(r); if (hit) return hit; }
    return undefined;
  };
  return { open, match, keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n), stores };
}

function load(fetchImpl) {
  const caches = memoryCaches();
  const listeners = {};
  const fetch = vi.fn(fetchImpl);
  const context = vm.createContext({
    Response, Request, URL, Set, Map, Date, setTimeout, clearTimeout, fetch, caches, importScripts() {},
    self: { addEventListener(name, handler) { listeners[name] = handler; }, location: { origin: ORIGIN }, skipWaiting() {}, clients: { claim: async () => {} } },
  });
  vm.runInContext(source, context);
  return { context, caches, listeners, fetch };
}

describe("app files after a release", () => {
  it("never hands the app's page to the app as a missing script, and never saves it", async () => {
    const { context, caches } = load(async () => page());
    const res = await context.cacheFirst(new Request(ORIGIN + "/assets/Admin-OLD.js"), "tt-assets-v1");
    expect(res.status).toBe(404);
    const assets = await caches.open("tt-assets-v1");
    expect(await assets.match("/assets/Admin-OLD.js")).toBeUndefined();
  });

  it("drops a page saved in place of a file by an older worker and fetches the real file", async () => {
    const { context, caches, fetch } = load(async () => script("real"));
    const assets = await caches.open("tt-assets-v1");
    await assets.put("/assets/Admin-NEW.js", page());
    const res = await context.cacheFirst(new Request(ORIGIN + "/assets/Admin-NEW.js"), "tt-assets-v1");
    expect(await res.text()).toBe("real");
    expect(fetch).toHaveBeenCalledTimes(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(await (await assets.match("/assets/Admin-NEW.js")).text()).toBe("real");
  });

  it("still serves real saved files straight from the saved copy (offline)", async () => {
    const { context, caches, fetch } = load(async () => { throw new Error("offline"); });
    const assets = await caches.open("tt-assets-v1");
    await assets.put("/assets/index-A.js", script("saved"));
    const res = await context.cacheFirst(new Request(ORIGIN + "/assets/index-A.js"), "tt-assets-v1");
    expect(await res.text()).toBe("saved");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("doesn't switch to a new version whose files come back as the app's page", async () => {
    const html = '<html><script type="module" src="/assets/index-B.js"></script></html>';
    const { context, caches } = load(async (path) => {
      const p = String(path);
      if (p === "/offline-manifest.json") return new Response(JSON.stringify({ files: ["assets/index-B.js", "assets/Admin-B.js"] }), { headers: { "Content-Type": "application/json" } });
      if (p.endsWith("Admin-B.js")) return page(); // gone again, or not there yet
      return script();
    });
    const shell = await caches.open("tt-shell-v1");
    await shell.put("/", new Response("<html>version A</html>", { headers: { "Content-Type": "text/html" } }));
    expect(await context.stage(html)).toBe(false);
    expect(await (await shell.match("/")).text()).toBe("<html>version A</html>");
    expect(await (await caches.open("tt-assets-v1")).match("/assets/Admin-B.js")).toBeUndefined();
  });

  it("clears pages saved as files when the new worker takes over, and keeps real files", async () => {
    const { caches, listeners } = load(async () => script());
    const assets = await caches.open("tt-assets-v1");
    await assets.put("/assets/Admin-OLD.js", page());
    await assets.put("/assets/index-A.js", script());
    const waits = [];
    listeners.activate({ waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    expect(await assets.match("/assets/Admin-OLD.js")).toBeUndefined();
    expect(await assets.match("/assets/index-A.js")).toBeDefined();
  });

  it("re-creates the reported crash: old saved page, file gone, reload", async () => {
    // Before: the saved copy is version A and Admin-A.js is missing from the
    // saved files; the server has moved on and answers with its page.
    const { context, caches } = load(async () => page());
    const shell = await caches.open("tt-shell-v1");
    await shell.put("/", new Response("<html>version A</html>", { headers: { "Content-Type": "text/html" } }));
    const first = await context.cacheFirst(new Request(ORIGIN + "/assets/Admin-A.js"), "tt-assets-v1");
    const second = await context.cacheFirst(new Request(ORIGIN + "/assets/Admin-A.js"), "tt-assets-v1");
    // Both tries say "not found" (so the app reloads into the newest version)
    // instead of the second one serving a saved page as the script.
    expect([first.status, second.status]).toEqual([404, 404]);
  });
});

// A phone kept opening a saved copy from weeks before, whose Staff portal
// file was neither saved nor on the website any more: every open failed the
// same way ("Failed to fetch dynamically imported module"), and reloading
// opened the same copy again.
const urlOf = (r) => new URL(typeof r === "string" ? r : r.url, ORIGIN).pathname;
const list = (files) => new Response(JSON.stringify({ files }), { headers: { "Content-Type": "application/json" } });
const html = (v) => `<html><script type="module" src="/assets/index-${v}.js"></script></html>`;
const notFound = () => new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain" } });
async function savedCopy(caches, v, { files = null, code = "" } = {}) {
  const shell = await caches.open("tt-shell-v1");
  await shell.put("/", new Response(html(v), { headers: { "Content-Type": "text/html" } }));
  if (files) await shell.put("/__tt-saved-files", new Response(JSON.stringify(files)));
  const assets = await caches.open("tt-assets-v1");
  await assets.put(`/assets/index-${v}.js`, script(code));
  return { shell, assets };
}
const has = async (cache, path) => !!(await cache.match(path));

describe("switching to a new version", () => {
  it("doesn't switch, or drop the saved copy's screens, without the new version's own file list", async () => {
    const { context, caches } = load(async (r) => {
      if (urlOf(r) === "/offline-manifest.json") throw new Error("connection dropped");
      return script();
    });
    const { shell, assets } = await savedCopy(caches, "A");
    await assets.put("/assets/Staff-A.js", script());
    expect(await context.stage(html("B"))).toBe(false);
    expect(await (await shell.match("/")).text()).toBe(html("A"));
    expect(await has(assets, "/assets/Staff-A.js")).toBe(true);
  });

  it("doesn't switch when the file list is another version's", async () => {
    const { context, caches } = load(async (r) => urlOf(r) === "/offline-manifest.json" ? list(["assets/index-C.js", "assets/Staff-C.js"]) : script());
    const { shell } = await savedCopy(caches, "A");
    expect(await context.stage(html("B"))).toBe(false);
    expect(await (await shell.match("/")).text()).toBe(html("A"));
  });

  it("switches once every listed file is saved, keeps the new list, and drops the old version's files", async () => {
    const { context, caches } = load(async (r) => urlOf(r) === "/offline-manifest.json" ? list(["assets/index-B.js", "assets/Staff-B.js"]) : script());
    const { shell, assets } = await savedCopy(caches, "A");
    await assets.put("/assets/Staff-A.js", script());
    expect(await context.stage(html("B"))).toBe(true);
    expect(await (await shell.match("/")).text()).toBe(html("B"));
    expect(await has(assets, "/assets/Staff-B.js")).toBe(true);
    expect(await has(assets, "/assets/Staff-A.js")).toBe(false);
    expect(JSON.parse(await (await shell.match("/__tt-saved-files")).text())).toEqual(expect.arrayContaining(["/assets/index-B.js", "/assets/Staff-B.js"]));
  });

  it("clears files from updates that never finished, and keeps the saved version's", async () => {
    const { context, caches } = load(async (r) => {
      const p = urlOf(r);
      if (p === "/offline-manifest.json") return list(["assets/index-B.js", "assets/Staff-B.js"]);
      return p === "/assets/Staff-B.js" ? notFound() : script(); // this update can't finish either
    });
    const { shell, assets } = await savedCopy(caches, "A", { files: ["/assets/index-A.js", "/assets/Staff-A.js"] });
    await assets.put("/assets/Staff-A.js", script());
    await assets.put("/assets/Staff-X.js", script()); // left by an earlier update that didn't finish
    expect(await context.stage(html("B"))).toBe(false);
    expect(await has(assets, "/assets/Staff-X.js")).toBe(false);
    expect(await has(assets, "/assets/Staff-A.js")).toBe(true);
    expect(await has(assets, "/assets/index-A.js")).toBe(true);
    expect(await (await shell.match("/")).text()).toBe(html("A"));
  });

  it("clears nothing early for a copy saved before file lists were kept", async () => {
    const { context, caches } = load(async (r) => {
      const p = urlOf(r);
      if (p === "/offline-manifest.json") return list(["assets/index-B.js", "assets/Staff-B.js"]);
      return p === "/assets/Staff-B.js" ? notFound() : script();
    });
    const { assets } = await savedCopy(caches, "A");
    await assets.put("/assets/Staff-A.js", script());
    expect(await context.stage(html("B"))).toBe(false);
    expect(await has(assets, "/assets/Staff-A.js")).toBe(true);
  });
});

describe("a saved copy that can't open its own screens", () => {
  it("is forgotten when its own screen's file is neither saved nor on the website", async () => {
    const { context, caches } = load(async () => notFound());
    const { shell } = await savedCopy(caches, "A", { files: ["/assets/index-A.js"], code: 'import("./assets/StaffPortal-A.js")' });
    const res = await context.cacheFirst(new Request(ORIGIN + "/assets/StaffPortal-A.js"), "tt-assets-v1");
    expect(res.status).toBe(404);
    expect(await shell.match("/")).toBeUndefined();
    expect(await shell.match("/__tt-saved-files")).toBeUndefined();
  });

  it("is forgotten when the website answers with its page instead of the file", async () => {
    const { context, caches } = load(async () => page());
    const { shell } = await savedCopy(caches, "A", { code: 'import("./assets/StaffPortal-A.js")' });
    expect((await context.cacheFirst(new Request(ORIGIN + "/assets/StaffPortal-A.js"), "tt-assets-v1")).status).toBe(404);
    expect(await shell.match("/")).toBeUndefined();
  });

  it("is kept when the missing file is an older version's (a screen still open on it)", async () => {
    const { context, caches } = load(async () => notFound());
    const { shell } = await savedCopy(caches, "B", { code: 'import("./assets/StaffPortal-B.js")' });
    expect((await context.cacheFirst(new Request(ORIGIN + "/assets/StaffPortal-A.js"), "tt-assets-v1")).status).toBe(404);
    expect(await (await shell.match("/")).text()).toBe(html("B"));
  });

  it("is kept when the website can't be reached", async () => {
    const { context, caches } = load(async () => { throw new Error("offline"); });
    const { shell } = await savedCopy(caches, "A", { code: 'import("./assets/StaffPortal-A.js")' });
    await expect(context.cacheFirst(new Request(ORIGIN + "/assets/StaffPortal-A.js"), "tt-assets-v1")).rejects.toThrow("offline");
    expect(await (await shell.match("/")).text()).toBe(html("A"));
  });

  it("is kept when the website still has the file, which is saved again", async () => {
    const { context, caches } = load(async () => script("staff"));
    const { shell, assets } = await savedCopy(caches, "A", { code: 'import("./assets/StaffPortal-A.js")' });
    expect(await (await context.cacheFirst(new Request(ORIGIN + "/assets/StaffPortal-A.js"), "tt-assets-v1")).text()).toBe("staff");
    await new Promise((r) => setTimeout(r, 0));
    expect(await has(assets, "/assets/StaffPortal-A.js")).toBe(true);
    expect(await (await shell.match("/")).text()).toBe(html("A"));
  });
});
