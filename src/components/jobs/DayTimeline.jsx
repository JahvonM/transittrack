import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import JobTypeIcon from "@/components/jobs/JobTypeIcon";
import { jobTypeLabel } from "@/lib/jobs";
import { STATUS_LABEL } from "@/lib/trip";
import { dayStart, placeJobs, span, timelineHours } from "@/lib/jobTimeline";

// Admin → Jobs → Day board, as a timeline: one row per bus, the day's hours
// across, each job a block as long as it takes. Gaps, overlaps and jobs not
// yet given to a bus show at a glance. A block opens the job.
//
// On a computer the whole day fits the width; on a narrow screen the hours
// scroll sideways inside the box (the bus names stay put), opening on now or
// the day's first job.
//
// Tapping an empty spot in a row starts a new job on that bus at that time
// (to the quarter hour); on a computer a marker follows the mouse to show it.

const MIN_PX_PER_HOUR = 56;
const HOUR = 3_600_000;
const QUARTER = 15 * 60_000;
const MAX_PX_PER_HOUR = 160;
const BLOCK_H = 58;
const GAP = 6;

// How each status looks: the block's colour, and its dot.
const STATUS_LOOK = {
  scheduled: "border-primary/45 bg-primary/12",
  on_the_way: "border-info/60 bg-info/18",
  arrived: "border-warning/60 bg-warning/16",
  completed: "border-success/45 bg-success/12 opacity-80",
};
const DOT = { scheduled: "bg-primary", on_the_way: "bg-info", arrived: "bg-warning", completed: "bg-success" };

