import { ACCENT_KEY, ACCENTS } from "@/lib/accents";
import { activeAppTheme } from "@/lib/appThemes";

// The transport operator's own look (Admin → Overview → Customise): its colour
// becomes the accent for its people in the admin, staff and driver apps, unless
// someone picked their own colour in Account → Appearance. Like the built-in
// themes, dark mode gets a bright shade with near-black text on it and light
// mode a deep shade with white text, whatever colour the operator chose.

const STYLE_ID = "tt-operator-accent";

export function hexToHsl(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// { dark, light }: "H S% L%" strings for --primary in each mode.
export function accentShades(hex) {
  const c = hexToHsl(hex);
  if (!c) return null;
  const s = c.s < 12 ? c.s : clamp(c.s, 45, 95);
  return { dark: `${c.h} ${s}% ${clamp(c.l, 58, 72)}%`, light: `${c.h} ${s}% ${clamp(c.l, 24, 34)}%` };
}

export function accentCss(hex) {
  const shade = accentShades(hex);
  if (!shade) return "";
  const dark = `--primary:${shade.dark};--ring:${shade.dark};--chart-1:${shade.dark};--sidebar-primary:${shade.dark};--sidebar-ring:${shade.dark};--primary-foreground:205 55% 5%`;
  const light = `--primary:${shade.light};--ring:${shade.light};--chart-1:${shade.light};--sidebar-primary:${shade.light};--sidebar-ring:${shade.light};--primary-foreground:0 0% 100%`;
  return [
    `html[data-accent="operator"]{${dark}}`,
    `html.light[data-accent="operator"]{${light}}`,
    `html:is(.tt-passenger-app,.tt-admin-app)[data-accent="operator"]{${dark};--px-tint-bright:hsl(${shade.dark})}`,
    `html:is(.tt-passenger-app.light,.tt-admin-app.light.tt-theme-chosen)[data-accent="operator"]{${light}}`,
  ].join("\n");
}

export const ownAccentChosen = () => {
  try { return !!localStorage.getItem(ACCENT_KEY); } catch { return false; }
};

const ownAccent = () => {
  try { const a = localStorage.getItem(ACCENT_KEY); return ACCENTS.some((x) => x.id === a) ? a : ""; } catch { return ""; }
};

// Apply (or take back) the operator's colour on the page. While the operator
// has a whole-app theme (lib/appThemes.js) its colour always wins, and with
// no colour the theme's own highlight shows; the person's own colour is kept
// for when the theme is taken off.
export function applyOperatorAccent(hex) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const themed = !!activeAppTheme();
  let style = document.getElementById(STYLE_ID);
  const css = accentCss(hex);
  if (!css) {
    style?.remove();
    const own = themed ? "" : ownAccent();
    if (own) root.setAttribute("data-accent", own);
    else if (themed || root.getAttribute("data-accent") === "operator") root.removeAttribute("data-accent");
    return;
  }
  if (!style) { style = document.createElement("style"); style.id = STYLE_ID; document.head.appendChild(style); }
  if (style.textContent !== css) style.textContent = css;
  root.setAttribute("data-accent", themed || !ownAccentChosen() ? "operator" : ownAccent() || "operator");
}

// "Use my company's colour" in Account → Appearance.
export function backToOperatorAccent(hex) {
  try { localStorage.removeItem(ACCENT_KEY); } catch { /* storage blocked */ }
  applyOperatorAccent(hex);
  try { window.dispatchEvent(new Event("tt-accent-change")); } catch { /* non-browser */ }
}
