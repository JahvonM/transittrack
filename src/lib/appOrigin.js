import { APP_ORIGIN } from "@/lib/bookingSite";

// The McSween Transport phone app (passenger-app/) carries its screens inside
// it, so its pages live at capacitor://localhost on the phone, not on the
// website. Anything that leaves the phone (a link in an email, a QR code for
// another device, a link to copy and send, the sign-in page in the phone's
// browser) must still point at the website.
//
// The bus tablets and the McSween Driver app still open the live website, so
// for them, and for every browser, nothing changes.

const BUNDLED_ORIGINS = new Set(["capacitor://localhost", "https://localhost", "ionic://localhost"]);

const here = () => (typeof window !== "undefined" ? window : null);

export function isBundledApp(win = here()) {
  if (!win?.location) return false;
  try {
    return BUNDLED_ORIGINS.has(win.location.origin) && Boolean(win.Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

// The address for links that leave this device: the website inside the
// bundled app, this page's own address everywhere else (so a test copy of the
// site keeps linking to itself).
export function siteOrigin(win = here()) {
  if (isBundledApp(win)) return APP_ORIGIN;
  return win?.location?.origin || APP_ORIGIN;
}
