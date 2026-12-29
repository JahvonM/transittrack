// TransitTrack service worker: lets the app open with no WiFi, and handles
// push notifications (the Firebase part lives in firebase-messaging-sw.js).
//
// - Pages: open the fully saved app immediately, then check and stage
//   updates in the background. Live data refreshes inside the app.
// - App files (/assets/*): the whole build is saved in the background, so
//   every screen - including ones not opened yet - works offline.
// - Live data (/api, /functions) is never cached here; screens keep their
//   own saved copies and upload queued work when back online.
// Push comes from Google's servers. If they can't be reached while this
// worker installs, offline support must still install, so a failure here
// only turns push off until the next update.
try { importScripts("/firebase-messaging-sw.js"); } catch { /* push unavailable for now */ }

const VERSION = "1";
const SHELL = "tt-shell-v" + VERSION;
const ASSETS = "tt-assets-v" + VERSION;
const RUNTIME = "tt-runtime-v" + VERSION;
const FIRST_NAV_TIMEOUT_MS = 30000;
const STATIC_FILES = ["/images/boarding-coast.webp", "/images/boarding-coaster.webp", "/images/mcsween-van-cut.webp", "/images/mcsween-van.webp", "/manifest.webmanifest", "/brand/icon.svg", "/brand/favicon-32.png", "/brand/apple-touch-icon.png", "/brand/icon-192.png"];

// A version is only switched to once it's complete: the new page and every
// file it (or any screen) needs must all be saved first. Until then the
// saved copy stays on the last version that fully worked, so a tablet that
// loses signal half-way through an update still opens.
let lastCheck = 0;
let lastHtml = "";
let staging = null;

