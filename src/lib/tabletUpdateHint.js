// What an admin should do next after a tablet app update didn't go through,
// in plain words. Added to the stored result so results already on record get
// it too (the stored message was written when the tablet answered).

// The first tablet app that can check an update file on Android 9–12 (#143).
export const SIGNATURE_FIX_BUILD = 17;

export function updateHint(status, health = {}) {
  if (status?.action !== "app_update") return "";
  const code = Number(health?.native_app_code);
  if (status.result_code === "UPDATE_INVALID" && Number.isFinite(code) && code < SIGNATURE_FIX_BUILD)
    return `This tablet's app (build ${code}) can't check update files on its Android version, so it refuses every remote update. Install build ${SIGNATURE_FIX_BUILD} on it once by USB cable (Admin → Kiosk tablets → Set up a device). Pairing and saved data are kept. After that, remote updates work.`;
  if (status.result_code === "TABLET_BUSY")
    return "Older tablet apps install only after nobody has touched the screen for 3 minutes. Leave the tablet untouched with the app open, then send the update again.";
  if (status.result_code === "APP_NOT_VISIBLE")
    return "Open the app on the tablet, keep it on screen, then send the update again.";
  return "";
}
