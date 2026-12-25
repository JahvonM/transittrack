// Sign-up day iPads (pages/SignupKiosk.jsx, functions signupKiosk).

export const KIOSK_KEY = "tt_signup_kiosk";
// How often the iPad asks what the admin has put on screen.
export const POLL_MS = 2000;
// Walked away half-way: keep their details for five minutes without activity.
export const IDLE_MS = 5 * 60_000;

// This iPad's saved connection, or null.
export function readKiosk(storage = typeof localStorage !== "undefined" ? localStorage : null) {
  try {
    const k = JSON.parse(storage?.getItem(KIOSK_KEY) || "null");
    return k && typeof k.device_id === "string" && /^[a-f0-9]{64}$/.test(k.device_token || "") ? { device_id: k.device_id, device_token: k.device_token } : null;
  } catch { return null; }
}

// What the admin's live view gets: the step, and what has been typed so far.
export function liveDraft(step, form = {}, pickup = {}, help = false) {
  return { step, help: !!help, draft: { name: form.name || "", email: form.email || "", phone: form.phone || "", employee_id: form.employee_id || "", pickup_name: pickup.name || "" } };
}

// A new "Back to start" from the admin (not the same one seen again).
export const screenChanged = (seenAt, screen) => !!screen?.at && screen.at !== seenAt;

// The QR link an iPad opens to connect (Admin → Sign-up iPads → Add an iPad).
export const pairLink = (origin, code) => `${origin}/kiosk/signup#pair=${encodeURIComponent(code)}`;

// On the welcome screen, untouched this long: the videos start.
export const VIDEO_AFTER_MS = 20_000;
// Video links last 6 hours; fetch fresh ones well before.
export const VIDEO_LINKS_MS = 4 * 3600_000;
// The largest video the app uploads (supabase/functions/integrations MAX_UPLOAD).
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024;

// The link in the "scan to sign in" QR on the codes screen: the phone opens
// the sign-in page with the code filled in. In the #fragment, so it never
// reaches a server log.
export const signInLink = (origin, code) => `${origin}/login#kiosk_code=${encodeURIComponent(code)}`;
export function codeFromHash(hash = "") {
  const m = String(hash).match(/kiosk_code=([A-Za-z0-9]{4}-?[A-Za-z0-9]{4})(?:&|$)/);
  return m ? decodeURIComponent(m[1]).toUpperCase() : "";
}

// Typing an email on an iPad is slow: finish the ending with a tap, and catch
// the usual slips (gmial.com).
export const EMAIL_DOMAINS = ["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "icloud.com"];
const SLIPS = { "gmial.com": "gmail.com", "gamil.com": "gmail.com", "gmai.com": "gmail.com", "gmail.co": "gmail.com", "gmail.con": "gmail.com", "gnail.com": "gmail.com",
  "yaho.com": "yahoo.com", "yahoo.co": "yahoo.com", "yahoo.con": "yahoo.com", "hotmial.com": "hotmail.com", "hotmail.co": "hotmail.com", "hotmail.con": "hotmail.com",
  "outlok.com": "outlook.com", "outlook.co": "outlook.com", "icloud.co": "icloud.com", "iclod.com": "icloud.com" };
export function emailHelp(email = "") {
  const v = String(email).trim().toLowerCase();
  const at = v.indexOf("@");
  if (at < 1 || v.indexOf("@", at + 1) !== -1) return { endings: [], fix: "" };
  const local = v.slice(0, at), domain = v.slice(at + 1);
  if (SLIPS[domain]) return { endings: [], fix: `${local}@${SLIPS[domain]}` };
  if (domain.includes(".")) return { endings: [], fix: "" };
  return { endings: EMAIL_DOMAINS.filter((d) => d.startsWith(domain)).map((d) => `${local}@${d}`), fix: "" };
}
export const looksLikeEmail = (v = "") => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v).trim());

// Starters for naming a pickup spot.
export const PICKUP_STARTERS = ["Bus stop", "Shop", "Church", "Junction", "Gas station", "School"];
export const DONE_MS = 5 * 60_000;

// For the admin's Sign-up day list: who is signing up on an iPad right now,
// and who has just finished (their codes came up).
const TYPING = ["details", "codes", "pickup"];
export function typingNow(kiosks = []) {
  return kiosks.filter((k) => k?.paired && k.online && TYPING.includes(k.live?.step) && String(k.live?.draft?.name || "").trim())
    .map((k) => ({ id: k.id, label: k.label || "Sign-up iPad", step: k.live.step, name: String(k.live.draft.name).trim(), email: String(k.live.draft.email || "").trim().toLowerCase() }));
}
export function justSignedUp(before = [], after = []) {
  const was = new Map(before.map((k) => [k.id, k.live?.step]));
  return typingNow(after).filter((k) => k.step !== "details" && was.get(k.id) === "details");
}

// Waiting for the desk to approve a sign-up: how often the iPad asks.
export const CHECK_MS = 2500;

// A photo from the iPad camera, made small (at most 640 px, JPEG) before it
// is sent: a data URL.
export async function smallPhoto(file, max = 640) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error("That photo couldn't be read. Take it again.")); i.src = url; });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally { URL.revokeObjectURL(url); }
}
