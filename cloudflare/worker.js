// Cloudflare runs this only for a request that matches no file and isn't a
// page being opened. Real files are served without running it, and a page
// being opened (Sec-Fetch-Mode: navigate) still gets the app (index.html)
// straight from the assets.
//
// A build file (/assets/...) this version doesn't have now answers "not
// found". It used to get the app's page with status 200, which a browser
// still on an older version then tried to run as a script ("Failed to fetch
// dynamically imported module"). Every other address gets what it got
// before: the assets' own answer, the app's page.
//
// App files published as GitHub releases are passed through from here, so
// nothing has to download them from GitHub itself and the repository can be
// private (docs/private-repository.md):
//   /native-releases/kiosk-build-<n>.apk
//       A tablet app update (kiosk-apk.yml). The tablet only accepts a direct
//       200 from this address, and checks the file's size, fingerprint,
//       version and signing key against the release Admin approved
//       (base44/shared/nativeRelease.ts) before installing it.
//   /native-releases/desktop-releases.json
//       The desktop releases (desktop-windows.yml), for the desktop app's
//       Updates window and Admin → Desktop app: only desktop-vX.Y.Z releases
//       and their installer, each with its size and SHA-256, linked here.
//   /native-releases/desktop-vX.Y.Z/TransitTrack-Desktop-Setup-X.Y.Z.exe
//       A desktop installer. The app checks its size and SHA-256 itself.
//   /tv
//       The newest McSween TV app (tv-app.yml, release tv-app), the short
//       address typed into Downloader on the office TV. It runs the worker
//       even when opened as a page (run_worker_first in wrangler.jsonc).
// With the GITHUB_RELEASES_TOKEN secret (read-only access to this
// repository's contents) they are read through GitHub's API, which works when
// the repository is private; without it, from the public download address.
// Nothing else in the repository can be reached through here, and the token
// is only ever sent to GitHub's API.
const REPO = "JahvonM/transittrack";
const PUBLIC_DOWNLOADS = `https://github.com/${REPO}/releases/download/`;
const API = `https://api.github.com/repos/${REPO}`;
const TABLET_FILE = /^\/native-releases\/(kiosk-build-[0-9]{1,9})\.apk$/;
const VERSION = "(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})";
const DESKTOP_FILE = new RegExp(`^/native-releases/(desktop-v${VERSION})/(TransitTrack-Desktop-Setup-\\2\\.\\3\\.\\4\\.exe)$`);
const DESKTOP_TAG = new RegExp(`^desktop-v${VERSION}$`);
const DESKTOP_LIST = "/native-releases/desktop-releases.json";
const TV_PATHS = new Set(["/tv", "/tv/"]);
export const TV_RELEASE = { tag: "tv-app", name: "mcsween-tv.apk" };
const LIST_SECONDS = 300;

const plain = (body, status) => new Response(body, {
  status,
  headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
});

