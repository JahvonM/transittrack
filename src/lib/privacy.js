// Keeping people's details off the screen until they're wanted (Admin →
// Users & roles, company join codes). Tap to show one; showing everyone, or
// exporting them, needs a sign-in in the last 30 minutes ("confirm it's you"
// with a code emailed to you).
//
// This hides details on the screen, for whoever can see it. It doesn't change
// what an administrator's account may read.

export const RECENT_SIGN_IN_MS = 30 * 60_000;

// "aaliyah@gmail.com" -> "a•••@gmail.com". Not an email: its first letter.
export function maskEmail(email) {
  const s = String(email || "").trim();
  if (!s) return "";
  const at = s.lastIndexOf("@");
  return at > 0 ? `${s[0]}•••@${s.slice(at + 1)}` : `${s[0]}•••`;
}

// A join code or other secret: dots, with its last two characters so two
// codes can still be told apart.
export function maskCode(code) {
  const s = String(code || "");
  return s.length <= 4 ? "•".repeat(s.length) : `${"•".repeat(Math.min(8, s.length - 2))}${s.slice(-2)}`;
}

export const looksLikeEmail = (s) => /^[^\s@]+@[^\s@]+$/.test(String(s || "").trim());

// When this person last actually signed in (not a token refresh), from the
// sign-in token's "amr" list; null when it can't be read.
export function signedInAtFromToken(token) {
  const part = String(token || "").split(".")[1];
  if (!part) return null;
  try {
    const json = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=")));
    const times = (Array.isArray(json?.amr) ? json.amr : [])
      .filter((a) => a && a.method !== "token_refresh")
      .map((a) => Number(a.timestamp) * 1000)
      .filter(Number.isFinite);
    return times.length ? Math.max(...times) : null;
  } catch {
    return null;
  }
}

export const signedInRecently = (at, now = Date.now()) => Number.isFinite(at) && now - at < RECENT_SIGN_IN_MS && at <= now + 60_000;
