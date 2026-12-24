// The wall iPad remote's own credential (/tv-remote), kept on that iPad only.
export const WALL_TOKEN_KEY = "tt-wall-remote-v1";

export function readWallToken(storage) {
  try {
    const raw = storage?.getItem(WALL_TOKEN_KEY);
    const token = raw ? JSON.parse(raw)?.token : null;
    return typeof token === "string" && /^[a-f0-9]{64}$/.test(token) ? token : null;
  } catch { return null; }
}
export function storeWallToken(storage, token) {
  try { storage?.setItem(WALL_TOKEN_KEY, JSON.stringify({ token, at: Date.now() })); } catch { /* storage unavailable */ }
}
export function forgetWallToken(storage) {
  try { storage?.removeItem(WALL_TOKEN_KEY); } catch { /* storage unavailable */ }
}
