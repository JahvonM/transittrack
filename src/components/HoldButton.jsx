import React, { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { haptics } from "@/lib/haptics";

// Press and hold to confirm a risky action. The button fills while held; let go
// early and it empties and nothing happens. Works with a finger, a mouse, or
// holding Enter / Space on a keyboard. Use `duration` (ms) to change the hold.
export default function HoldButton({ onConfirm, duration = 1200, disabled = false, className, children, ...props }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef(null);
  const tick = useRef(null);
  const done = useRef(false);

  const cancel = useCallback(() => {
    clearTimeout(timer.current); clearTimeout(tick.current);
    timer.current = null;
    setHolding(false);
  }, []);
  const start = useCallback(() => {
    if (disabled || timer.current || done.current) return;
    setHolding(true);
    haptics.tap();
    timer.current = setTimeout(() => {
      timer.current = null; done.current = true; setHolding(false);
      haptics.success();
      onConfirm?.();
      setTimeout(() => { done.current = false; }, 600);
    }, duration);
  }, [disabled, duration, onConfirm]);
  useEffect(() => cancel, [cancel]);

  const isKey = (e) => e.key === "Enter" || e.key === " ";
  return (
    <button
      type="button"
      disabled={disabled}
      data-holding={holding || undefined}
      aria-description={`Press and hold for ${(duration / 1000).toFixed(1)} seconds to confirm`}
      onPointerDown={(e) => { if (e.button === 0 || e.pointerType !== "mouse") start(); }}
      onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel}
      onKeyDown={(e) => { if (isKey(e)) { e.preventDefault(); if (!e.repeat) start(); } }}
      onKeyUp={(e) => { if (isKey(e)) cancel(); }}
      onBlur={cancel}
      onContextMenu={(e) => e.preventDefault()}
      className={cn("relative inline-flex select-none touch-none items-center justify-center overflow-hidden whitespace-nowrap rounded-md px-4 py-2 text-sm font-semibold transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50", className)}
      {...props}
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-full origin-left bg-black/25"
        style={{ transform: holding ? "scaleX(1)" : "scaleX(0)", transition: holding ? `transform ${duration}ms linear` : "transform 180ms ease-out" }}
      />
      <span className="relative">{children}</span>
    </button>
  );
}
