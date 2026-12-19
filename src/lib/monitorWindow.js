// Office monitoring: a camera wall in its own window, for a screen of its own.
export const MONITOR_PARAM = "monitor";
export const CYCLE_OPTIONS = [
  { value: 0, label: "Off" },
  { value: 15, label: "Every 15 s" },
  { value: 30, label: "Every 30 s" },
  { value: 60, label: "Every minute" },
];
export const isMonitorWindow = (search = "") => new URLSearchParams(search).get(MONITOR_PARAM) === "1";
export const monitorPath = () => `/admin/fleet-workspace?${MONITOR_PARAM}=1`;
/** Window features that put a new window on the first screen that is not the primary one. */
export function secondScreenFeatures(screens = []) {
  const other = screens.find((s) => s && !s.isPrimary);
  if (!other) return "popup=yes,width=1280,height=800";
  const n = (v) => Math.round(Number(v) || 0);
  return `popup=yes,left=${n(other.availLeft ?? other.left)},top=${n(other.availTop ?? other.top)},width=${n(other.availWidth ?? other.width) || 1280},height=${n(other.availHeight ?? other.height) || 800}`;
}
/** The page to show after `current`, wrapping round. Never moves when there is one page. */
export const nextPage = (current, pages) => (pages <= 1 ? 0 : (current + 1) % pages);
export const cycleSeconds = (v) => (CYCLE_OPTIONS.some((o) => o.value === v) ? v : 0);
