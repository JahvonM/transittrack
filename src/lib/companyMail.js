import { Capacitor } from "@capacitor/core";

// Company email (OpenInbox, on the company's Cloudflare account). Office staff
// open it from the admin menu; each person signs in with their own
// @mcsweenstransport.com address. OpenInbox won't load inside another page,
// so it opens on top of the app (phone) or in a new tab (computer).
// Its own address on the company domain (the workers.dev one still works).
export const COMPANY_MAIL_URL = "https://mail.mcsweenstransport.com/";

function nativeApp() {
  try { return Capacitor.isNativePlatform(); } catch { return false; }
}

export async function openCompanyMail({
  url = COMPANY_MAIL_URL,
  native = nativeApp(),
  openInApp = async (u) => (await import("@capacitor/browser")).Browser.open({ url: u }),
  openTab = (u) => window.open(u, "_blank", "noopener"),
} = {}) {
  if (native) return openInApp(url);
  return openTab(url);
}