function github(env, accept) {
  const headers = { "User-Agent": "mcsweenstransport-app", Accept: accept, "X-GitHub-Api-Version": "2022-11-28" };
  if (env?.GITHUB_RELEASES_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_RELEASES_TOKEN}`;
  return headers;
}

// The release file's answer, or null. With the token: the release by its tag,
// its asset by name, then the asset itself. GitHub answers that with a
// redirect to a short-lived download address, which is fetched without the
// token, so the token goes only to GitHub's API.
async function releaseFile(env, method, tag, name) {
  if (!env?.GITHUB_RELEASES_TOKEN) {
    return fetch(PUBLIC_DOWNLOADS + tag + "/" + name, {
      method,
      headers: { "User-Agent": "mcsweenstransport-app", Accept: "application/octet-stream" },
      redirect: "follow",
    }).catch(() => null);
  }
  const release = await fetch(`${API}/releases/tags/${encodeURIComponent(tag)}`, { headers: github(env, "application/vnd.github+json") }).catch(() => null);
  if (!release?.ok) return null;
  const assets = (await release.json().catch(() => null))?.assets;
  const asset = Array.isArray(assets) ? assets.find((a) => a?.name === name && a.state === "uploaded") : null;
  if (typeof asset?.url !== "string" || !asset.url.startsWith(API + "/releases/assets/")) return null;
  const first = await fetch(asset.url, { headers: github(env, "application/octet-stream"), redirect: "manual" }).catch(() => null);
  if (!first) return null;
  if (first.status >= 300 && first.status < 400) {
    const location = first.headers.get("location");
    if (!location || !location.startsWith("https://")) return null;
    return fetch(location, { method, headers: { "User-Agent": "mcsweenstransport-app", Accept: "application/octet-stream" }, redirect: "follow" }).catch(() => null);
  }
  return first;
}

async function passFile(request, env, tag, name, type, saveAs) {
  if (request.method !== "GET" && request.method !== "HEAD") return plain("Method not allowed", 405);
  const upstream = await releaseFile(env, request.method, tag, name);
  if (!upstream?.ok) return plain("Not found", 404);
  const headers = { "Content-Type": type, "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" };
  if (type === "application/octet-stream" || saveAs) headers["Content-Disposition"] = `attachment; filename="${name}"`;
  const length = upstream.headers.get("content-length");
  if (length && /^[0-9]+$/.test(length)) headers["Content-Length"] = length;
  return new Response(request.method === "HEAD" ? null : upstream.body, { status: 200, headers });
}

// Desktop releases only, each with just its installer, in GitHub's own shape
// (so the app's existing checks read it unchanged), linked through here.
export function desktopReleases(raw, origin) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const r of raw) {
    const tag = r?.tag_name;
    const m = typeof tag === "string" ? DESKTOP_TAG.exec(tag) : null;
    if (!m) continue;
    const name = `TransitTrack-Desktop-Setup-${m[1]}.${m[2]}.${m[3]}.exe`;
    const assets = (Array.isArray(r.assets) ? r.assets : [])
      .filter((a) => a?.name === name)
      .map((a) => ({ name, state: a.state, size: a.size, digest: typeof a.digest === "string" ? a.digest : null, browser_download_url: `${origin}/native-releases/${tag}/${name}` }));
    out.push({ tag_name: tag, draft: r.draft === true, prerelease: r.prerelease === true, published_at: typeof r.published_at === "string" ? r.published_at : null, assets });
  }
  return out;
}

async function desktopList(request, env) {
  if (request.method !== "GET" && request.method !== "HEAD") return plain("Method not allowed", 405);
  const origin = new URL(request.url).origin;
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const key = new Request(origin + DESKTOP_LIST);
  let response = cache ? await cache.match(key).catch(() => null) : null;
  if (!response) {
    const upstream = await fetch(`${API}/releases?per_page=30`, { headers: github(env, "application/vnd.github+json") }).catch(() => null);
    if (!upstream?.ok) {
      const busy = upstream && (upstream.status === 403 || upstream.status === 429);
      return new Response(JSON.stringify({ error: busy ? "busy" : "unavailable" }), {
        status: busy ? 503 : 502,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...(busy ? { "Retry-After": "60" } : {}) },
      });
    }
    response = new Response(JSON.stringify(desktopReleases(await upstream.json().catch(() => null), origin)), {
      status: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${LIST_SECONDS}` },
    });
    if (cache) await cache.put(key, response.clone()).catch(() => {});
  }
  return request.method === "HEAD" ? new Response(null, { status: response.status, headers: response.headers }) : response;
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path.startsWith("/assets/")) return plain("Not found", 404);
    if (TV_PATHS.has(path)) {
      const res = await passFile(request, env, TV_RELEASE.tag, TV_RELEASE.name, "application/vnd.android.package-archive", true);
      if (res.status === 404) return plain("The McSween TV app hasn't been built yet. Try again later.", 404);
      res.headers.set("Cache-Control", "public, max-age=300");
      return res;
    }
    if (path.startsWith("/native-releases/")) {
      if (path === DESKTOP_LIST) return desktopList(request, env);
      const tablet = TABLET_FILE.exec(path);
      if (tablet) return passFile(request, env, tablet[1], tablet[1] + ".apk", "application/vnd.android.package-archive");
      const desktop = DESKTOP_FILE.exec(path);
      if (desktop) return passFile(request, env, desktop[1], desktop[5], "application/octet-stream");
      return plain("Not found", 404);
    }
    return env.ASSETS.fetch(request);
  },
};
