import { useEffect } from "react";

// Three small phone habits, mounted once for the whole app:
// 1. Tap an empty part of the top bar to scroll back to the start of the page.
// 2. Scroll the page while the keyboard is open and the keyboard goes away, so
//    there is no Done button to hunt for. (Scrolling inside the field itself
//    does not count. Add data-keep-keyboard to a field to opt out.)
// 3. Swipe right from anywhere to go back, on passenger, company and admin
//    screens only. Never on the driver tablet, kiosk, maps, dialogs, or when
//    the swipe starts inside something that scrolls sideways.
const INTERACTIVE = "a,button,input,select,textarea,label,summary,[role=button],[role=tab],[role=menuitem],[role=slider],[contenteditable=true]";
const NO_SWIPE = "canvas,.mapboxgl-map,.leaflet-container,[data-no-swipe-back],[role=dialog],[role=slider],input,textarea,select";
const SWIPE_BACK_ROUTES = ["/staff", "/rides", "/my-card", "/more", "/account", "/help", "/notifications", "/safety-standards", "/book-taxi", "/company", "/admin", "/workspace", "/workshop", "/parts", "/mechanic", "/manager", "/site"];

const isTextField = (el) => {
  if (!el || el.hasAttribute?.("data-keep-keyboard")) return false;
  if (el.tagName === "TEXTAREA" || el.isContentEditable) return true;
  if (el.tagName !== "INPUT") return false;
  return !["checkbox", "radio", "button", "submit", "range", "file", "color"].includes(el.type);
};
const scrollsSideways = (el) => {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 4 && /(auto|scroll)/.test(getComputedStyle(n).overflowX)) return true;
  }
  return false;
};
const swipeBackAllowed = () => {
  const path = window.location.pathname;
  return SWIPE_BACK_ROUTES.some((p) => path === p || path.startsWith(p + "/")) && (window.history.state?.idx ?? 0) > 0;
};

export default function TouchHelpers() {
  useEffect(() => {
    const onClick = (event) => {
      const bar = event.target?.closest?.("header");
      if (!bar || event.target.closest(INTERACTIVE)) return;
      const position = getComputedStyle(bar).position;
      if (position !== "sticky" && position !== "fixed") return;
      const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
    };

    let start = null;
    const onTouchStart = (event) => {
      const t = event.touches?.[0];
      start = t && event.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: Date.now(), target: event.target, swipe: true } : null;
    };
    const onTouchMove = (event) => {
      const t = event.touches?.[0];
      if (!start || !t) return;
      const field = document.activeElement;
      if (isTextField(field) && !field.contains(event.target) && Math.abs(t.clientY - start.y) > 24) {
        field.blur(); start.swipe = false;
      }
    };
    const onTouchEnd = (event) => {
      const s = start; start = null;
      const t = event.changedTouches?.[0];
      if (!s || !t || !s.swipe) return;
      const dx = t.clientX - s.x, dy = Math.abs(t.clientY - s.y);
      if (dx < 90 || dy > 45 || dx < dy * 2.5 || Date.now() - s.at > 700) return;
      if (s.target?.closest?.(NO_SWIPE) || scrollsSideways(s.target) || isTextField(document.activeElement)) return;
      if (!swipeBackAllowed()) return;
      window.history.back();
    };

    document.addEventListener("click", onClick);
    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchmove", onTouchMove, { passive: true });
    document.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchmove", onTouchMove);
      document.removeEventListener("touchend", onTouchEnd);
    };
  }, []);
  return null;
}
