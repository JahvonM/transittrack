import React, { useMemo } from "react";
import { Repeat } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { findClashes } from "@/lib/jobs";
import { MAX_REPEAT_DAYS, MAX_REPEATS, repeatCopies, repeatDays } from "@/lib/jobCopies";
import { shiftDayKey } from "@/lib/localDay";

// Job form → Repeat: the same job on chosen weekdays until a date, made when
// the job is saved. Days that already have this job are skipped.

const WEEK = [
  { day: 1, short: "Mon", long: "Monday" }, { day: 2, short: "Tue", long: "Tuesday" }, { day: 3, short: "Wed", long: "Wednesday" },
  { day: 4, short: "Thu", long: "Thursday" }, { day: 5, short: "Fri", long: "Friday" }, { day: 6, short: "Sat", long: "Saturday" },
  { day: 0, short: "Sun", long: "Sunday" },
];
const dateLabel = (day) => new Date(`${day}T12:00:00`).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
export const weekdayOf = (day) => new Date(`${day}T12:00:00`).getDay();

// A fresh repeat for a job on `firstDay`: its own weekday, for four weeks.
export function startRepeat(firstDay) {
  return { on: true, weekdays: new Set(firstDay ? [weekdayOf(firstDay)] : []), until: firstDay ? shiftDayKey(firstDay, 28) : "" };
}

// base: the job as it would be saved (bus, times, places); firstDay: its day.
export default function RepeatSection({ value, onChange, firstDay, base, trips, busName }) {
  const { on, weekdays, until } = value;
  const plan = useMemo(() => {
    if (!on || !firstDay) return null;
    const { days, capped } = repeatDays(firstDay, weekdays, until);
    const { copies, skipped } = repeatCopies(base, days, trips);
    const clashing = base.vehicle_id ? copies.filter((c) => findClashes(c, trips).length > 0).length : 0;
    return { days, capped, copies, skipped, clashing };
  }, [on, firstDay, weekdays, until, base, trips]);

  const toggleDay = (day) => {
    const next = new Set(weekdays);
    if (next.has(day)) next.delete(day); else next.add(day);
    onChange({ ...value, weekdays: next });
  };
  const preset = (days) => onChange({ ...value, weekdays: new Set(days) });

  return (
    <div className="space-y-3 rounded-xl border border-border p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Label htmlFor="job-repeat" className="flex items-center gap-1.5 font-semibold"><Repeat className="h-4 w-4" aria-hidden="true" />Repeat this job</Label>
          <p id="job-repeat-help" className="text-caption text-muted-foreground">The same job, same times, on the days you choose. Made when you save.</p>
        </div>
        <Switch id="job-repeat" aria-describedby="job-repeat-help" checked={on} disabled={!firstDay}
          onCheckedChange={(checked) => onChange(checked ? startRepeat(firstDay) : { ...value, on: false })} />
      </div>
      {on && (
        <>
          <div className="space-y-1.5">
            <p className="text-body-sm font-semibold" id="job-repeat-days">On</p>
            <div role="group" aria-labelledby="job-repeat-days" className="flex flex-wrap gap-1.5">
              {WEEK.map((w) => (
                <button key={w.day} type="button" aria-pressed={weekdays.has(w.day)} aria-label={w.long} onClick={() => toggleDay(w.day)}
                  className={cn("min-h-9 min-w-11 rounded-lg border px-2 text-body-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    weekdays.has(w.day) ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground")}>
                  {w.short}
                </button>
              ))}
            </div>
            <div className="flex gap-3 text-caption font-semibold">
              <button type="button" className="text-primary" onClick={() => preset([1, 2, 3, 4, 5])}>Weekdays</button>
              <button type="button" className="text-primary" onClick={() => preset([0, 1, 2, 3, 4, 5, 6])}>Every day</button>
            </div>
          </div>
          <div className="space-y-1.5 sm:max-w-[14rem]">
            <Label htmlFor="job-repeat-until">Until</Label>
            <Input id="job-repeat-until" type="date" value={until} min={firstDay ? shiftDayKey(firstDay, 1) : undefined}
              max={firstDay ? shiftDayKey(firstDay, MAX_REPEAT_DAYS) : undefined} onChange={(e) => onChange({ ...value, until: e.target.value })} />
          </div>
          {plan && (
            <div role="status" className="space-y-0.5 text-body-sm">
              {plan.copies.length > 0 ? (
                <p className="font-semibold">
                  Also makes {plan.copies.length === 1 ? "1 more job" : `${plan.copies.length} more jobs`}
                  {plan.copies.length === 1 ? `, ${dateLabel(plan.days.find((d) => !plan.skipped.includes(d)))}` : `, ${dateLabel(plan.days.find((d) => !plan.skipped.includes(d)))} to ${dateLabel([...plan.days].reverse().find((d) => !plan.skipped.includes(d)))}`}.
                </p>
              ) : (
                <p className="font-semibold">{plan.days.length ? "No more jobs to make: every day chosen already has this job." : "No days chosen before the end date."}</p>
              )}
              {plan.skipped.length > 0 && plan.copies.length > 0 && (
                <p className="text-muted-foreground">{plan.skipped.length === 1 ? "1 day already has" : `${plan.skipped.length} days already have`} this job, so {plan.skipped.length === 1 ? "it's" : "they're"} skipped.</p>
              )}
              {plan.clashing > 0 && (
                <p className="text-warning">{plan.clashing === 1 ? "1 of them overlaps" : `${plan.clashing} of them overlap`} another job on {busName || "this bus"}.</p>
              )}
              {plan.capped && <p className="text-muted-foreground">Repeats stop after {MAX_REPEATS} jobs or 3 months; add more later from a copy.</p>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
