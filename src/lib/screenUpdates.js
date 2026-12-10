// Newer screens for the McSween Transport phone app (passenger-app/).
//
// The app carries its screens inside it. When the website is published, its
// build lists every file with its fingerprint (app-update/latest.json, see
// tools/passenger-app/screens-list.mjs). The app reads that list, downloads
// only the files it doesn't already have, and the updater plugin checks each
// one against its fingerprint before keeping it. The new screens open the next
// time the app is opened or comes back from the background, never in the
// middle of something.
//
// Going back: every time the screens open they say they're ready
// (screensReady below). New screens that don't say so in time (they crash, or
// a file is missing) are dropped by the plugin, which reopens the ones before;
// they're remembered as failed and never tried again.
//
// Only the phone app does any of this: on the website, the tablets and the
// Driver app nothing here runs.
import { APP_ORIGIN } from "@/lib/bookingSite";
import { isBundledApp } from "@/lib/appOrigin";
import { appVersion } from "@/lib/breadcrumbs";

// Where the list is read from. Only the simulator test in
// .github/workflows/passenger-app.yml builds the app with another address
// (the test machine itself); the App Store app always uses the website.
export const SCREENS_ORIGIN = String(import.meta.env.VITE_SCREENS_ORIGIN || APP_ORIGIN).replace(/\/+$/, "");
export const LIST_PATH = "/app-update/latest.json";
export const LIST_KIND = "mcsween-phone-screens";

const VERSION = /^index-[A-Za-z0-9_-]{4,40}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/;
const MAX_FILES = 5000;
// How often to look. A typical publish changes about 2 MB of files, so after
// a check that finds nothing new the app waits 6 hours before the next one.
// Right after a download it looks again the next time it opens (a newer
// version may already be out); after an error, not for 30 minutes.
export const QUIET_MS = 6 * 60 * 60_000;
export const RETRY_MS = 30 * 60_000;
const QUIET_KEY = "tt_screens_checked_at";

// A file named in the list: plain names only, never "..", a leading "/" or a
// hidden file, so a download can only land inside the screens' own folder.
export function safeFileName(file) {
  if (typeof file !== "string" || file.length > 300) return false;
  const parts = file.split("/");
  return parts.length <= 8 && parts.every((p) => SEGMENT.test(p));
}

// The list as published, or null if anything about it is off.
export function parseScreensList(data) {
  let list = data;
  if (typeof list === "string") {
    try { list = JSON.parse(list); } catch { return null; }
  }
  if (!list || typeof list !== "object" || list.kind !== LIST_KIND) return null;
  if (!VERSION.test(String(list.version || ""))) return null;
  if (!Number.isInteger(list.minAppBuild) || list.minAppBuild < 1) return null;
  if (!Array.isArray(list.files) || list.files.length < 1 || list.files.length > MAX_FILES) return null;
  const seen = new Set();
  const files = [];
  for (const f of list.files) {
    if (!f || !safeFileName(f.file) || !SHA256.test(String(f.sha256 || "")) || seen.has(f.file)) return null;
    seen.add(f.file);
    files.push({ file: f.file, sha256: f.sha256 });
  }
  if (!seen.has("index.html")) return null;
  return { version: list.version, minAppBuild: list.minAppBuild, files };
}

// The website address of a listed file. The site serves its page at "/".
export function fileUrl(origin, file) {
  if (file === "index.html") return `${origin}/`;
  return `${origin}/${file.split("/").map(encodeURIComponent).join("/")}`;
}

// What to do about a list: nothing, or download it.
export function planUpdate({ list, current, appBuild, failed = [] }) {
  if (!list) return { action: "none", reason: "no list" };
  if (list.version === current) return { action: "none", reason: "up to date" };
  if (failed.includes(list.version)) return { action: "none", reason: "failed before" };
  if (!Number.isInteger(appBuild) || appBuild < list.minAppBuild) return { action: "none", reason: "needs a newer app" };
  return { action: "download", reason: "newer screens" };
}

// Downloaded screens that are no longer wanted: older ones never opened, and
// failed ones once a newer list replaces them (a failed version stays
// remembered while it is still the one published, so it isn't fetched again).
export function bundlesToRemove(bundles, { listVersion, currentId }) {
  return (bundles || []).filter((b) => b && b.id && b.id !== currentId && b.version !== listVersion
    && (b.status === "pending" || b.status === "error"));
}

