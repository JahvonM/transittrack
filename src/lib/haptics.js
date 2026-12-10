// One place for taps, ticks and buzzes. In the installed app (Capacitor) it
// uses the phone's real haptic engine, which also works on iPhone. On the web it
// falls back to navigator.vibrate (Android browsers); where neither exists it
// does nothing. It never throws and never waits: call it and move on.
// A person can switch it off with localStorage "tt-haptics" = "off".
import { Capacitor } from "@capacitor/core";

const WEB_PATTERNS = {
  tap: 8,
  selection: 5,
  success: [10, 40, 14],
  warning: [20, 50, 20],
  error: [40, 60, 40, 60, 40],
};

let pluginPromise = null;
const nativeHaptics = () => {
  try {
    if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable("Haptics")) return null;
    pluginPromise ||= import("@capacitor/haptics");
    return pluginPromise;
  } catch { return null; }
};

export const hapticsEnabled = () => {
  try { return globalThis.localStorage?.getItem("tt-haptics") !== "off"; } catch { return true; }
};

function fire(kind) {
  if (!hapticsEnabled()) return;
  const native = nativeHaptics();
  if (native) {
    native.then(({ Haptics, ImpactStyle, NotificationType }) => {
      if (kind === "tap") return Haptics.impact({ style: ImpactStyle.Light });
      if (kind === "selection") return Haptics.selectionChanged();
      const type = { success: NotificationType.Success, warning: NotificationType.Warning, error: NotificationType.Error }[kind];
      return Haptics.notification({ type });
    }).catch(() => { /* no haptic engine: fine */ });
    return;
  }
  try { globalThis.navigator?.vibrate?.(WEB_PATTERNS[kind]); } catch { /* no vibration on this device */ }
}

export const haptics = {
  tap: () => fire("tap"),
  selection: () => fire("selection"),
  success: () => fire("success"),
  warning: () => fire("warning"),
  error: () => fire("error"),
};
