// Whole-app themes (docs/operators.md): a transport operator picks one for all
// its people (Admin → Overview → Customise, or Transport operators for a main
// admin), with its own colour on top. While it is set, everyone in that
// operator sees it: the admin console, the company portal, the staff and
// passenger apps, the driver phone and the Workshop. Account → Appearance stops
// offering a mode and a colour. Unset, each person picks their own as before.
// Sign-in, the website and the bus tablets stay McSween Transport's.
//
// The colours live in src/appThemes.css (html[data-app-theme="…"]). Each theme
// is light or dark, which decides the html.light / html.dark class the rest of
// the app already follows.

export const APP_THEMES = [
  { id: "sea", label: "Sea", mode: "dark", description: "Deep sea-blue, the website's look.", swatches: ["#0b1f2e", "#10283a", "#f2f6f8"] },
  { id: "midnight", label: "Midnight", mode: "dark", description: "Near black, easy on the eyes at night.", swatches: ["#090a0c", "#131417", "#f2f3f5"] },
  { id: "daylight", label: "Daylight", mode: "light", description: "White pages, crisp in the sun.", swatches: ["#eef3f6", "#ffffff", "#0b1f2e"] },
  { id: "sand", label: "Sand", mode: "light", description: "Warm cream and sand.", swatches: ["#f4ede1", "#fefdfb", "#251c13"] },
];

const BY_ID = Object.fromEntries(APP_THEMES.map((t) => [t.id, t]));
export const themeById = (id) => BY_ID[id] || null;

// The last operator theme on this device, so a reload starts in it (index.html).
export const APP_THEME_KEY = "tt-app-theme";
export const APP_THEME_EVENT = "tt-app-theme-change";

// The theme on the page now ('' when none), and its mode.
export function activeAppTheme() {
  if (typeof document === "undefined") return "";
  const id = document.documentElement.getAttribute("data-app-theme") || "";
  return BY_ID[id] ? id : "";
}
export const appThemeMode = () => themeById(activeAppTheme())?.mode || "";

// Put the theme on the page (or take it off with ''). Its mode replaces the
// person's own Light/Dark until it is taken off; their own choice is kept for
// then (lib/useTheme.js re-applies it).
export function applyAppTheme(id, { remember = true } = {}) {
  if (typeof document === "undefined") return "";
  const root = document.documentElement;
  const theme = themeById(id);
  const before = root.getAttribute("data-app-theme") || "";
  if (theme) {
    root.setAttribute("data-app-theme", theme.id);
    root.classList.remove("dark", "light");
    root.classList.add(theme.mode, "tt-theme-chosen");
    root.style.colorScheme = theme.mode;
  } else {
    root.removeAttribute("data-app-theme");
  }
  if (remember) {
    try { theme ? localStorage.setItem(APP_THEME_KEY, theme.id) : localStorage.removeItem(APP_THEME_KEY); } catch { /* storage blocked */ }
  }
  if (before !== (theme?.id || "")) {
    try { window.dispatchEvent(new Event(APP_THEME_EVENT)); } catch { /* non-browser */ }
  }
  return theme?.id || "";
}
