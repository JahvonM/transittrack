import { useEffect, useRef, useState } from "react";
import { RUN_ALERT_MIN, clockText, currentRun, minutesNow, scheduleToday } from "../../base44/shared/staffSchedule.ts";

// The driver tablet's side of the staff schedule (Admin → Staff schedule).
// The server sends today's runs for this bus (`session.schedule`); this works
// out which run is on now, narrows the tablet to that shift's staff, and
// adds each stop's planned time.

// The other runs' riders leave the lists while a run is on; anyone on no
// shift today (not on any run) stays, so nobody disappears before an admin
// has put them on a shift.
// Riders on the bus's other runs today and not on this one.
export function ridersElsewhere(run, runs = []) {
  if (!run) return new Set();
  const mine = new Set(run.refs || []);
  return new Set(runs.filter((r) => r.id !== run.id).flatMap((r) => r.refs || []).filter((ref) => !mine.has(ref)));
}

export function scheduledView(session, run, runs = []) {
  if (!session || !run) return session;
  const elsewhere = ridersElsewhere(run, runs);
  const planned = new Map((run.stops || []).map((s) => [s.key, s.minute]));
  const roadStops = session.road_stops ? {
    ...session.road_stops,
    stops: session.road_stops.stops
      .map((s) => ({ ...s, planned_minute: planned.get(s.key) ?? null, riders: (s.riders || []).filter((r) => !elsewhere.has(r.ref)) }))
      .filter((s) => s.fixed || s.riders.length),
  } : session.road_stops;
  return {
    ...session,
    road_stops: roadStops,
    staff: session.staff?.filter((p) => !elsewhere.has(p.id)),
    scheduled_run: run,
  };
}

// "On time", "3 min late", "2 min early" against a stop's planned minute.
export function lateness(planned, minute) {
  if (planned == null || minute == null) return "";
  const d = Math.round(minute - planned);
  if (Math.abs(d) <= 1) return "On time";
  return d > 0 ? `${d} min late` : `${-d} min early`;
}

// "Early · Pickup"; a run several shifts share is just "Pickup" (its time shows beside it).
export const runLabel = (run) => {
  const what = run.direction === "to_home" ? "Drop-off" : "Pickup";
  return run.shift_ids?.length > 1 ? what : `${run.shift_name} · ${what}`;
};
export const runTimeText = (run) => (run.direction === "to_home" ? `Leaves work ${clockText(run.depart)}` : `Leaves ${clockText(run.depart)}${run.arrive != null ? ` · at work ${clockText(run.arrive)}` : ""}`);

const APPLIED_KEY = "tt-driver-run-applied";
function readApplied() { try { return localStorage.getItem(APPLIED_KEY) || ""; } catch { return ""; } }
function writeApplied(v) { try { localStorage.setItem(APPLIED_KEY, v); } catch { /* storage optional */ } }

/**
 * Today's runs on the tablet, re-checked every 30 seconds.
 *   schedule: session.schedule from the server
 *   direction: the bus's current trip direction
 *   setDirection(direction): switches the tablet (as the driver's buttons do)
 * -> { runs, current, next, minute, alert }
 * When a run starts the tablet switches to its direction once; the driver can
 * still switch back by hand. `alert` is the run leaving within 10 minutes.
 */
export function useScheduledRun(schedule, direction, setDirection) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const today = scheduleToday(now);
  const runs = schedule?.date === today && Array.isArray(schedule.runs) ? schedule.runs : [];
  const minute = minutesNow(now);
  const current = currentRun(runs, minute);
  const next = runs.find((r) => r.depart != null && r.depart > minute) || null;
  const alert = next && next.depart - minute <= RUN_ALERT_MIN ? next : null;

  const switching = useRef(false);
  useEffect(() => {
    if (!current || !setDirection || switching.current) return;
    const tag = today + ":" + current.id;
    if (readApplied() === tag) return;
    if (current.direction === direction) { writeApplied(tag); return; }
    switching.current = true;
    Promise.resolve(setDirection(current.direction))
      .then(() => writeApplied(tag))
      .catch(() => { /* tried again at the next check */ })
      .finally(() => { switching.current = false; });
  }, [current?.id, direction, today]);

  return { runs, current, next, minute, alert };
}
