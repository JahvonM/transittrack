import { Capacitor, registerPlugin } from "@capacitor/core";

// The McSween TV app (android/app/src/tv): the office screen as an Android TV
// app. The page hands it the screen's credential so it can check, in the
// background, whether the iPad asked for "Show on TV" (officeDisplay
// 'remote'), and asks it about the permission that lets it come to the front.
const TvBridge = registerPlugin("TvBridge");

export const inTvApp = () => {
  try { return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("TvBridge"); }
  catch { return false; }
};

export async function tvSetToken(token) {
  if (!inTvApp()) return;
  try { await TvBridge.setDisplayToken({ token: token || "" }); } catch { /* an older TV app */ }
}

export async function tvStatus() {
  if (!inTvApp()) return null;
  try { return await TvBridge.status(); } catch { return null; }
}

export async function tvOpenFrontSetting() {
  if (!inTvApp()) return false;
  try { return (await TvBridge.openFrontSetting())?.opened === true; } catch { return false; }
}

// The iPad's "TV home": leave the office screen for the TV's home screen.
export async function tvGoHome() {
  if (!inTvApp()) return false;
  try { return (await TvBridge.goHome())?.done === true; } catch { return false; }
}

// Read something aloud on the TV: the TV app's own voice (Android
// text-to-speech; the TV's web view has none), or the browser's.
export async function tvSpeak(text) {
  const t = String(text || "").slice(0, 300);
  if (!t) return false;
  if (inTvApp()) {
    try { return (await TvBridge.speak({ text: t }))?.spoken === true; } catch { return false; }
  }
  try {
    const synth = typeof window !== "undefined" ? window.speechSynthesis : null;
    if (!synth || typeof window.SpeechSynthesisUtterance !== "function") return false;
    const u = new window.SpeechSynthesisUtterance(t);
    u.lang = "en-US";
    synth.speak(u);
    return true;
  } catch { return false; }
}

// The McSween home screen: the TV's apps, opening one, the TV's settings,
// and the Home button (when this app is the TV's home screen).
export async function tvApps({ pictures = true } = {}) {
  if (!inTvApp()) return [];
  try { return (await TvBridge.apps({ pictures }))?.apps || []; } catch { return []; }
}
export async function tvOpenApp(pkg) {
  if (!inTvApp() || !/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/.test(pkg || "")) return false;
  try { return (await TvBridge.openApp({ package: pkg }))?.opened === true; } catch { return false; }
}
// An airport board full screen on the TV (the McSween TV app's own web view:
// those sites don't allow being framed inside the office screen's page).
export async function tvShowBoard(board) {
  if (!inTvApp() || !/^[a-z0-9-]{2,24}$/.test(board || "")) return false;
  try { return (await TvBridge.showBoard({ board }))?.opened === true; } catch { return false; }
}
export async function tvOpenSettings() {
  if (!inTvApp()) return false;
  try { return (await TvBridge.openSettings())?.opened === true; } catch { return false; }
}
export function onTvHome(fn) {
  if (!inTvApp()) return () => {};
  let handle = null, stopped = false;
  Promise.resolve(TvBridge.addListener("home", fn)).then((h) => { if (stopped) h?.remove?.(); else handle = h; }).catch(() => {});
  return () => { stopped = true; handle?.remove?.(); };
}

// A one-off command from the iPad remote that this page should carry out now:
// recent, not already done (the page remembers the last id it ran).
export function commandToRun(command, lastRunId, now = Date.now()) {
  if (!command || typeof command.id !== "string" || command.id === lastRunId) return null;
  const at = Date.parse(command.at);
  if (!(at > now - 2 * 60_000)) return null;
  return ["refresh", "front", "home", "open_app", "web"].includes(command.name) ? command.name : null;
}
