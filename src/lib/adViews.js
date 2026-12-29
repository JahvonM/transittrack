// How many times this screen showed each ad since it last told the server
// (docs/ads.md). Bus tablets send it with their check-in, office TVs with
// their update; if that fails, the counts go back and are sent next time.
const shown = new Map();

export function noteAdShown(id) {
  if (typeof id === "string" && id) shown.set(id, Math.min(100_000, (shown.get(id) || 0) + 1));
}

export function takeAdViews() {
  const out = Object.fromEntries(shown);
  shown.clear();
  return out;
}

export function returnAdViews(views) {
  for (const [id, n] of Object.entries(views || {})) {
    const add = Math.floor(Number(n));
    if (typeof id === "string" && id && add > 0) shown.set(id, Math.min(100_000, (shown.get(id) || 0) + add));
  }
}
