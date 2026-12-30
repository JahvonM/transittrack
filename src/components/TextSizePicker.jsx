import React, { useState } from "react";
import { cn } from "@/lib/utils";
import { TEXT_SIZES, readTextSize, saveTextSize } from "@/lib/textSize";

// Normal, Large or Extra large text, on this device (lib/textSize.js).
export default function TextSizePicker({ className }) {
  const [size, setSize] = useState(readTextSize);
  return (
    <div className={cn("flex flex-wrap gap-2", className)} role="radiogroup" aria-label="Text size">
      {TEXT_SIZES.map((s) => (
        <button key={s.id} type="button" role="radio" aria-checked={size === s.id} onClick={() => setSize(saveTextSize(s.id))}
          className={cn("min-h-[44px] rounded-xl border px-4 font-semibold transition-colors", size === s.id ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:bg-accent")}
          style={{ fontSize: `${s.scale}em` }}>
          {s.label}
        </button>
      ))}
    </div>
  );
}
