// Sound boarding on a boarding device: the native microphone listener
// (android/.../SoundBoardingPlugin.java). Heard codes go to the same handler as
// Bluetooth codes, so the boarding screen checks them with the server and asks
// Boarding or Exiting; they're recorded as "sound". The boarding screen switches
// it on by itself once per device (Android asks for the microphone then); after
// that the switch in the boarding settings decides, so "off" stays off.
import { Capacitor, registerPlugin } from "@capacitor/core";

const SoundBoarding = registerPlugin("SoundBoarding");

export const nativeSoundBoardingAvailable = () => Capacitor.isNativePlatform()
  && Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("SoundBoarding");

export async function soundBoardingState() {
  if (!nativeSoundBoardingAvailable()) return { available: false, enabled: false };
  try { return await SoundBoarding.getState(); } catch { return { available: false, enabled: false }; }
}
export const enableSoundBoarding = enabled => SoundBoarding.setEnabled({ enabled: !!enabled });
export const retrySoundBoarding = () => SoundBoarding.retry();
// Which microphone to listen with (troubleshooting): see MICROPHONES.
export const setSoundBoardingSource = source => SoundBoarding.setSource({ source });

// The microphone choices, as SoundBoardingListener.java names them.
export const MICROPHONES = [
  { id: "auto", label: "Automatic" },
  { id: "unprocessed", label: "Unfiltered", needsSupport: true },
  { id: "camcorder", label: "Video" },
  { id: "voice_recognition", label: "Speech" },
  { id: "mic", label: "Standard" },
];

// How loud the microphone hears everything and the high-pitched chirp's band,
// in dB (0 loudest, -100 silence), about five times a second while listening.
export function onSoundBoardingLevel(callback) {
  let stopped = false, handle;
  if (nativeSoundBoardingAvailable()) void SoundBoarding.addListener("receiverLevel", value => {
    if (!stopped && Number.isFinite(value?.all) && Number.isFinite(value?.high)) callback({ all: value.all, high: value.high });
  }).then(h => { if (stopped) void h.remove(); else handle = h; }).catch(() => {});
  return () => { stopped = true; void handle?.remove(); };
}

// A level in dB as a 0-100 bar width: -80 dB and quieter is empty, -10 dB full.
export const levelPercent = db => Math.round(Math.max(0, Math.min(100, ((Number(db) + 80) / 70) * 100))) || 0;

export function onSoundBoardingState(callback) {
  let stopped = false, handle;
  if (nativeSoundBoardingAvailable()) void SoundBoarding.addListener("receiverState", value => {
    if (!stopped) callback(value);
  }).then(h => { if (stopped) void h.remove(); else handle = h; }).catch(() => {});
  return () => { stopped = true; void handle?.remove(); };
}

// Only a permanent boarding QR code, freshly heard.
export function validNativeSoundCode(value, now = Date.now()) {
  return typeof value?.id === "string" && /^snd-native-[0-9a-f-]{36}$/i.test(value.id)
    && typeof value.code === "string" && /^tt-code:[0-9a-f]{64}$/.test(value.code)
    && Number.isFinite(value.at) && now - value.at < 30000 && value.at <= now + 2000;
}

const AUTO_KEY = "tt.soundBoardingSwitchedOn";

// The first time a boarding screen opens on a device, switch sound boarding on.
// Only once: if the microphone is refused or someone turns it off, it stays off
// until switched on again in the boarding settings.
export async function switchOnOnce(plugin = SoundBoarding, storage = safeStorage()) {
  try {
    if (!storage || storage.getItem(AUTO_KEY) === "1") return false;
    storage.setItem(AUTO_KEY, "1");
    const state = await plugin.getState();
    if (!state?.available || state.enabled) return false;
    await plugin.setEnabled({ enabled: true });
    return true;
  } catch {
    return false;
  }
}

function safeStorage() {
  try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; }
}

// Listens while the boarding screen is mounted; returns the stop function.
export function startSoundBoarding(onCode) {
  if (!nativeSoundBoardingAvailable()) return () => {};
  let stopped = false, handle;
  const seen = new Set();
  void SoundBoarding.addListener("boardingCode", value => {
    if (stopped || !validNativeSoundCode(value) || seen.has(value.id)) return;
    seen.add(value.id);
    if (seen.size > 64) seen.delete(seen.values().next().value);
    onCode(value.code);
  }).then(async h => {
    if (stopped) { await h.remove(); return; }
    handle = h;
    await SoundBoarding.setReady({ ready: true });
    await switchOnOnce();
  }).catch(() => {});
  return () => {
    stopped = true;
    void SoundBoarding.setReady({ ready: false }).catch(() => {});
    void handle?.remove();
    seen.clear();
  };
}