// Tablet pages added to a Home Screen as apps of their own (the same list as
// src/lib/homeScreenPages.js). The saved copy is the app's main page; for one
// of these paths it is handed out naming that app's manifest, so iPad Safari
// saves the icon to open there. What gets saved is always the main page.
const HOME_SCREEN_PAGES = [
  { path: "/kiosk/signup", manifest: "/signup.webmanifest?v=signup1", title: "Sign-up" },
  { path: "/parts", manifest: "/parts.webmanifest?v=parts1", title: "Parts" },
  { path: "/workshop", manifest: "/workshop.webmanifest?v=workshop1", title: "Workshop" },
  { path: "/tv-remote", manifest: "/tv-remote.webmanifest?v=tvremote1", title: "TV Remote" },
];
const MAIN_APP = { manifest: "/manifest.webmanifest?v=mcsween1", title: "McSween" };
const homeScreenPage = (path) => HOME_SCREEN_PAGES.find((p) => p.path === String(path || "").replace(/\/+$/, "")) || null;
const withHomeScreenApp = (html, { manifest, title }) => String(html)
  .replace(/(<link rel="manifest" href=")[^"]*(")/, `$1${manifest}$2`)
  .replace(/(<meta name="apple-mobile-web-app-title" content=")[^"]*(")/, `$1${title}$2`);

const assetRefs = (html) => [...html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)"/g)].map((m) => m[1]);

// Some hosts answer a request for an app file the build no longer has with
// the app's page (status 200, text/html) instead of "not found". That is
// never one of the app's files, so it counts as missing: it isn't saved, and
// it's never handed to the app as a script or style.
const pageInstead = (path, response) => path.startsWith("/assets/") && (response?.headers?.get("content-type") || "").includes("text/html");

// The saved version's list of files, kept beside its page in the shell cache.
const SAVED_FILES = "/__tt-saved-files";
const pathOf = (req) => new URL(req.url).pathname;

async function savedFiles(shell) {
  try {
    const res = await shell.match(SAVED_FILES);
    const list = res ? await res.json() : null;
    return Array.isArray(list) ? new Set(list) : null;
  } catch { return null; }
}

async function stage(html) {
  const cache = await caches.open(ASSETS);
  const shell = await caches.open(SHELL);
  // The version's own list of every file, including the screens it opens
  // later. Without it (the connection dropped, or the list is another
  // version's) those screens can't be saved: switching anyway left a saved
  // copy that opened but couldn't open its screens once the website moved
  // on, so the saved copy stays on the last version that fully worked.
  let files = null;
  try {
    const res = await fetch("/offline-manifest.json", { cache: "no-store" });
    if (res.ok) files = (await res.json()).files;
  } catch { /* offline */ }
  if (!Array.isArray(files)) return false;
  const listed = new Set(files.map((f) => "/" + String(f).replace(/^\//, "")));
  const refs = assetRefs(html);
  if (refs.some((p) => !listed.has(p))) return false;
  const wanted = new Set([...refs, ...listed, ...STATIC_FILES]);
  // Files from updates that never finished belong neither to the saved
  // version nor to this one: clear them first, so storage can't fill up
  // with them and stop every later update. The saved version's files stay.
  // A copy saved before its list was kept: nothing is cleared until it's
  // replaced (it can't say which files it needs).
  const savedPage = await shell.match("/");
  const keep = savedPage ? await savedFiles(shell) : new Set();
  if (keep) {
    for (const req of await cache.keys()) {
      const p = pathOf(req);
      if (p.startsWith("/assets/") && !wanted.has(p) && !keep.has(p)) await cache.delete(req);
    }
  }
  const have = new Set((await cache.keys()).map(pathOf));
  let missing = 0;
  for (const path of wanted) {
    if (have.has(path)) continue;
    try {
      const r = await fetch(path, { cache: "no-store" });
      if (r.ok && !pageInstead(path, r)) await cache.put(path, r); else missing++;
    } catch { missing++; }
  }
  if (missing) return false; // keep the last working version; try again later
  await shell.put("/", new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } }));
  await shell.put(SAVED_FILES, new Response(JSON.stringify([...wanted]), { headers: { "Content-Type": "application/json" } }));
  // Only now drop files the new version no longer uses.
  for (const req of await cache.keys()) {
    const p = pathOf(req);
    if (p.startsWith("/assets/") && !wanted.has(p)) await cache.delete(req);
  }
  return true;
}

// A saved copy that can't open one of its own screens: the file is neither
// saved nor on the website any more (an older worker saved the copy without
// it). Every reload opened the same copy and failed the same way, for weeks
// on one phone, so forget it: the next open loads the current version from
// the website, which is then saved instead. Only when the saved copy's own
// code names the missing file. A screen still open on an older version
// leaves a good saved copy alone, and so does a website that can't be
// reached (this only runs on its "not found").
async function forgetBrokenCopy(path) {
  try {
    const shell = await caches.open(SHELL);
    const saved = await shell.match("/");
    if (!saved) return false;
    const refs = assetRefs(await saved.text());
    const name = path.slice("/assets/".length);
    let own = refs.includes(path);
    for (const ref of refs) {
      if (own) break;
      if (!ref.endsWith(".js")) continue;
      const code = await caches.match(ref, { cacheName: ASSETS, ignoreVary: true });
      if (code && (await code.text()).includes(name)) own = true;
    }
    if (!own) return false;
    await shell.delete("/");
    await shell.delete(SAVED_FILES);
    lastHtml = ""; // the next page served stages straight away
    return true;
  } catch { return false; }
}

// Saves `html` (the page just served) as the offline copy once all of its
// files are saved. A new version is staged straight away; the same version
// is re-checked at most every 10 minutes. One run at a time.
function update(html, { force = false } = {}) {
  if (staging) return staging;
  if (!force && html === lastHtml && Date.now() - lastCheck < 10 * 60 * 1000) return Promise.resolve(true);
  staging = (async () => {
    try {
      const ok = await stage(html);
      if (ok) { lastHtml = html; lastCheck = Date.now(); }
      return ok;
    } catch { return false; }
    finally { staging = null; }
  })();
  return staging;
}

async function htmlOf(response) {
  const type = response.headers.get("content-type") || "";
  if (!response.ok || !type.includes("text/html")) return null;
  return response.text();
}

async function fetchAndStage({ force = false } = {}) {
  const html = await htmlOf(await fetch("/", { cache: "no-store" }));
  return html ? update(html, { force }) : false;
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(fetchAndStage({ force: true }).catch(() => false));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL, ASSETS, RUNTIME]);
    for (const name of await caches.keys()) if (name.startsWith("tt-") && !keep.has(name)) await caches.delete(name);
    await self.clients.claim();
    // An earlier version of this worker could save the app's page in place
    // of a missing file; drop those so the real file is fetched. After taking
    // over the open pages, so they aren't kept waiting for it.
    try {
      const assets = await caches.open(ASSETS);
      for (const req of await assets.keys()) {
        if (pageInstead(new URL(req.url).pathname, await assets.match(req))) await assets.delete(req);
      }
    } catch { /* storage unavailable: the fetch handler also skips them */ }
  })());
});

