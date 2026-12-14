// Turns what the Android app measured into the small report the server accepts.
const MAX = 1e12;
const num = v => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= MAX ? Math.round(v) : null;
export function cleanDataUsage(raw) {
 if (!raw || typeof raw !== "object" || !/^\d{4}-\d{2}-\d{2}$/.test(raw.day || "")) return null;
 const out = { day: raw.day };
 let any = false;
 for (const k of ["camera_bytes", "audio_bytes", "app_bytes"]) { const v = num(raw[k]); if (v !== null) { out[k] = v; any = true; } }
 return any ? out : null;
}
