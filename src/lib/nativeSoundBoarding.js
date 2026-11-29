// Sound boarding (trial) on a boarding device: the native microphone listener
// (android/.../SoundBoardingPlugin.java). Heard codes go to the same handler as
// Bluetooth codes, so the boarding screen checks them with the server and asks
// Boarding or Exiting. Off until switched on in the boarding settings.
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
  }).catch(() => {});
  return () => {
    stopped = true;
    void SoundBoarding.setReady({ ready: false }).catch(() => {});
    void handle?.remove();
    seen.clear();
  };
}