const timeOf = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
// For a short block: 10:30 without AM/PM (the hours along the top say which).
const shortTimeOf = (ms) => { const d = new Date(ms); return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")}`; };
// Blocks narrower than this drop the job-type icon and AM/PM so the time fits.
const NARROW_BLOCK = 92;
const hourLabel = (h) => new Date(2000, 0, 1, h % 24).toLocaleTimeString([], { hour: "numeric" });

function Block({ item, left, width, clash, onOpen }) {
  const { job, start, end, row } = item;
  const narrow = width < NARROW_BLOCK;
  const status = STATUS_LABEL[job.status] || job.status;
  const route = `${job.pickup_name || "—"} → ${job.dropoff_name || "—"}`;
  const extra = [job.guests ? `${job.guests} guest${job.guests === 1 ? "" : "s"}` : "", job.flight_number ? `Flight ${job.flight_number}` : ""].filter(Boolean).join(" · ");
  const label = `${timeOf(start)} to ${timeOf(end)}, ${jobTypeLabel(job)}, ${route}${extra ? `, ${extra}` : ""}, ${status}${clash ? ", overlaps another job" : ""}`;
  return (
    <button
      type="button"
      onClick={() => onOpen(job)}
      aria-label={label}
      title={label}
      className={cn(
        "absolute overflow-hidden rounded-lg border px-2 py-1 text-left text-caption leading-snug transition-[filter] hover:brightness-110 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        STATUS_LOOK[job.status] || "border-border bg-card",
        clash && "ring-2 ring-warning",
      )}
      style={{ left, width: Math.max(width, 44), top: GAP + row * (BLOCK_H + GAP), height: BLOCK_H }}
    >
      <span className="flex items-center gap-1 whitespace-nowrap">
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", DOT[job.status] || "bg-offline")} aria-hidden="true" />
        <span className="font-semibold tabular-nums">{narrow ? shortTimeOf(start) : timeOf(start)}</span>
        {!narrow && <JobTypeIcon trip={job} className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
        {clash && <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />}
      </span>
      <span className="block truncate font-semibold text-foreground">{route}</span>
      {extra && <span className="block truncate text-muted-foreground">{extra}</span>}
    </button>
  );
}

// lanes: [{ id, name, driver }] (id "" = not given to a bus); jobs: the day's
// jobs with a time; clashOf(job): true when it overlaps another on its bus;
// onAdd(laneId, ms): a new job there (optional).
export default function DayTimeline({ lanes, jobs, day, clashOf, onOpen, onAdd }) {
  const scroller = useRef(null);
  const [boxWidth, setBoxWidth] = useState(0);
  const [hover, setHover] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return undefined;
    const measure = () => setBoxWidth(el.clientWidth);
    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(el);
    return () => observer?.disconnect();
  }, []);

  const hours = useMemo(() => timelineHours(jobs, day, now), [jobs, day, now]);
  const hourCount = hours.last - hours.first;
  const labelW = boxWidth && boxWidth < 640 ? 112 : 156;
  const pxPerHour = Math.min(MAX_PX_PER_HOUR, Math.max(MIN_PX_PER_HOUR, boxWidth ? (boxWidth - labelW - 2) / hourCount : MIN_PX_PER_HOUR));
  const width = hourCount * pxPerHour;
  const isToday = now >= dayStart(day) && now < dayStart(day) + 86_400_000;
  const nowLeft = isToday ? span(now, now, day, hours, pxPerHour).left : null;
  const rows = useMemo(() => lanes.map((lane) => ({ lane, ...placeJobs(jobs.filter((t) => (t.vehicle_id || "") === lane.id)) })), [lanes, jobs]);

  // When the hours don't all fit: open on now (today) or the day's first job,
  // with an hour before it showing. Only when the day changes.
  const firstJob = useMemo(() => Math.min(...jobs.map((t) => Date.parse(t.scheduled_time)).filter(Number.isFinite)), [jobs]);
  useEffect(() => {
    const el = scroller.current;
    if (!el || !boxWidth || el.scrollWidth <= el.clientWidth + 1) return;
    const target = Number.isFinite(firstJob) && (!isToday || firstJob > now) ? span(firstJob, firstJob, day, hours, pxPerHour).left : nowLeft ?? 0;
    el.scrollLeft = Math.max(0, target - pxPerHour);
  }, [day, boxWidth > 0]);

  const marks = Array.from({ length: hourCount }, (_, i) => hours.first + i);
  // The time under the pointer in a row, down to the quarter hour; null over a job.
  const origin = dayStart(day) + hours.first * HOUR;
  const timeAt = (e) => {
    if (e.target.closest("button")) return null;
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const ms = Math.floor((origin + (x / pxPerHour) * HOUR) / QUARTER) * QUARTER;
    return Math.min(Math.max(ms, origin), origin + hourCount * HOUR - QUARTER);
  };
  const leftOf = (ms) => ((ms - origin) / HOUR) * pxPerHour;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted-foreground" aria-hidden="true">
        {["scheduled", "on_the_way", "arrived", "completed"].map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5"><span className={cn("h-2 w-2 rounded-full", DOT[s])} />{STATUS_LABEL[s]}</span>
        ))}
        <span className="inline-flex items-center gap-1.5"><AlertTriangle className="h-3.5 w-3.5 text-warning" />Overlaps</span>
        {isToday && <span className="inline-flex items-center gap-1.5"><span className="h-3 w-0.5 bg-destructive" />Now</span>}
        {onAdd && <span className="inline-flex items-center gap-1.5"><Plus className="h-3.5 w-3.5" />Tap an empty spot to add a job there</span>}
      </div>
      <div ref={scroller} className="overflow-x-auto rounded-xl border border-border bg-card" role="group" aria-label="Day timeline">
        <div style={{ width: labelW + width }}>
          {/* Hours across the top. */}
          <div className="flex border-b border-border">
            <div className="sticky left-0 z-20 shrink-0 border-r border-border bg-card" style={{ width: labelW }} />
            <div className="relative h-8 shrink-0" style={{ width }} aria-hidden="true">
              {marks.map((h, i) => {
                // The Now tag takes the place of an hour it would sit on.
                if (nowLeft !== null && Math.abs(i * pxPerHour - nowLeft) < 30) return null;
                return <span key={h} className={cn("absolute top-2 whitespace-nowrap text-caption font-semibold tabular-nums text-muted-foreground", i > 0 && "-translate-x-1/2")} style={{ left: i === 0 ? 6 : i * pxPerHour }}>{hourLabel(h)}</span>;
              })}
              {nowLeft !== null && (
                <span className="absolute top-1.5 z-10 -translate-x-1/2 rounded bg-destructive px-1.5 py-0.5 text-xs font-bold uppercase leading-none text-destructive-foreground" style={{ left: nowLeft }}>Now</span>
              )}
            </div>
          </div>

          {rows.map(({ lane, placed, rows: count }) => {
            const height = GAP + count * (BLOCK_H + GAP);
            const unassigned = lane.id === "";
            return (
              <section key={lane.id || "unassigned"} aria-label={lane.name} className="flex border-b border-border last:border-b-0">
                <div className="sticky left-0 z-20 shrink-0 border-r border-border bg-card" style={{ width: labelW }}>
                  <div className={cn("flex h-full flex-col justify-center px-3 py-2", unassigned && "bg-warning/10")} style={{ minHeight: height }}>
                    <span className="truncate font-semibold">{lane.name}</span>
                    {lane.driver && <span className="truncate text-caption text-muted-foreground">{lane.driver}</span>}
                    <span className="text-caption text-muted-foreground">{placed.length ? `${placed.length} job${placed.length === 1 ? "" : "s"}` : "Free"}</span>
                  </div>
                </div>
                <div
                  className={cn("relative shrink-0", onAdd && "cursor-pointer")}
                  style={{ width, height }}
                  onClick={onAdd ? (e) => { const ms = timeAt(e); if (ms !== null) onAdd(lane.id, ms); } : undefined}
                  onPointerMove={onAdd ? (e) => {
                    const ms = e.pointerType === "mouse" ? timeAt(e) : null;
                    setHover((h) => (ms === null ? null : h && h.lane === lane.id && h.ms === ms ? h : { lane: lane.id, ms }));
                  } : undefined}
                  onPointerLeave={onAdd ? () => setHover(null) : undefined}
                >
                  {hover && hover.lane === lane.id && (
                    <span className="pointer-events-none absolute inset-y-1 z-[6] w-0 border-l-2 border-dashed border-primary" style={{ left: leftOf(hover.ms) }} aria-hidden="true">
                      <span className="absolute left-1 top-0 whitespace-nowrap rounded bg-primary px-1.5 py-0.5 text-xs font-bold text-primary-foreground">+ {timeOf(hover.ms)}</span>
                    </span>
                  )}
                  {marks.slice(1).map((h, i) => (
                    <span key={h} className="absolute inset-y-0 w-px bg-border/60" style={{ left: (i + 1) * pxPerHour }} aria-hidden="true" />
                  ))}
                  {nowLeft !== null && <span className="pointer-events-none absolute inset-y-0 z-[5] w-0.5 -translate-x-1/2 bg-destructive" style={{ left: nowLeft }} aria-hidden="true" />}
                  {placed.map((item) => {
                    const { left, width: w } = span(item.start, item.end, day, hours, pxPerHour);
                    return <Block key={item.job.id} item={item} left={left} width={w} clash={clashOf(item.job)} onOpen={onOpen} />;
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
