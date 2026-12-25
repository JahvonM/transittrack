// Which shelf an app goes on in the McSween TV home screen, by its Android
// package. Anything not listed goes under All apps.
export const SHELVES = [
  { key: "watch", title: "Watch", apps: {
    "com.google.android.youtube.tv": "YouTube", "com.google.android.youtube.tvkids": "YouTube Kids",
    "com.amazon.amazonvideo.livingroom": "Prime Video", "com.netflix.ninja": "Netflix", "com.disney.disneyplus": "Disney+",
    "com.apple.atve.androidtv.appletv": "Apple TV", "com.wbd.stream": "Max", "com.hbo.hbonow": "Max", "com.plexapp.android": "Plex",
    "com.peacocktv.peacockandroid": "Peacock", "com.cbs.ott": "Paramount+", "com.google.android.videos": "Google TV",
  } },
  { key: "music", title: "Music", apps: {
    "com.google.android.youtube.tvmusic": "YouTube Music", "com.google.android.apps.youtube.music": "YouTube Music",
    "com.spotify.tv.android": "Spotify", "com.spotify.music": "Spotify", "com.apple.android.music": "Apple Music",
    "com.amazon.music.tv": "Amazon Music", "com.amazon.mp3": "Amazon Music", "deezer.android.tv": "Deezer", "deezer.android.app": "Deezer",
    "com.pandora.android.atv": "Pandora", "tunein.player": "TuneIn Radio", "com.soundcloud.android": "SoundCloud",
  } },
  { key: "phone", title: "Play from your phone", apps: {
    "io.github.jqssun.airplay": "AirPlay Server", "com.airback": "AirBack", "com.ionitech.airscreen": "AirScreen",
    "com.weenas.castbay": "CastBay", "com.waxrain.airplaydmr": "AirReceiver",
  } },
];
const HIDDEN = new Set(["com.android.tv.settings", "com.android.vending", "com.google.android.tvlauncher", "com.google.android.apps.tv.launcherx"]);
export const PLAY_STORE = "com.android.vending";

// Apps as the TV reported them, sorted onto shelves; the TV's own launcher
// and settings go to the TV row instead.
export function shelve(apps = []) {
  const placed = new Set();
  const shelves = SHELVES.map((s) => {
    const items = apps.filter((a) => s.apps[a.package]).map((a) => ({ ...a, label: a.label || s.apps[a.package] }));
    items.forEach((a) => placed.add(a.package));
    return { ...s, items };
  });
  const rest = apps.filter((a) => !placed.has(a.package) && !HIDDEN.has(a.package)).sort((a, b) => String(a.label).localeCompare(String(b.label)));
  return { shelves, rest, hasStore: apps.some((a) => a.package === PLAY_STORE) };
}

// The apps the iPad shows first: the known ones (watch, music, phone), then the rest.
export function favourites(apps = [], max = 10) {
  const { shelves, rest } = shelve(apps);
  return [...shelves.flatMap((s) => s.items), ...rest].slice(0, max);
}

// "Open YouTube", "play Spotify", "put on Prime": the app whose name was said.
export function appFromSpeech(raw, apps = []) {
  const t = String(raw || "").toLowerCase();
  const m = t.match(/\b(?:open|launch|start|play|put on|go to|switch to)\s+(.+)$/);
  if (!m) return null;
  const said = m[1].replace(/\b(the|app|on the tv|please)\b/g, " ").replace(/\s+/g, " ").trim();
  if (!said) return null;
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9+]/g, "");
  const n = norm(said);
  if (!n) return null;
  return apps.find((a) => norm(a.label) === n) || apps.find((a) => norm(a.label).startsWith(n) || n.startsWith(norm(a.label))) || null;
}
