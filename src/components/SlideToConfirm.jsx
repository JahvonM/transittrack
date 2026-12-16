import React, { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { haptics } from "@/lib/haptics";

// Drag the handle all the way across to confirm. Let go early and it slides
// back. Keyboard: focus the handle and press the right arrow; it moves a
// quarter at a time and confirms at the end.
export default function SlideToConfirm({ onConfirm, label = "Slide to confirm", disabled = false, className }) {
  const track = useRef(null);
  const drag = useRef(null);
  const [progress, setProgress] = useState(0);
  const [settling, setSettling] = useState(false);
  const HANDLE = 48;

  const finish = () => { haptics.success(); setProgress(1); onConfirm?.(); setTimeout(() => { setSettling(true); setProgress(0); }, 400); };
  const move = (e) => {
    if (!drag.current) return;
    const room = (track.current?.clientWidth || 0) - HANDLE;
    if (room <= 0) return;
    const next = Math.min(1, Math.max(0, (e.clientX - drag.current.x) / room));
    if (next >= 0.5 && drag.current.last < 0.5) haptics.selection();
    drag.current.last = next;
    setProgress(next);
  };
  const end = () => {
    if (!drag.current) return;
    const done = drag.current.last >= 0.92;
    drag.current = null;
    setSettling(true);
    if (done) finish(); else setProgress(0);
  };
  return (
    <div
      ref={track}
      className={cn("relative h-12 w-full select-none overflow-hidden rounded-full bg-destructive/15 text-sm font-semibold text-destructive", disabled && "opacity-50", className)}
    >
      <div aria-hidden="true" className="absolute inset-y-0 left-0 bg-destructive/25" style={{ width: `calc(${HANDLE}px + (100% - ${HANDLE}px) * ${progress})`, transition: settling ? "width 200ms ease-out" : "none" }} />
      <span aria-hidden="true" className="absolute inset-0 grid place-items-center pl-10" style={{ opacity: 1 - progress }}>{label}</span>
      <button
        type="button"
        role="slider"
        aria-label={label}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}
        disabled={disabled}
        onPointerDown={(e) => { if (disabled) return; e.currentTarget.setPointerCapture?.(e.pointerId); drag.current = { x: e.clientX - progress * ((track.current?.clientWidth || 0) - HANDLE), last: progress }; setSettling(false); haptics.tap(); }}
        onPointerMove={move} onPointerUp={end} onPointerCancel={end}
        onKeyDown={(e) => {
          if (disabled || e.key !== "ArrowRight") return;
          e.preventDefault(); setSettling(true);
          const next = Math.min(1, progress + 0.25);
          if (next >= 1) finish(); else setProgress(next);
        }}
        className="absolute left-0 top-0 grid h-12 w-12 touch-none place-items-center rounded-full bg-destructive text-destructive-foreground shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        style={{ transform: `translateX(calc((${track.current?.clientWidth || 0}px - ${HANDLE}px) * ${progress}))`, transition: settling ? "transform 200ms ease-out" : "none" }}
      >
        <span aria-hidden="true" className="text-lg leading-none">›</span>
      </button>
    </div>
  );
}
