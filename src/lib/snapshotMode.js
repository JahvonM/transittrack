// Snapshot monitoring: a still picture per bus, refreshed on a timer, instead of continuous video.
// A snapshot is never presented as live: it always says it is a snapshot and how old it is.
export const SNAPSHOT_OPTIONS = [
  { value: 0, label: "Live video" },
  { value: 15, label: "Snapshot every 15 s" },
  { value: 30, label: "Snapshot every 30 s" },
  { value: 60, label: "Snapshot every minute" },
  { value: 300, label: "Snapshot every 5 minutes" },
];
export const snapshotSeconds = (v) => (SNAPSHOT_OPTIONS.some((o) => o.value === v) ? v : 0);
export function ageText(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 5) return "just now";
  if (s < 90) return `${s} s ago`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min ago`;
  return `${Math.round(m / 60)} h ago`;
}
/** A snapshot is out of date when it has missed more than two refreshes (plus time to connect). */
export const isStale = (ageMs, everySec) => ageMs > (everySec * 2 + 30) * 1000;
