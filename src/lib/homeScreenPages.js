// Tablet pages that are added to a Home Screen as apps of their own. Each
// opens straight to its page, full screen, from its own manifest.
//
// iPad Safari reads the manifest the page arrived with, so changing it from
// the page's own script (useHomeScreenApp) is too late on its own. The build
// writes a copy of the page for each path that names its manifest from the
// start (vite.config.js), and the offline copy does the same when it answers
// for one of these paths (public/sw.js keeps the same list).
export const HOME_SCREEN_PAGES = [
  { path: "/kiosk/signup", manifest: "/signup.webmanifest?v=signup1", title: "Sign-up" },
  { path: "/parts", manifest: "/parts.webmanifest?v=parts1", title: "Parts" },
  { path: "/workshop", manifest: "/workshop.webmanifest?v=workshop1", title: "Workshop" },
  { path: "/tv-remote", manifest: "/tv-remote.webmanifest?v=tvremote1", title: "TV Remote" },
];

export const homeScreenPage = (path) => HOME_SCREEN_PAGES.find((p) => p.path === String(path || "").replace(/\/+$/, "")) || null;

// The app's page, naming this app's manifest and Home Screen name.
export function withHomeScreenApp(html, { manifest, title }) {
  return String(html)
    .replace(/(<link rel="manifest" href=")[^"]*(")/, `$1${manifest}$2`)
    .replace(/(<meta name="apple-mobile-web-app-title" content=")[^"]*(")/, `$1${title}$2`);
}
