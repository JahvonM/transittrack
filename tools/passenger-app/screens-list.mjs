// The list of the phone app's screens (app-update/latest.json), written into
// every build of the website.
//
// The McSween Transport phone app (passenger-app/) carries its screens inside
// it. When the website is published, the app reads this list, downloads only
// the files whose fingerprint (SHA-256) it doesn't already have, checks each
// one against the list, and switches to them the next time it opens. The
// files come straight from the website, where they are served anyway: the
// list is all that is added.
//
// Left out: files the phone app never opens (the Home Screen copies of the
// page for tablets, Cloudflare's _headers) and the list itself.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

export const LIST_DIR = "app-update";
export const LIST_FILE = `${LIST_DIR}/latest.json`;
export const LIST_KIND = "mcsween-phone-screens";

// Which build of the screens this is: the name of its main script, the same
// name the app reports as its version (appVersion() in src/lib/breadcrumbs.js).
export function screensVersion(indexHtml) {
  const m = /<script[^>]*type="module"[^>]*src="\/assets\/(index-[A-Za-z0-9_-]+)\.js"/.exec(indexHtml)
    || /<script[^>]*src="\/assets\/(index-[A-Za-z0-9_-]+)\.js"[^>]*type="module"/.exec(indexHtml);
  return m ? m[1] : null;
}

export function shouldList(file) {
  if (file === "_headers" || file.startsWith(`${LIST_DIR}/`)) return false;
  if (file.split("/").some((part) => part.startsWith("."))) return false;
  if (file.endsWith(".map")) return false;
  // Only index.html is the app's page; the other pages are copies of it for
  // the tablets' Home Screen icons.
  if (file.endsWith(".html") && file !== "index.html") return false;
  return true;
}

function walk(dir, root = dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, root, out);
    else out.push(relative(root, full).split(sep).join("/"));
  }
  return out;
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

// `version` is only given by the simulator test (broken-screens.mjs), whose
// page has no script to take the name from.
export function buildScreensList(dir, { minAppBuild = 1, built = new Date().toISOString(), version: named } = {}) {
  const version = named || screensVersion(readFileSync(join(dir, "index.html"), "utf8"));
  if (!version) return null;
  const files = walk(dir).filter(shouldList).map((file) => {
    const buf = readFileSync(join(dir, file));
    return { file, sha256: sha256(buf), size: buf.length };
  });
  return { kind: LIST_KIND, version, built, minAppBuild, files };
}

// The oldest phone app (its build number in the App Store) these screens run
// on. Raise it in passenger-app/screens.json when the screens start needing
// something new from the app itself (a new plugin, for instance), so older
// apps keep their screens until they're updated from the App Store.
export function readMinAppBuild(file) {
  try {
    const n = JSON.parse(readFileSync(file, "utf8")).minAppBuild;
    return Number.isInteger(n) && n >= 1 ? n : 1;
  } catch {
    return 1;
  }
}

export function writeScreensList(dir, options) {
  const list = buildScreensList(dir, options);
  if (!list) return null;
  mkdirSync(join(dir, LIST_DIR), { recursive: true });
  writeFileSync(join(dir, LIST_FILE), JSON.stringify(list));
  return list;
}
