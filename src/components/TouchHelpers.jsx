import { useEffect } from "react";

// Two small phone habits, mounted once for the whole app:
// 1. Tap an empty part of the top bar to scroll back to the start of the page.
// 2. Scroll the page while a number pad is open and the pad goes away, so there
//    is no Done button to hunt for. Only number-style fields do this; a chat or
//    notes box keeps its keyboard.
const INTERACTIVE = "a,button,input,select,textarea,label,summary,[role=button],[role=tab],[role=menuitem],[contenteditable=true]";
const NUMBER_PAD = new Set(["numeric", "decimal", "tel"]);

export default function TouchHelpers() {
  useEffect(() => {
    const onClick = (event) => {
      const bar = event.target?.closest?.("header");
      if (!bar || event.target.closest(INTERACTIVE)) return;
      if (getComputedStyle(bar).position !== "sticky" && getComputedStyle(bar).position !== "fixed") return;
      const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
    };

    let startY = null;
    const onTouchStart = (event) => { startY = event.touches?.[0]?.clientY ?? null; };
    const onTouchMove = (event) => {
      const field = document.activeElement;
      if (startY === null || !field || !NUMBER_PAD.has(field.getAttribute?.("inputmode"))) return;
      if (field.contains(event.target)) return;
      const y = event.touches?.[0]?.clientY;
      if (typeof y === "number" && Math.abs(y - startY) > 24) { field.blur(); startY = null; }
    };

    document.addEventListener("click", onClick);
    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchmove", onTouchMove, { passive: true });
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchmove", onTouchMove);
    };
  }, []);
  return null;
}
