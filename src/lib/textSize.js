// Text size (Account → Appearance, the driver tablet's Settings and the driver
// phone's Me): Normal, Large or Extra large, remembered on this device, so a
// shared bus tablet keeps its own. It sets html[data-text-size]; the root font
// size (everything in rem) and --tt-text (the app screens' pixel sizes, as
// calc(Npx * var(--tt-text))) follow. Kiosk and boarding screens keep their size.

export const TEXT_SIZES = [
  { id: "normal", label: "Normal", scale: 1 },
  { id: "large", label: "Large", scale: 1.15 },
  { id: "xl", label: "Extra large", scale: 1.3 },
];
const KEY = "tt_text_size";

export function readTextSize(storage = typeof localStorage !== "undefined" ? localStorage : null) {
  try { const v = storage?.getItem(KEY); return TEXT_SIZES.some((s) => s.id === v) ? v : "normal"; } catch { return "normal"; }
}

export function applyTextSize(size = readTextSize(), root = typeof document !== "undefined" ? document.documentElement : null) {
  if (!root) return;
  if (size && size !== "normal") root.setAttribute("data-text-size", size);
  else root.removeAttribute("data-text-size");
}

export function saveTextSize(size, storage = typeof localStorage !== "undefined" ? localStorage : null) {
  const value = TEXT_SIZES.some((s) => s.id === size) ? size : "normal";
  try { if (value === "normal") storage?.removeItem(KEY); else storage?.setItem(KEY, value); } catch { /* private mode: this visit only */ }
  applyTextSize(value);
  return value;
}
