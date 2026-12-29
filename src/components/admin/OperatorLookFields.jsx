import React from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { APP_THEMES } from "@/lib/appThemes";
import { accentShades } from "@/lib/operatorLook";

// A transport operator's look (docs/operators.md): its whole-app theme and its
// colour. In Admin → Overview → Customise, and in Transport operators when a
// main admin adds or changes an operator.

export const SWATCHES = ["#1f8a70", "#0e7490", "#2563eb", "#7c3aed", "#db2777", "#dc2626", "#ea580c", "#ca8a04", "#4d7c0f", "#334155"];

// The highlight each theme shows when the operator has no colour of its own.
const THEME_HIGHLIGHT = { sea: ["#ffffff", "#0b1f2e"], midnight: ["#ffffff", "#090a0c"], daylight: ["#0b1f2e", "#ffffff"], sand: ["#6b3d24", "#ffffff"] };

function highlightOf(theme, accent) {
  if (accent) {
    const shade = accentShades(accent);
    if (shade) return theme.mode === "dark" ? [`hsl(${shade.dark})`, "hsl(205 55% 5%)"] : [`hsl(${shade.light})`, "#ffffff"];
  }
  return THEME_HIGHLIGHT[theme.id];
}

// A small picture of a screen in the theme: the page, a card, lines of text
// and a button in the operator's colour.
function Preview({ theme, accent }) {
  const [page, card, text] = theme.swatches;
  const [fill, onFill] = highlightOf(theme, accent);
  return (
    <span aria-hidden="true" className="block overflow-hidden rounded-lg border border-black/10" style={{ background: page }}>
      <span className="flex h-full flex-col gap-1.5 p-2">
        <span className="block h-1.5 w-1/2 rounded-full opacity-80" style={{ background: text }} />
        <span className="flex flex-col gap-1 rounded-md p-1.5" style={{ background: card }}>
          <span className="block h-1 w-3/4 rounded-full opacity-60" style={{ background: text }} />
          <span className="block h-1 w-1/2 rounded-full opacity-40" style={{ background: text }} />
        </span>
        <span className="flex h-3.5 w-12 items-center justify-center rounded-full text-[8px] font-bold leading-none" style={{ background: fill, color: onFill }}>Go</span>
      </span>
    </span>
  );
}

function EachPersonPreview() {
  return (
    <span aria-hidden="true" className="grid grid-cols-2 overflow-hidden rounded-lg border border-black/10">
      <span className="flex flex-col gap-1.5 p-2" style={{ background: "#0b1f2e" }}>
        <span className="block h-1.5 w-3/4 rounded-full bg-white/80" />
        <span className="block h-6 rounded-md" style={{ background: "#10283a" }} />
      </span>
      <span className="flex flex-col gap-1.5 p-2" style={{ background: "#eef3f6" }}>
        <span className="block h-1.5 w-3/4 rounded-full" style={{ background: "#0b1f2e" }} />
        <span className="block h-6 rounded-md bg-white" />
      </span>
    </span>
  );
}

export function AppThemePicker({ value = "", onChange, accent = "", label = "App theme", disabled = false }) {
  const options = [
    { id: "", label: "Each person chooses", description: "Everyone picks their own light or dark mode and colour." },
    ...APP_THEMES,
  ];
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {options.map((o) => {
        const on = (value || "") === o.id;
        return (
          <button
            key={o.id || "each"}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(o.id)}
            className={cn(
              "relative flex min-w-0 flex-col gap-2 rounded-xl border p-2 text-left transition-colors",
              on ? "border-primary bg-primary/10 ring-2 ring-primary/40" : "border-border hover:bg-accent/40",
            )}
          >
            <span className="block h-[68px]">{o.id ? <Preview theme={o} accent={accent} /> : <EachPersonPreview />}</span>
            <span className="flex items-center gap-1.5 text-body-sm font-semibold">
              {on && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              {o.label}
              {o.mode && <span className="font-normal text-muted-foreground">· {o.mode === "dark" ? "Dark" : "Light"}</span>}
            </span>
            <span className="text-caption text-muted-foreground">{o.description}</span>
          </button>
        );
      })}
    </div>
  );
}

export function OperatorColourPicker({ value = "", onChange, label = "Colour", disabled = false }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={label}>
      <button type="button" role="radio" aria-checked={!value} disabled={disabled} onClick={() => onChange("")} className={cn("min-h-[40px] rounded-full border px-3 text-body-sm", !value && "border-primary bg-primary/10")}>App's own</button>
      {SWATCHES.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} aria-label={`Colour ${c}`} disabled={disabled} onClick={() => onChange(c)}
          className={cn("h-10 w-10 rounded-full border-2", value === c ? "border-foreground" : "border-transparent")} style={{ background: c }} />
      ))}
      <label className="flex min-h-[40px] items-center gap-2 rounded-full border px-3 text-body-sm">Other
        <input type="color" value={value || "#1f8a70"} disabled={disabled} onChange={(e) => onChange(e.target.value)} aria-label="Pick any colour" className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0" />
      </label>
    </div>
  );
}
