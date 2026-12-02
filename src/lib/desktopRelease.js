// The newest McSween Transport Desktop installer for Windows, from the public
// GitHub releases (the same feed the desktop app's own update check reads).
// Only stable desktop-vX.Y.Z releases count, with an uploaded
// TransitTrack-Desktop-Setup-X.Y.Z.exe at the expected GitHub address; kiosk
// builds and anything else are ignored.

export const RELEASES_API = "https://api.github.com/repos/JahvonM/transittrack/releases?per_page=30";
export const RELEASES_PAGE = "https://github.com/JahvonM/transittrack/releases";
const DOWNLOAD_ROOT = "https://github.com/JahvonM/transittrack/releases/download/";

const parse = (v) => {
  const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(v || "");
  return m ? m.slice(1).map(Number) : null;
};
export function newerVersion(a, b) {
  const x = parse(a), y = parse(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

export function newestDesktopRelease(releases) {
  if (!Array.isArray(releases)) return null;
  let best = null;
  for (const r of releases) {
    if (!r || r.draft || r.prerelease || typeof r.tag_name !== "string") continue;
    const version = r.tag_name.replace(/^desktop-v/, "");
    if (r.tag_name !== `desktop-v${version}` || !parse(version)) continue;
    const name = `TransitTrack-Desktop-Setup-${version}.exe`;
    const url = `${DOWNLOAD_ROOT}${encodeURIComponent(r.tag_name)}/${name}`;
    const asset = Array.isArray(r.assets) && r.assets.find((a) => a?.name === name && a.state === "uploaded" && a.size > 0 && a.browser_download_url === url);
    if (!asset) continue;
    if (best && !newerVersion(version, best.version)) continue;
    best = {
      version, url, name, size: asset.size,
      sha256: /^sha256:([0-9a-f]{64})$/.exec(asset.digest || "")?.[1] || null,
      publishedAt: r.published_at || null,
    };
  }
  return best;
}

export async function fetchDesktopRelease(fetchImpl = fetch) {
  const response = await fetchImpl(RELEASES_API, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" });
  if (!response.ok) throw new Error(response.status === 403 ? "GitHub is busy right now." : "GitHub didn't answer.");
  return newestDesktopRelease(await response.json());
}
