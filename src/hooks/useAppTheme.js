import { useEffect, useState } from "react";
import { APP_THEME_EVENT, activeAppTheme } from "@/lib/appThemes";

// The transport operator's whole-app theme on the page now ('' when none),
// kept up to date as it is put on or taken off (src/lib/appThemes.js).
export default function useAppTheme() {
  const [theme, setTheme] = useState(activeAppTheme);
  useEffect(() => {
    const sync = () => setTheme(activeAppTheme());
    sync();
    window.addEventListener(APP_THEME_EVENT, sync);
    return () => window.removeEventListener(APP_THEME_EVENT, sync);
  }, []);
  return theme;
}
