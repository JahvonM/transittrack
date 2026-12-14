// Camera wall display preferences. These decide how many tiles fit on screen at once; they are not
// limits on fleet size: larger fleets page through the wall.
export const WALL_LAYOUTS = [
  { value: "auto", label: "Auto", cols: 0 },
  { value: "2x2", label: "2 × 2", cols: 2 },
  { value: "3x3", label: "3 × 3", cols: 3 },
  { value: "4x4", label: "4 × 4", cols: 4 },
  { value: "5x5", label: "5 × 5", cols: 5 },
  { value: "single", label: "Single camera", cols: 1 },
];
export const AUTO_PAGE = 9;
export const WALL_STORAGE_KEY = "tt-camera-wall-v1";

export function layoutById(value) {
  return WALL_LAYOUTS.find((l) => l.value === value) || WALL_LAYOUTS[0];
}
/** Tiles per page; live views are limited to what is on screen (and ended when a tile leaves it). */
export function pageSizeFor(layoutValue) {
  const l = layoutById(layoutValue);
  if (l.value === "auto") return AUTO_PAGE;
  if (l.value === "single") return 1;
  return l.cols * l.cols;
}
/** Tailwind grid classes for a layout (written out in full so the build keeps them). */
export function gridClassFor(layoutValue) {
  switch (layoutValue) {
    case "2x2": return "grid-cols-2";
    case "3x3": return "grid-cols-3";
    case "4x4": return "grid-cols-4";
    case "5x5": return "grid-cols-5";
    case "single": return "grid-cols-1";
    default: return "sm:grid-cols-2 xl:grid-cols-3";
  }
}
export const toggleFavourite = (favourites, id) => (favourites.includes(id) ? favourites.filter((x) => x !== id) : [...favourites, id]);

/** Read saved wall preferences defensively: anything unexpected falls back to defaults. */
export function readWallPrefs(raw) {
  let p = {};
  try { p = JSON.parse(raw || "{}") || {}; } catch { p = {}; }
  const layout = WALL_LAYOUTS.some((l) => l.value === p.layout) ? p.layout : "auto";
  const favourites = Array.isArray(p.favourites) ? [...new Set(p.favourites.filter((x) => typeof x === "string" && x.length < 100))].slice(0, 5000) : [];
  const filter = typeof p.filter === "string" && p.filter.length < 40 ? p.filter : "all";
  const cycle = [0, 15, 30, 60].includes(p.cycle) ? p.cycle : 0;
  const snapshot = [0, 15, 30, 60, 300].includes(p.snapshot) ? p.snapshot : 0;
  return { layout, favourites, filter, cycle, autoStart: p.autoStart === true, snapshot };
}
export const writeWallPrefs = ({ layout, favourites, filter, cycle = 0, autoStart = false, snapshot = 0 }) => JSON.stringify({ layout, favourites, filter, cycle, autoStart, snapshot });
