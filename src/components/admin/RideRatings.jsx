import React from "react";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

// Passengers' ride ratings, summed up (shared/rideRatings.ts ratingSummary):
// the average, how many gave each star, each bus (and, inside the office,
// each driver) lowest first, and the latest comments. Used by the monthly
// hotel report (no driver names: that is for the office) and Fleet analysis.

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "America/Grenada" });

function Stars({ value, size = "h-4 w-4" }) {
  return (
    <span className="inline-flex" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cn(size, n <= Math.round(value) ? "fill-warning text-warning" : "text-muted-foreground/40")} />)}
    </span>
  );
}

function Ranked({ title, rows }) {
  if (!rows.length) return null;
  return (
    <div>
      <h3 className="mb-1.5 text-body-sm font-semibold">{title}</h3>
      <ul className="divide-y rounded-xl border text-body-sm" aria-label={title}>
        {rows.map((r) => (
          <li key={r.name} className="flex items-center gap-2 px-3 py-1.5">
            <span className="min-w-0 flex-1 truncate">{r.name}</span>
            <span className="tabular-nums font-semibold">{r.average}</span>
            <span className="w-20 text-right text-caption text-muted-foreground tabular-nums">{r.count} rating{r.count === 1 ? "" : "s"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function RideRatings({ summary, showDrivers = false, empty = "No ride ratings yet." }) {
  if (!summary || !summary.count) return <p className="text-muted-foreground">{empty}</p>;
  const top = Math.max(1, ...summary.stars);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-6">
        <div>
          <p className="font-display text-title font-semibold tabular-nums">{summary.average} <span className="text-body font-normal text-muted-foreground">of 5</span></p>
          <Stars value={summary.average} />
          <p className="text-caption text-muted-foreground">{summary.count} rating{summary.count === 1 ? "" : "s"}</p>
        </div>
        <ul className="min-w-[12rem] flex-1 space-y-1" aria-label="Ratings by stars">
          {[5, 4, 3, 2, 1].map((n) => (
            <li key={n} className="flex items-center gap-2 text-caption">
              <span className="w-10 tabular-nums">{n} star{n === 1 ? "" : "s"}</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-secondary"><span className="block h-full rounded-full bg-warning" style={{ width: `${(summary.stars[n - 1] / top) * 100}%` }} /></span>
              <span className="w-6 text-right tabular-nums">{summary.stars[n - 1]}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className={cn("grid gap-4", showDrivers && "md:grid-cols-2")}>
        <Ranked title="Each bus, lowest first" rows={summary.buses} />
        {showDrivers && <Ranked title="Each driver, lowest first" rows={summary.drivers} />}
      </div>
      {summary.comments.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-body-sm font-semibold">Latest comments</h3>
          <ul className="divide-y rounded-xl border text-body-sm" aria-label="Latest comments">
            {summary.comments.map((c, i) => (
              <li key={i} className="px-3 py-2">
                <p className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground"><Stars value={c.rating} size="h-3 w-3" />{[DAY.format(new Date(c.at)), c.bus, showDrivers ? c.driver : ""].filter(Boolean).join(" · ")}</p>
                <p className="mt-0.5">{c.text}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