// Tablets ask for the new version to be fully saved before they reload into
// it (src/lib/tabletUpdate.js), so an update never leaves them half-way.
self.addEventListener("message", (event) => {
  if (event.data?.type !== "tt-stage-update") return;
  const port = event.ports?.[0];
  event.waitUntil(fetchAndStage({ force: true }).catch(() => false).then((ok) => port?.postMessage({ ok })));
});

// Only a device without a saved app waits for its initial page request.
// A late response can still finish saving the app in the background.
async function withDeadline(request, ms) {
  let timer;
  try {
    return await Promise.race([request, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), ms);
    })]);
  } finally { clearTimeout(timer); }
}

function connectionRecovery() {
  return new Response(
    `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#091116"><title>Connecting · McSween Transport</title></head><body style="font-family:system-ui,sans-serif;background:#091116;color:#f1f4ee;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;box-sizing:border-box"><main style="max-width:440px;text-align:center"><h1>Let’s get connected</h1><p style="color:#aebec5;line-height:1.7">McSween Transport couldn’t finish loading. Your connection may still be starting. Check Wi-Fi or mobile data, then try again.</p><button id="retry" style="background:#d6f54a;color:#14200b;border:0;border-radius:14px;padding:16px 28px;font:inherit;font-weight:700;min-height:48px">Try again</button><p style="font-size:13px;color:#aebec5">Saved records and tablet pairing have not been cleared.</p></main><script>document.getElementById('retry').onclick=()=>location.reload();window.addEventListener('online',()=>location.reload(),{once:true});</script></body></html>`,
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }
  );
}

async function page(event) {
  const network = fetch(event.request);
  const app = homeScreenPage(new URL(event.request.url).pathname);
  // Refresh the saved app in the background without delaying startup or
  // replacing the screen the driver is already using. A Home Screen page's
  // copy is saved as the main page.
  event.waitUntil(network.then(response => htmlOf(response.clone()))
    .then(html => html && update(app ? withHomeScreenApp(html, MAIN_APP) : html)).catch(() => {}));
  const cached = await caches.match("/", { cacheName: SHELL }).catch(() => null);
  if (cached && app) {
    const html = await cached.text().catch(() => null);
    if (html) return new Response(withHomeScreenApp(html, app), { headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
  if (cached) return cached;
  try {
    const response = await withDeadline(network, FIRST_NAV_TIMEOUT_MS);
    if (response.ok) return response;
    return cached || connectionRecovery();
  } catch {
    // Background staging may have completed while the connection was waiting.
    return cached || await caches.match("/", { cacheName: SHELL }).catch(() => null) || connectionRecovery();
  }
}

async function cacheFirst(request, cacheName) {
  const path = new URL(request.url).pathname;
  // ignoreVary: app files are saved with a plain request, but scripts load
  // with an Origin header; a "Vary: Origin" reply would never match offline.
  const cached = await caches.match(request, { ignoreVary: true });
  if (cached && !pageInstead(path, cached)) return cached;
  if (cached) caches.open(cacheName).then((c) => c.delete(request, { ignoreVary: true })).catch(() => {});
  const response = await fetch(request);
  // A file this version no longer has: say so plainly, so the app reloads
  // into the newest version instead of running a page as a script. If it's
  // the saved copy's own file, forget that copy before answering, so the
  // reload that follows doesn't open it again.
  const gone = pageInstead(path, response) || (path.startsWith("/assets/") && response.status === 404);
  if (gone && cacheName === ASSETS && new URL(request.url).origin === self.location.origin) await forgetBrokenCopy(path);
  if (pageInstead(path, response)) return new Response("", { status: 404, statusText: "Not Found" });
  if (response.ok || response.type === "opaque") {
    const cache = await caches.open(cacheName);
    cache.put(request, response.clone())
      .then(async () => {
        if (cacheName !== RUNTIME) return;
        const keys = await cache.keys();
        for (let i = 0; i < keys.length - 300; i++) await cache.delete(keys[i]); // keep the newest 300
      })
      .catch(() => {});
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/functions/")) return;
    if (req.mode === "navigate") { event.respondWith(page(event)); return; }
    if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/brand/") || url.pathname === "/manifest.webmanifest" || STATIC_FILES.includes(url.pathname)) {
      event.respondWith(cacheFirst(req, ASSETS));
    }
    return;
  }
  // Fonts and people's photos: keep a copy once seen.
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com" || req.destination === "image") {
    if (url.hostname.includes("mapbox")) return; // map tiles are handled by the map itself
    event.respondWith(cacheFirst(req, RUNTIME).catch(() => fetch(req)));
  }
});