const plugins = async () => {
  const [{ CapacitorUpdater }, { App }, { CapacitorHttp }] = await Promise.all([
    import("@capgo/capacitor-updater"),
    import("@capacitor/app"),
    import("@capacitor/core"),
  ]);
  return { updater: CapacitorUpdater, app: App, http: CapacitorHttp };
};

// One check: read the list, download what's new, and have it open next time.
export async function checkOnce({ updater, app, http, origin = SCREENS_ORIGIN, current = appVersion(), now = Date.now() }) {
  const info = await app.getInfo();
  const appBuild = Number.parseInt(String(info?.build || ""), 10);
  // Read with the phone's own connection (not the page's), so the website
  // needn't allow the app's address; the list is never taken from a cache.
  const res = await http.get({ url: `${origin}${LIST_PATH}?t=${now}`, headers: { Accept: "application/json", "Cache-Control": "no-cache" }, responseType: "json", connectTimeout: 15_000, readTimeout: 30_000 });
  if (!res || res.status !== 200) return { action: "none", reason: `list answered ${res?.status ?? "nothing"}` };
  const list = parseScreensList(res.data);
  const { bundles = [] } = (await updater.list()) || {};
  const { bundle: currentBundle } = (await updater.current()) || {};
  if (list) {
    for (const b of bundlesToRemove(bundles, { listVersion: list.version, currentId: currentBundle?.id })) {
      await updater.delete({ id: b.id }).catch(() => {});
    }
  }
  const failed = bundles.filter((b) => b.status === "error").map((b) => b.version);
  const plan = planUpdate({ list, current, appBuild, failed });
  if (plan.action !== "download") return plan;
  const waiting = bundles.find((b) => b.version === list.version && b.status === "pending");
  const bundle = waiting || await updater.download({
    version: list.version,
    url: `${origin}${LIST_PATH}`,
    manifest: list.files.map((f) => ({ file_name: f.file, file_hash: f.sha256, download_url: fileUrl(origin, f.file) })),
  });
  await updater.next({ id: bundle.id });
  return { action: "next", reason: waiting ? "already downloaded" : "downloaded", version: list.version };
}

// Whether to look now: not within 30 minutes of the last try in this run of
// the app, nor within 6 hours of a check that found nothing new.
export function shouldCheck({ now, lastAttempt = 0, lastQuiet = 0 }) {
  if (lastAttempt && now - lastAttempt < RETRY_MS) return false;
  if (lastQuiet && now - lastQuiet >= 0 && now - lastQuiet < QUIET_MS) return false;
  return true;
}

// Results after which there's nothing to do for a while.
const QUIET_REASONS = new Set(["up to date", "failed before", "needs a newer app"]);

const store = {
  get: () => { try { return Number(localStorage.getItem(QUIET_KEY)) || 0; } catch { return 0; } },
  set: (v) => { try { if (v) localStorage.setItem(QUIET_KEY, String(v)); else localStorage.removeItem(QUIET_KEY); } catch { /* ignore */ } },
};

let ready = false;
let running = null;
let lastAttempt = 0;

const log = (...parts) => { try { console.info(`[screens] ${parts.filter(Boolean).join(" ")}`); } catch { /* ignore */ } };

async function check() {
  if (running) return running;
  const now = Date.now();
  if (!shouldCheck({ now, lastAttempt, lastQuiet: store.get() })) return null;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
  lastAttempt = now;
  running = (async () => {
    try {
      const result = await checkOnce(await plugins());
      log(result.action, result.reason, result.version);
      if (result.action === "none" && QUIET_REASONS.has(result.reason)) store.set(Date.now());
      if (result.action === "next") store.set(0);
      return result;
    } catch (error) {
      // Nothing to show: the app keeps the screens it has and tries again later.
      log("check failed:", String(error?.message || error));
      return null;
    } finally {
      running = null;
    }
  })();
  return running;
}

// Called once the app's first screen has drawn: tells the updater these
// screens work (or they'd be dropped and the ones before reopened), then looks
// for newer ones shortly after and whenever the app comes back to the front.
export async function screensReady({ bundled = isBundledApp(), firstCheckDelay = 5_000 } = {}) {
  if (!bundled || ready) return false;
  ready = true;
  try {
    const { updater, app } = await plugins();
    await updater.notifyAppReady();
    log("ready", appVersion());
    setTimeout(() => { check(); }, firstCheckDelay);
    app.addListener("resume", () => { check(); });
    return true;
  } catch (error) {
    log("ready failed:", String(error?.message || error));
    return false;
  }
}
