import React, { useEffect, useRef } from "react";
import { AlarmClock, Bus, CalendarClock, ChevronRight } from "lucide-react";
import { clockText } from "../../../base44/shared/staffSchedule.ts";
import { playTone } from "@/lib/kioskSound";
import { runLabel, runTimeText } from "@/lib/scheduledRun";

// Today's runs from Admin → Staff schedule, on the driver's Bus stops tab. The
// run on now is marked, the next one is highlighted, finished ones fade.
export function TodayRuns({ runs, current, next, minute }) {
  if (!runs?.length) return null;
  return (
    <section className="rounded-xl border border-border bg-card p-3" aria-label="Today's runs">
      <h2 className="mb-2 flex items-center gap-2 text-body-sm font-semibold"><CalendarClock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />Today's runs</h2>
      <ol className="space-y-1">
        {runs.map((r) => {
          const now = current?.id === r.id, upcoming = !now && next?.id === r.id;
          const done = !now && r.arrive != null && r.arrive + 15 < minute;
          return (
            <li key={r.id} aria-current={now ? "true" : undefined}
              className={"flex items-center gap-3 rounded-lg px-2 py-2 " + (now ? "bg-primary/15" : upcoming ? "border border-primary/40" : "") + (done ? " opacity-50" : "")}>
              <span className="w-[72px] shrink-0 font-semibold tabular-nums">{r.depart != null ? clockText(r.depart) : "—"}</span>
              <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{runLabel(r)}</span>
                <span className="block truncate text-caption text-muted-foreground">{runTimeText(r)}</span></span>
              {now && <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-caption font-semibold text-primary-foreground">Now</span>}
              {upcoming && <span className="shrink-0 text-caption font-semibold text-primary">Next</span>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// One line on the Drive panel: the run on now (or next), opening the full list.
export function RunNow({ runs, current, next, onOpen }) {
  const run = current || next;
  if (!runs?.length) return null;
  return (
    <button type="button" onClick={onOpen} aria-label={`Today's runs: ${run ? `${current ? "now" : "next"} ${runLabel(run)}` : "none left"}`}
      className="flex min-h-[44px] w-full items-center gap-3 rounded-xl border border-border bg-card px-3 py-2 text-left">
      <CalendarClock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate text-body-sm">{run
        ? <><span className="font-semibold">{current ? "Now" : "Next"}: {runLabel(run)}</span> <span className="text-muted-foreground">· {runTimeText(run)}</span></>
        : <span className="text-muted-foreground">No more runs today</span>}</span>
      <span className="shrink-0 text-caption text-muted-foreground">{runs.length} today</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </button>
  );
}

// "Morning pickup leaves at 5:40 AM, in 8 min": shown and chimed once per run.
export function RunAlert({ run, minute }) {
  const chimed = useRef("");
  useEffect(() => {
    if (run && chimed.current !== run.id) { chimed.current = run.id; playTone("departure"); }
  }, [run?.id]);
  if (!run) return null;
  const left = Math.max(0, Math.round(run.depart - minute));
  return (
    <div role="alert" className="flex items-center gap-3 rounded-xl border border-warning/60 bg-warning/15 p-3">
      <AlarmClock className="h-6 w-6 shrink-0 text-warning" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-body-sm"><span className="block font-semibold">{runLabel(run)} run leaves at {clockText(run.depart)}</span>
        <span className="block text-muted-foreground"><Bus className="mr-1 inline h-4 w-4" aria-hidden="true" />{left <= 0 ? "Time to leave" : `In ${left} min`}</span></p>
    </div>
  );
}
