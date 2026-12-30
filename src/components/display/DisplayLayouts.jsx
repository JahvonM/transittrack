import React, { Suspense, lazy, useMemo } from "react";
import { ArrowRight, BatteryLow, Cake, CalendarHeart, CircleSlash, ClipboardX, Clock, Fuel, MapPinOff, Package, Plane, Radio, TabletSmartphone, Trophy, TriangleAlert, Users, Wrench } from "lucide-react";
import { locationState } from "@/lib/fleetWorkspace";
import { formatAge } from "@/components/system/status";
import { JOB_STATUS, clock, dispatchColumns, displayAlerts, fleetCounts, fleetRows, flightRows, nextPickups, progressText, untilText } from "@/lib/officeDisplay";
import { Chip, FitList, Panel, Stat } from "./DisplayParts";
import { cn } from "@/lib/utils";

const LiveTransitMap = lazy(() => import("@/components/map3d/LiveTransitMap"));

const Unavailable = ({ what }) => (
  <p className="flex items-center gap-2 py-2 text-[1rem] font-semibold text-warning">
    <TriangleAlert className="h-[1em] w-[1em]" aria-hidden="true" /> Couldn&apos;t load {what}. Trying again.
  </p>
);
const down = (feed, name) => (feed?.unavailable || []).includes(name);

export function WallMap({ feed, dark, now, className }) {
  const vehicles = useMemo(() => (feed?.vehicles || []).filter((v) => v.current_lat != null && v.current_lng != null), [feed?.vehicles]);
  const wallLabel = (v) => {
    const s = locationState(v, now);
    return { text: s.state === "live" ? v.name : `${v.name} · ${formatAge(now - Date.parse(s.at))}`, stale: s.state !== "live" };
  };
  return (
    <div className={cn("relative min-h-0 overflow-hidden rounded-2xl border border-border bg-muted", className)}>
      <Suspense fallback={<div className="h-full w-full bg-muted" />}>
        <LiveTransitMap variant="wall" dark={dark} vehicles={vehicles} wallLabel={wallLabel} label="Fleet map" className="absolute inset-0" />
      </Suspense>
      {down(feed, "vehicles") && <div className="absolute inset-x-4 top-4"><Unavailable what="bus positions" /></div>}
    </div>
  );
}

function LocationChip({ location, now }) {
  if (location.state === "live") return <Chip tone="live" icon={Radio}>Live</Chip>;
  if (location.state === "last_known") return <Chip tone="warning" icon={Clock}>Last known {formatAge(now - Date.parse(location.at))}</Chip>;
  return <Chip tone="offline" icon={MapPinOff}>No location</Chip>;
}

function BusRow({ row, now }) {
  return (
    <div className="rounded-xl border border-border bg-background/40 px-3 py-1.5">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate font-display text-[1.4rem] font-bold leading-tight">
          {row.name}{row.plate && <span className="ml-2 text-[1rem] font-semibold text-muted-foreground">{row.plate}</span>}
        </p>
        {row.status === "emergency" ? <Chip tone="danger">SOS</Chip> : !row.inService ? <Chip tone="neutral" icon={CircleSlash}>Out of service</Chip> : <LocationChip location={row.location} now={now} />}
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[1rem] text-muted-foreground">
        {row.job && <span className="flex min-w-0 items-center gap-1 text-foreground"><span className="font-semibold">{row.job.kind}</span>{row.job.to && <><ArrowRight className="h-[1em] w-[1em]" aria-hidden="true" /><span className="truncate">{row.job.to}</span></>}</span>}
        {row.driverName && <span className="truncate">{row.driverName}</span>}
        {row.onBoard != null && <span className="flex items-center gap-1"><Users className="h-[1em] w-[1em]" aria-hidden="true" />{row.onBoard} on board</span>}
        {row.shiftOpen && row.tablet && !row.tablet.ok && <span className="flex items-center gap-1 text-warning"><TabletSmartphone className="h-[1em] w-[1em]" aria-hidden="true" />Tablet {row.tablet.ageMs == null ? "not reporting" : `quiet ${formatAge(row.tablet.ageMs)}`}</span>}
        {row.tablet?.battery != null && row.tablet.battery <= 20 && !row.tablet.charging && <span className="flex items-center gap-1 text-warning"><BatteryLow className="h-[1em] w-[1em]" aria-hidden="true" />{row.tablet.battery}%</span>}
      </div>
    </div>
  );
}

export function FleetLayout({ feed, dark, now }) {
  const rows = useMemo(() => fleetRows(feed, now), [feed, now]);
  const alerts = useMemo(() => displayAlerts(feed, now), [feed, now]);
  const counts = fleetCounts(feed, now);
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_minmax(26rem,33%)] gap-4">
      <div className="flex min-h-0 flex-col gap-4">
        <WallMap feed={feed} dark={dark} now={now} className="flex-1" />
        {alerts.length > 0 && (
          <Panel title="Needs attention" count={alerts.length} tone="warning" className="h-[9.5rem] shrink-0" compact>
            <FitList row items={alerts} itemKey={(a) => a.key} render={(a) => <Chip tone={a.tone} className="text-[1rem]">{a.text}</Chip>} gap="gap-2" />
          </Panel>
        )}
      </div>
      <div className="flex min-h-0 flex-col gap-4">
        <div className="grid shrink-0 grid-cols-3 gap-3">
          <Stat label="Live" value={counts.live} tone="live" />
          <Stat label="Last known" value={counts.lastKnown} tone={counts.lastKnown ? "warning" : undefined} />
          <Stat label="Under way" value={counts.underWay} />
        </div>
        {counts.pastTime > 0 && (
          <p className="flex shrink-0 items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-2 text-[1.1rem] font-semibold text-warning">
            <Clock className="h-[1.1em] w-[1.1em]" aria-hidden="true" />
            {counts.pastTime} job{counts.pastTime === 1 ? " is" : "s are"} past {counts.pastTime === 1 ? "its" : "their"} time and not started
          </p>
        )}
        <Panel title="Buses" count={rows.length} className="flex-1">
          {down(feed, "vehicles") ? <Unavailable what="buses" /> : <FitList items={rows} render={(r) => <BusRow row={r} now={now} />} empty="No buses on this display." />}
        </Panel>
      </div>
    </div>
  );
}

// "3:28 PM" as a big "3:28" and a small "PM", like a departures board.
function BoardTime({ iso }) {
  const [time, suffix] = clock(iso).split(/\s+/);
  return (
    <p className="whitespace-nowrap font-display font-bold leading-none tabular-nums">
      <span className="text-[1.9rem]">{time}</span>{suffix && <span className="ml-1 text-[0.95rem] text-muted-foreground">{suffix}</span>}
    </p>
  );
}

function JobRow({ job, now, late, showStatus = true }) {
  const status = JOB_STATUS[job.status] || JOB_STATUS.scheduled;
  const names = [job.guest_name, job.client_name].filter(Boolean).join(" · ");
  return (
    <div className={cn("grid grid-cols-[6.4rem_minmax(0,1fr)] items-start gap-3 rounded-xl border px-3 py-2", late ? "border-warning/40 bg-warning/5" : "border-border bg-background/40")}>
      <BoardTime iso={job.scheduled_time} />
      <div className="min-w-0">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-[1.1rem] font-semibold">{job.kind}{job.route_name ? ` · ${job.route_name}` : ""}</p>
          {late ? <Chip tone="warning" icon={Clock} className="shrink-0">{formatAge(now - Date.parse(job.scheduled_time)).replace(" ago", "")} past</Chip> : showStatus ? <Chip tone={status.tone} className="shrink-0">{status.label}</Chip> : null}
        </div>
        <p className="line-clamp-2 text-[1rem] leading-snug">
          {job.pickup_name || "Pickup not set"}
          <ArrowRight className="mx-1 inline h-[1em] w-[1em] text-muted-foreground" aria-label="to" />
          {job.dropoff_name || "Drop-off not set"}
        </p>
        <p className="flex flex-wrap gap-x-3 truncate text-[0.95rem] text-muted-foreground">
          <span className={job.vehicle_name ? "" : "font-semibold text-warning"}>{job.vehicle_name || "No bus assigned"}</span>
          {job.driver_name && <span>{job.driver_name}</span>}
          {job.guests != null && <span>{job.guests} guest{job.guests === 1 ? "" : "s"}</span>}
          {job.flight_number && <span className="flex items-center gap-1"><Plane className="h-[1em] w-[1em]" aria-hidden="true" />{job.flight_number}</span>}
          {progressText(job) && <span className="text-foreground">{progressText(job)}</span>}
          {names && <span className="truncate">{names}</span>}
        </p>
      </div>
    </div>
  );
}

export function DispatchLayout({ feed, now }) {
  const cols = useMemo(() => dispatchColumns(feed?.jobs || [], now), [feed?.jobs, now]);
  const jobsDown = down(feed, "jobs");
  const exceptions = feed?.exceptions || [];
  return (
    <div className="grid h-full min-h-0 grid-rows-[minmax(0,1fr)_auto] gap-4">
      <div className="grid min-h-0 grid-cols-3 gap-4">
        <Panel title="Past time, not started" count={cols.pastTime.length} tone={cols.pastTime.length ? "warning" : undefined}>
          {jobsDown ? <Unavailable what="jobs" /> : <FitList items={cols.pastTime} render={(j) => <JobRow job={j} now={now} late />} empty="Nothing waiting past its time." />}
        </Panel>
        <Panel title="Under way" count={cols.underWay.length} tone={cols.underWay.length ? "live" : undefined}>
          {jobsDown ? <Unavailable what="jobs" /> : <FitList items={cols.underWay} render={(j) => <JobRow job={j} now={now} />} empty="No jobs under way." />}
        </Panel>
        <Panel title="Next up" count={cols.next.length}>
          {jobsDown ? <Unavailable what="jobs" /> : <FitList items={cols.next} render={(j) => <JobRow job={j} now={now} showStatus={false} />} empty="No more jobs today." />}
        </Panel>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-4">
        <Panel title="Exceptions today" count={exceptions.length} tone={exceptions.length ? "info" : undefined} className="max-h-[11rem]" compact>
          {down(feed, "exceptions") ? <Unavailable what="exceptions" /> : (
            <FitList
              items={exceptions}
              itemKey={(e) => `${e.kind}:${e.vehicle_id}:${e.at}`}
              gap="gap-1"
              empty="None recorded today."
              render={(e) => (
                <p className="flex items-center gap-3 truncate text-[1rem]">
                  <span className="font-display text-[1.2rem] font-bold tabular-nums">{clock(e.at)}</span>
                  <span className="font-semibold">{e.label}</span>
                  <span className="text-muted-foreground">{[e.vehicle_name, e.person].filter(Boolean).join(" · ")}</span>
                </p>
              )}
            />
          )}
        </Panel>
        <div className="flex min-w-[12rem] flex-col justify-center rounded-2xl border border-border bg-card px-5">
          <p className="font-display text-[2.6rem] font-bold leading-none tabular-nums">{cols.done}</p>
          <p className="mt-1 text-[0.95rem] font-semibold text-muted-foreground">Done today</p>
        </div>
      </div>
    </div>
  );
}

// Today's calendar: every job today in time order, the next one first in line.
export function CalendarLayout({ feed, now }) {
  const jobs = useMemo(() => [...(feed?.jobs || [])].sort((a, b) => String(a.scheduled_time || "").localeCompare(String(b.scheduled_time || ""))), [feed?.jobs]);
  return (
    <Panel title="Today" count={jobs.length}>
      {down(feed, "jobs") ? <Unavailable what="jobs" /> : (
        <FitList items={jobs} render={(j) => <JobRow job={j} now={now} late={j.past_time_not_started} />} empty="Nothing booked for today." />
      )}
    </Panel>
  );
}

// Booking requests waiting for an answer, soonest pickup first.
export function BookingsLayout({ feed }) {
  const rows = feed?.bookings || [];
  return (
    <Panel title="Waiting for an answer" count={rows.length} tone={rows.length ? "warning" : undefined}>
      {down(feed, "bookings") ? <Unavailable what="bookings" /> : (
        <FitList
          items={rows}
          render={(b) => (
            <div className="grid grid-cols-[6.4rem_minmax(0,1fr)] items-start gap-3 rounded-xl border border-border bg-background/40 px-3 py-2">
              <BoardTime iso={b.requested_time} />
              <div className="min-w-0">
                <p className="truncate text-[1.1rem] font-semibold">{b.kind}{b.name ? ` · ${b.name}` : ""}</p>
                <p className="line-clamp-2 text-[1rem] leading-snug">
                  {b.pickup_name || "Pickup not set"}
                  <ArrowRight className="mx-1 inline h-[1em] w-[1em] text-muted-foreground" aria-label="to" />
                  {b.dropoff_name || "Drop-off not set"}
                </p>
                <p className="flex flex-wrap gap-x-3 truncate text-[0.95rem] text-muted-foreground">
                  {b.company_name && <span>{b.company_name}</span>}
                  {b.guests != null && <span>{b.guests} guest{b.guests === 1 ? "" : "s"}</span>}
                  {b.flight_number && <span className="flex items-center gap-1"><Plane className="h-[1em] w-[1em]" aria-hidden="true" />{b.flight_number}</span>}
                </p>
              </div>
            </div>
          )}
          empty="No requests waiting."
        />
      )}
    </Panel>
  );
}

// Notes and the to-do list: big, plain, read from across the room.
export function NotesLayout({ feed }) {
  const rows = feed?.notes || [];
  return (
    <Panel title="Notes" count={rows.length}>
      {down(feed, "notes") ? <Unavailable what="notes" /> : (
        <FitList items={rows} render={(n) => <p className="rounded-xl border border-border bg-background/40 px-4 py-3 text-[1.5rem] font-semibold leading-snug">{n.text}</p>} empty="No notes." />
      )}
    </Panel>
  );
}

export function TodoLayout({ feed }) {
  const rows = [...(feed?.notes || [])].sort((a, b) => Number(a.done) - Number(b.done));
  const open = rows.filter((n) => !n.done).length;
  return (
    <Panel title="To-do" count={open} tone={open ? "warning" : undefined}>
      {down(feed, "notes") ? <Unavailable what="the list" /> : (
        <FitList
          items={rows}
          render={(n) => (
            <p className={cn("flex items-center gap-4 rounded-xl border border-border bg-background/40 px-4 py-3 text-[1.5rem] font-semibold leading-snug", n.done && "text-muted-foreground line-through")}>
              <span aria-hidden="true" className={cn("grid h-[1.6rem] w-[1.6rem] shrink-0 place-items-center rounded-md border-2 border-current text-[1.1rem]", n.done && "bg-muted")}>{n.done ? "✓" : ""}</span>
              <span className="min-w-0 break-words">{n.text}</span>
            </p>
          )}
          empty="Nothing to do."
        />
      )}
    </Panel>
  );
}

// Flights we are meeting or taking to the airport today, from the jobs
// dispatch entered (flight number and the landing or departure time).
export function FlightsLayout({ feed, now }) {
  const rows = useMemo(() => flightRows(feed?.jobs || []), [feed?.jobs]);
  return (
    <Panel title="Flights today" count={rows.length}>
      {down(feed, "jobs") ? <Unavailable what="jobs" /> : (
        <FitList
          items={rows}
          render={(j) => {
            const st = JOB_STATUS[j.status] || JOB_STATUS.scheduled;
            return (
              <div className="grid grid-cols-[7rem_minmax(0,1fr)_auto] items-center gap-4 rounded-xl border border-border bg-background/40 px-4 py-2.5">
                <div>
                  <p className="font-display text-[1.8rem] font-bold leading-none tabular-nums">{clock(j.at)}</p>
                  <p className="text-[0.95rem] text-muted-foreground">{j.arriving ? "Lands" : "Departs"}</p>
                </div>
                <div className="min-w-0">
                  <p className="flex items-center gap-2 truncate text-[1.4rem] font-bold"><Plane className="h-[1em] w-[1em]" aria-hidden="true" />{j.flight_number}{j.guests != null ? <span className="text-[1.05rem] font-medium text-muted-foreground">{j.guests} guest{j.guests === 1 ? "" : "s"}</span> : null}</p>
                  <p className="truncate text-[1.05rem] text-muted-foreground">{[j.kind, j.vehicle_name, j.driver_name].filter(Boolean).join(" · ") || "No bus assigned yet"}</p>
                </div>
                <Chip tone={j.past_time_not_started ? "warning" : st.tone}>{j.past_time_not_started ? "Past time" : st.label}</Chip>
              </div>
            );
          }}
          empty="No flights today."
        />
      )}
    </Panel>
  );
}

// Which driver has which bus, and what each is doing.
export function DriversLayout({ feed, now }) {
  const rows = useMemo(() => fleetRows(feed, now).filter((r) => r.inService), [feed, now]);
  return (
    <Panel title="Who drives which bus" count={rows.filter((r) => r.shiftOpen).length}>
      <FitList
        items={rows}
        render={(r) => (
          <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-background/40 px-4 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-[1.4rem] font-bold">{r.name}{r.plate ? <span className="ml-3 text-[1rem] font-medium text-muted-foreground">{r.plate}</span> : null}</p>
              <p className="truncate text-[1.1rem] text-muted-foreground">{r.job ? `${r.job.kind || "Job"}${r.job.to ? ` to ${r.job.to}` : ""}` : r.shiftOpen ? "Free" : "Not started"}</p>
            </div>
            <p className={cn("shrink-0 text-[1.4rem] font-semibold", r.driverName ? "" : "text-muted-foreground")}>{r.driverName || (r.shiftOpen ? "Driver on shift" : "No driver")}</p>
          </div>
        )}
        empty="No buses to show."
      />
    </Panel>
  );
}

// A big clock and the next three pickups.
export function ClockLayout({ feed, now }) {
  const next = useMemo(() => nextPickups(feed?.jobs || [], now, 3), [feed?.jobs, now]);
  const d = new Date(now);
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-4">
      <Panel title="Now">
        <div className="flex h-full flex-col items-center justify-center text-center">
          <p className="font-display text-[7rem] font-bold leading-none tabular-nums">{d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Grenada" })}</p>
          <p className="mt-3 text-[1.6rem] text-muted-foreground">{d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/Grenada" })}</p>
        </div>
      </Panel>
      <Panel title="Next pickups" count={next.length}>
        {down(feed, "jobs") ? <Unavailable what="jobs" /> : (
          <FitList
            items={next}
            render={(j) => (
              <div className="rounded-xl border border-border bg-background/40 px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="font-display text-[2rem] font-bold tabular-nums">{clock(j.scheduled_time)}</p>
                  <p className="text-[1.3rem] font-semibold text-primary">{untilText(j.scheduled_time, now)}</p>
                </div>
                <p className="truncate text-[1.3rem] font-semibold">{j.kind || "Pickup"}{j.pickup_name ? ` · ${j.pickup_name}` : ""}</p>
                <p className="truncate text-[1.05rem] text-muted-foreground">{[j.vehicle_name, j.driver_name].filter(Boolean).join(" · ") || "No bus assigned yet"}</p>
              </div>
            )}
            empty="No more pickups today."
          />
        )}
      </Panel>
    </div>
  );
}

// The day so far: what was done, what is late, what went wrong.
export function ReportLayout({ feed, now }) {
  const counts = useMemo(() => fleetCounts(feed, now), [feed, now]);
  const cols = useMemo(() => dispatchColumns(feed?.jobs || [], now), [feed?.jobs, now]);
  const exceptions = feed?.exceptions || [];
  const drivers = (feed?.shifts || []).length;
  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-4">
      <div className="grid grid-cols-5 gap-4">
        <Stat label="Jobs done" value={cols.done} tone="success" />
        <Stat label="Still to do" value={cols.next.length} />
        <Stat label="Past time" value={counts.pastTime} tone={counts.pastTime ? "warning" : undefined} />
        <Stat label="Drivers on shift" value={drivers} />
        <Stat label="Buses out of service" value={counts.outOfService} tone={counts.outOfService ? "warning" : undefined} />
      </div>
      <Panel title="Exceptions today" count={exceptions.length} tone={exceptions.length ? "info" : undefined}>
        <FitList
          items={exceptions}
          itemKey={(e) => `${e.kind}:${e.vehicle_id}:${e.at}`}
          empty="None recorded today."
          render={(e) => (
            <p className="flex items-center gap-3 truncate text-[1.2rem]">
              <span className="font-display text-[1.4rem] font-bold tabular-nums">{clock(e.at)}</span>
              <span className="font-semibold">{e.label}</span>
              <span className="text-muted-foreground">{[e.vehicle_name, e.person].filter(Boolean).join(" · ")}</span>
            </p>
          )}
        />
      </Panel>
    </div>
  );
}

// Who works today, shift by shift, from the staff schedule.
export function StaffLayout({ feed }) {
  const staff = feed?.staff;
  const shifts = staff?.shifts || [];
  const total = shifts.reduce((n, s) => n + s.count, 0);
  return (
    <Panel title={staff?.holiday ? `Staff on shift · ${staff.holiday}` : "Staff on shift today"} count={total}>
      <FitList
        items={shifts}
        render={(s) => (
          <div className="rounded-xl border border-border bg-background/40 px-4 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <p className="truncate text-[1.4rem] font-bold">{s.name}{s.workplace_name ? ` · ${s.workplace_name}` : ""}</p>
              <p className="shrink-0 font-display text-[1.6rem] font-bold tabular-nums">{s.count}</p>
            </div>
            <p className="flex flex-wrap gap-x-4 text-[1.05rem] text-muted-foreground">
              {s.pickup && <span>Pickup {s.pickup}</span>}
              {s.dropoff && <span>Drop-off {s.dropoff}</span>}
              {s.buses.length > 0 && <span>{s.buses.join(", ")}</span>}
            </p>
            {s.people.length > 0 && <p className="mt-1 line-clamp-2 text-[1.05rem]">{s.people.join(" · ")}</p>}
          </div>
        )}
        empty="Nobody is scheduled today."
      />
    </Panel>
  );
}

const SEVERITY_TONE = { critical: "danger", high: "warning", medium: "info", low: "neutral" };
const SEVERITY_LABEL = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };

export function MaintenanceLayout({ feed }) {
  const m = feed?.maintenance || { faults: [], due: [], failed_inspections: [], unavailable: [] };
  const row = (title, sub, chip) => (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/40 px-3 py-2">
      <div className="min-w-0">
        <p className="truncate text-[1.15rem] font-semibold">{title}</p>
        {sub && <p className="truncate text-[0.95rem] text-muted-foreground">{sub}</p>}
      </div>
      {chip}
    </div>
  );
  return (
    <div className="grid h-full min-h-0 grid-cols-2 grid-rows-2 gap-4">
      <Panel title="Open faults" count={m.faults.length} tone={m.faults.some((f) => ["critical", "high"].includes(f.severity)) ? "warning" : undefined}>
        {down(feed, "faults") ? <Unavailable what="faults" /> : (
          <FitList items={m.faults} empty="No open faults." render={(f) => row(f.title, [f.vehicle_name, f.repair_required ? "Repair required" : "", f.status === "in_progress" ? "Being worked on" : ""].filter(Boolean).join(" · "),
            <Chip tone={SEVERITY_TONE[f.severity] || "neutral"}>{SEVERITY_LABEL[f.severity] || "Fault"}</Chip>)} />
        )}
      </Panel>
      <Panel title="Service due" count={m.due.length} tone={m.due.some((s) => s.status === "overdue") ? "warning" : undefined}>
        {down(feed, "maintenance") ? <Unavailable what="service schedules" /> : (
          <FitList items={m.due} empty="No service due." render={(s) => row(s.service_type, [s.vehicle_name, s.last_service_date ? `Last done ${new Date(s.last_service_date).toLocaleDateString()}` : ""].filter(Boolean).join(" · "),
            <Chip tone={s.status === "overdue" ? "danger" : "warning"} icon={Wrench}>{s.status === "overdue" ? "Overdue" : "Due"}</Chip>)} />
        )}
      </Panel>
      <Panel title="Failed inspections, last 7 days" count={m.failed_inspections.length} tone={m.failed_inspections.length ? "warning" : undefined}>
        {down(feed, "inspections") ? <Unavailable what="inspections" /> : (
          <FitList items={m.failed_inspections} empty="No failed inspections this week." render={(i) => row(i.vehicle_name || "Bus", `${new Date(i.date).toLocaleDateString()}${i.needs_service ? " · Needs service" : ""}`,
            <Chip tone="warning" icon={ClipboardX}>Failed</Chip>)} />
        )}
      </Panel>
      <Panel title="Out of service" count={m.unavailable.length}>
        {down(feed, "vehicles") ? <Unavailable what="buses" /> : (
          <FitList items={m.unavailable} empty="Every bus is in service." render={(v) => row(v.name, "", <Chip tone="neutral" icon={CircleSlash}>Out of service</Chip>)} />
        )}
      </Panel>
    </div>
  );
}

// Today's pickups, next first: jobs and the staff schedule's shift pickups,
// with a countdown. A big "Next" card, then the rest as a list.
export function PickupsLayout({ feed, now }) {
  const rows = useMemo(() => (feed?.pickups || []).filter((p) => p.status !== "completed"), [feed?.pickups]);
  const upcoming = rows.filter((p) => Date.parse(p.at) >= now - 60_000 || ["on_the_way", "arrived"].includes(p.status));
  const [next, ...rest] = upcoming.length ? upcoming : rows;
  if (down(feed, "jobs") && !rows.length) return <Unavailable what="pickups" />;
  if (!next) {
    return (
      <Panel title="Today's pickups">
        <div className="flex h-full items-center justify-center text-[1.8rem] text-muted-foreground">No more pickups today.</div>
      </Panel>
    );
  }
  const line = (p) => [p.bus || (p.kind === "job" ? "No bus assigned" : ""), p.driver, p.guests != null ? `${p.guests} ${p.kind === "shift" ? (p.guests === 1 ? "person" : "people") : p.guests === 1 ? "guest" : "guests"}` : ""].filter(Boolean).join(" · ");
  const statusChip = (p) => {
    if (p.late) return <Chip tone="warning" icon={Clock} className="shrink-0">Late</Chip>;
    if (p.status === "on_the_way") return <Chip tone="info" className="shrink-0">On the way</Chip>;
    if (p.status === "arrived") return <Chip tone="success" className="shrink-0">Arrived</Chip>;
    return null;
  };
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-4">
      <Panel title="Next pickup">
        <div className="flex h-full flex-col justify-center gap-3">
          <p className="font-display text-[5.5rem] font-bold leading-none tabular-nums">{clock(next.at)}</p>
          <p className="text-[2.2rem] font-bold text-primary">{untilText(next.at, now)}</p>
          <p className="text-[2rem] font-semibold leading-tight">{next.title}</p>
          {next.detail && <p className="text-[1.5rem] text-muted-foreground">{next.detail}</p>}
          <p className="text-[1.4rem]">{line(next)}</p>
          {statusChip(next) && <div className="flex">{statusChip(next)}</div>}
        </div>
      </Panel>
      <Panel title="Then" count={rest.length}>
        <FitList
          items={rest}
          render={(p) => (
            <div className={cn("grid grid-cols-[6.4rem_minmax(0,1fr)] items-start gap-3 rounded-xl border px-3 py-2", p.late ? "border-warning/40 bg-warning/5" : "border-border bg-background/40")}>
              <BoardTime iso={p.at} />
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-[1.2rem] font-semibold">{p.title}{p.detail ? ` · ${p.detail}` : ""}</p>
                  {statusChip(p) || <span className="shrink-0 text-[1.05rem] font-semibold text-primary">{untilText(p.at, now)}</span>}
                </div>
                <p className="truncate text-[1rem] text-muted-foreground">{line(p)}</p>
              </div>
            </div>
          )}
          empty="Nothing else today."
        />
      </Panel>
    </div>
  );
}

// ------------------------------------------------------------ office tools
const DAY_FMT = (date, opts) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
const STATUS_TEXT = { in: "In", late: "Not in yet", expected: "Expected", finished: "Finished" };
const STATUS_TONE = { in: "success", late: "warning", expected: "neutral", finished: "neutral" };

// The morning briefing: the day at a glance, big.
export function BriefingLayout({ feed, now }) {
  const b = feed?.briefing;
  if (!b) return <Unavailable what="the briefing" />;
  const d = new Date(now);
  const drivers = b.drivers;
  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_auto_minmax(0,1fr)] gap-4">
      <div className="flex items-end justify-between gap-6">
        <div>
          <p className="text-[1.4rem] font-semibold text-primary">Good {d.getHours() < 12 ? "morning" : d.getHours() < 17 ? "afternoon" : "evening"}</p>
          <p className="font-display text-[3.6rem] font-bold leading-none">{d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/Grenada" })}</p>
        </div>
        {b.first_pickup && (
          <div className="text-right">
            <p className="text-[1.1rem] text-muted-foreground">First pickup</p>
            <p className="font-display text-[2.6rem] font-bold leading-none tabular-nums">{clock(b.first_pickup.at)}</p>
            <p className="text-[1.2rem]">{[b.first_pickup.title, b.first_pickup.bus].filter(Boolean).join(" · ")}</p>
          </div>
        )}
      </div>
      <div className="grid grid-cols-5 gap-4">
        <Stat label="Jobs today" value={b.jobs_today} />
        <Stat label="Guests" value={b.guests_today} />
        <Stat label="Buses working" value={b.buses_working} />
        <Stat label="Drivers in" value={drivers ? `${drivers.in}` : "–"} tone={drivers?.late ? "warning" : undefined} />
        <Stat label="Open to-dos" value={b.open_todos} />
      </div>
      <div className="grid min-h-0 grid-cols-2 gap-4">
        <Panel title="Needs attention">
          <ul className="space-y-3 text-[1.35rem]">
            {drivers?.late > 0 && <li className="flex items-center gap-3 font-semibold text-warning"><Users className="h-6 w-6" aria-hidden="true" />{drivers.late} driver{drivers.late === 1 ? "" : "s"} not in yet for a job soon</li>}
            {(b.alerts?.late || []).length > 0 && <li className="flex items-center gap-3 font-semibold text-warning"><Clock className="h-6 w-6" aria-hidden="true" />{b.alerts.late.length} bus{b.alerts.late.length === 1 ? "" : "es"} late for a pickup</li>}
            {b.alerts?.buses_out_count > 0 && <li className="flex items-center gap-3"><CircleSlash className="h-6 w-6 text-muted-foreground" aria-hidden="true" />{b.alerts.buses_out.join(", ")} out of service</li>}
            {b.services_overdue > 0 && <li className="flex items-center gap-3"><Wrench className="h-6 w-6 text-muted-foreground" aria-hidden="true" />{b.services_overdue} service{b.services_overdue === 1 ? "" : "s"} overdue</li>}
            {b.documents_soon > 0 && <li className="flex items-center gap-3"><ClipboardX className="h-6 w-6 text-muted-foreground" aria-hidden="true" />{b.documents_soon} driver document{b.documents_soon === 1 ? "" : "s"} expiring this week</li>}
            {b.alerts?.bookings_waiting > 0 && <li className="flex items-center gap-3"><ArrowRight className="h-6 w-6 text-muted-foreground" aria-hidden="true" />{b.alerts.bookings_waiting} booking request{b.alerts.bookings_waiting === 1 ? "" : "s"} waiting</li>}
            {!drivers?.late && !(b.alerts?.late || []).length && !b.alerts?.buses_out_count && !b.services_overdue && !b.documents_soon && !b.alerts?.bookings_waiting && <li className="text-muted-foreground">Nothing waiting. Have a good day.</li>}
          </ul>
        </Panel>
        <Panel title="Today">
          {b.today.length ? (
            <ul className="space-y-3 text-[1.6rem] font-semibold">
              {b.today.map((x) => <li key={x.text} className="flex items-center gap-3">{x.kind === "holiday" ? <CalendarHeart className="h-7 w-7 text-primary" aria-hidden="true" /> : <Cake className="h-7 w-7 text-primary" aria-hidden="true" />}{x.text}</li>)}
            </ul>
          ) : <p className="text-[1.3rem] text-muted-foreground">No birthdays or notices today.</p>}
        </Panel>
      </div>
    </div>
  );
}

// Driver check-ins: who's in, who isn't yet, who's finished.
export function CheckinsLayout({ feed, now }) {
  const c = feed?.checkins;
  if (!c) return down(feed, "drivers") ? <Unavailable what="drivers" /> : null;
  const line = (r) => {
    if (r.status === "in") return `In since ${clock(r.since)}${r.bus ? ` · ${r.bus}` : ""}`;
    if (r.status === "finished") return `Finished at ${clock(r.since)}`;
    return `First job ${clock(r.next_job_at)} (${untilText(r.next_job_at, now).toLowerCase()})${r.bus ? ` · ${r.bus}` : ""}`;
  };
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-4">
      <Panel title="Drivers today" count={c.drivers.length}>
        <FitList
          items={c.drivers}
          empty="No drivers have jobs or shifts today."
          render={(r) => (
            <div className={cn("flex items-center justify-between gap-4 rounded-xl border px-4 py-2.5", r.status === "late" ? "border-warning/50 bg-warning/10" : "border-border bg-background/40")}>
              <div className="min-w-0">
                <p className="truncate text-[1.45rem] font-bold">{r.name}</p>
                <p className="truncate text-[1.1rem] text-muted-foreground">{line(r)}</p>
              </div>
              <Chip tone={STATUS_TONE[r.status]} className="shrink-0">{STATUS_TEXT[r.status]}</Chip>
            </div>
          )}
        />
      </Panel>
      <div className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-4">
        <div className="grid grid-cols-2 gap-4">
          <Stat label="In" value={c.counts.in} tone="success" />
          <Stat label="Not in yet" value={c.counts.late} tone={c.counts.late ? "warning" : undefined} />
          <Stat label="Expected later" value={c.counts.expected} />
          <Stat label="Finished" value={c.counts.finished} />
        </div>
        <Panel title="Buses with no driver" count={c.buses_without_driver_count}>
          <p className="text-[1.5rem] font-semibold leading-relaxed">{c.buses_without_driver.join(", ") || "Every working bus has a driver."}</p>
        </Panel>
      </div>
    </div>
  );
}

// The next 7 days, a column each.
export function WeekLayout({ feed }) {
  const w = feed?.week;
  if (!w) return down(feed, "week") ? <Unavailable what="the week" /> : null;
  return (
    <div className="grid h-full min-h-0 grid-rows-[minmax(0,1fr)_auto] gap-4">
      <div className="grid min-h-0 grid-cols-7 gap-3">
        {w.days.map((day, i) => (
          <section key={day.date} aria-label={DAY_FMT(day.date, { weekday: "long" })} className={cn("flex min-h-0 flex-col rounded-2xl border p-3", i === 0 ? "border-primary bg-primary/5" : "border-border bg-card")}>
            <p className="text-[1.15rem] font-bold">{i === 0 ? "Today" : DAY_FMT(day.date, { weekday: "short" })}</p>
            <p className="text-[0.95rem] text-muted-foreground">{DAY_FMT(day.date, { month: "short", day: "numeric" })}</p>
            <p className="mt-2 font-display text-[2.6rem] font-bold leading-none tabular-nums">{day.jobs}</p>
            <p className="text-[0.95rem] text-muted-foreground">{day.jobs === 1 ? "job" : "jobs"}{day.guests ? ` · ${day.guests} guests` : ""}</p>
            <ul className="mt-2 min-h-0 space-y-1 overflow-hidden text-[0.95rem]">
              {day.dates.map((x) => <li key={x.text} className="font-semibold text-primary">{x.text}</li>)}
              {day.first.map((j) => <li key={j.id} className="truncate"><span className="font-semibold tabular-nums">{clock(j.at)}</span> {j.title}</li>)}
              {day.jobs > day.first.length && <li className="text-muted-foreground">+{day.jobs - day.first.length} more</li>}
            </ul>
          </section>
        ))}
      </div>
      {(w.services.length > 0 || w.documents.length > 0) && (
        <div className="flex flex-wrap gap-2 text-[1.05rem]">
          {w.services.slice(0, 4).map((x) => <Chip key={x.id} tone={x.status === "overdue" ? "warning" : "neutral"} icon={Wrench}>{[x.vehicle_name, x.service_type].filter(Boolean).join(": ")}</Chip>)}
          {w.documents.slice(0, 4).map((x) => <Chip key={x.id} tone={x.expired ? "danger" : "warning"} icon={ClipboardX}>{x.who}: {x.what} {x.expired ? "expired" : `expires ${DAY_FMT(x.date, { weekday: "short" })}`}</Chip>)}
        </div>
      )}
    </div>
  );
}

// This month so far.
export function ScoreboardLayout({ feed }) {
  const s = feed?.scoreboard;
  if (!s) return down(feed, "month") ? <Unavailable what="this month's jobs" /> : null;
  const month = new Date(`${s.month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
  const board = (title, rows) => (
    <Panel title={title}>
      {rows.length ? (
        <ol className="space-y-2">
          {rows.map((r, i) => (
            <li key={r.name} className="flex items-center justify-between gap-3 text-[1.5rem]">
              <span className="flex min-w-0 items-center gap-3"><span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full font-bold", i === 0 ? "bg-primary text-primary-foreground" : "bg-muted")}>{i === 0 ? <Trophy className="h-5 w-5" aria-hidden="true" /> : i + 1}</span><span className="truncate font-semibold">{r.name}</span></span>
              <span className="shrink-0 tabular-nums text-muted-foreground">{r.jobs} {r.jobs === 1 ? "job" : "jobs"}</span>
            </li>
          ))}
        </ol>
      ) : <p className="text-[1.2rem] text-muted-foreground">No jobs done yet this month.</p>}
    </Panel>
  );
  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-4">
      <div className="grid grid-cols-4 gap-4">
        <Stat label={`Jobs done in ${month}`} value={s.jobs_done} tone="success" />
        <Stat label="Guests carried" value={s.guests} />
        <Stat label={s.on_time_of ? `On time (of ${s.on_time_of} timed)` : "On time"} value={s.on_time_pct === null ? "–" : `${s.on_time_pct}%`} tone={s.on_time_pct !== null && s.on_time_pct < 80 ? "warning" : undefined} />
        <Stat label="Cancelled" value={s.jobs_cancelled} />
      </div>
      <div className={cn("grid min-h-0 gap-4", s.top_drivers.length ? "grid-cols-2" : "grid-cols-1")}>
        {s.top_drivers.length > 0 && board("Most jobs: drivers", s.top_drivers)}
        {board("Busiest buses", s.top_buses)}
      </div>
    </div>
  );
}

// Birthdays, notices and holidays coming up, and the office notes.
export function NoticesLayout({ feed, now }) {
  const dates = feed?.dates || [];
  const today = new Date(now - 4 * 3_600_000).toISOString().slice(0, 10);
  const todays = dates.filter((x) => x.date === today);
  const later = dates.filter((x) => x.date !== today);
  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-4">
      <Panel title="Today">
        {todays.length ? (
          <div className="flex h-full flex-col justify-center gap-5">
            {todays.map((x) => (
              <p key={x.id} className="flex items-center gap-4 font-display text-[3rem] font-bold leading-tight">
                {x.kind === "holiday" ? <CalendarHeart className="h-14 w-14 shrink-0 text-primary" aria-hidden="true" /> : <Cake className="h-14 w-14 shrink-0 text-primary" aria-hidden="true" />}{x.text}
              </p>
            ))}
          </div>
        ) : <div className="flex h-full items-center justify-center text-[1.6rem] text-muted-foreground">Nothing special today.</div>}
      </Panel>
      <Panel title="Coming up" count={later.length}>
        <FitList
          items={later}
          empty="Nothing in the next 30 days. Add birthdays and notices on the iPad."
          render={(x) => (
            <div className="flex items-center gap-4 rounded-xl border border-border bg-background/40 px-4 py-2.5">
              <div className="w-[6.5rem] shrink-0">
                <p className="text-[1rem] font-semibold text-muted-foreground">{DAY_FMT(x.date, { weekday: "short" })}</p>
                <p className="font-display text-[1.6rem] font-bold leading-none">{DAY_FMT(x.date, { month: "short", day: "numeric" })}</p>
              </div>
              <p className="min-w-0 flex-1 truncate text-[1.4rem] font-semibold">{x.text}</p>
              {x.kind === "holiday" ? <Chip tone="info" className="shrink-0">Holiday</Chip> : x.yearly ? <Chip className="shrink-0" icon={Cake}>Every year</Chip> : null}
            </div>
          )}
        />
      </Panel>
    </div>
  );
}

// Driver documents expiring and bus services due.
// Who is off today and who is off or swapping in the next 7 days.
export function TimeOffLayout({ feed }) {
  const t = feed?.timeoff;
  if (!t) return down(feed, "timeoff") ? <Unavailable what="time off" /> : null;
  const span = (r) => (r.until && r.until !== r.from ? `${DAY_FMT(r.from, { weekday: "short", month: "short", day: "numeric" })} to ${DAY_FMT(r.until, { weekday: "short", month: "short", day: "numeric" })}` : DAY_FMT(r.from, { weekday: "long", month: "short", day: "numeric" }));
  const row = (r, today) => (
    <div className={cn("flex items-center justify-between gap-4 rounded-xl border px-4 py-2.5", today ? "border-primary/50 bg-primary/5" : "border-border bg-background/40")}>
      <div className="min-w-0">
        <p className="truncate text-[1.35rem] font-bold">{r.who}{r.kind === "swap" && r.with ? <span className="ml-3 text-[1.1rem] font-medium text-muted-foreground">swapping with {r.with}</span> : null}</p>
        <p className="truncate text-[1.1rem] text-muted-foreground">{today ? (r.until !== r.from ? `Back after ${DAY_FMT(r.until, { weekday: "long" })}` : "Today only") : span(r)}</p>
      </div>
      <Chip tone={r.kind === "swap" ? "info" : "neutral"} className="shrink-0">{r.kind === "swap" ? "Swap" : "Day off"}</Chip>
    </div>
  );
  return (
    <div className="grid h-full min-h-0 grid-cols-2 gap-4">
      <Panel title="Off today" count={t.today.length} tone={t.today.length ? "info" : undefined}>
        <FitList items={t.today} empty="Nobody is off today." render={(r) => row(r, true)} />
      </Panel>
      <Panel title={`Coming up, next ${t.days} days`} count={t.upcoming.length}>
        <FitList items={t.upcoming} empty="No time off or swaps coming up." render={(r) => row(r, false)} />
      </Panel>
    </div>
  );
}

export function ExpiryLayout({ feed }) {
  const e = feed?.expiry;
  if (!e) return down(feed, "documents") ? <Unavailable what="documents" /> : null;
  return (
    <div className="grid h-full min-h-0 grid-cols-2 gap-4">
      <Panel title="Driver documents, next 30 days" count={e.documents.length} tone={e.documents_expired ? "danger" : undefined}>
        <FitList
          items={e.documents}
          empty="Nothing expiring in the next 30 days."
          render={(x) => (
            <div className={cn("flex items-center justify-between gap-4 rounded-xl border px-4 py-2.5", x.expired ? "border-danger/50 bg-danger/10" : x.days <= 7 ? "border-warning/50 bg-warning/10" : "border-border bg-background/40")}>
              <div className="min-w-0">
                <p className="truncate text-[1.35rem] font-bold">{x.who}</p>
                <p className="truncate text-[1.1rem] text-muted-foreground">{x.what}</p>
              </div>
              <p className={cn("shrink-0 text-right text-[1.2rem] font-semibold", x.expired ? "text-danger" : x.days <= 7 ? "text-warning" : "")}>
                {x.expired ? `Expired ${DAY_FMT(x.date, { month: "short", day: "numeric" })}` : x.days === 0 ? "Expires today" : `${x.days} day${x.days === 1 ? "" : "s"} left`}
              </p>
            </div>
          )}
        />
      </Panel>
      <Panel title="Bus services due" count={e.services.length} tone={e.services_overdue ? "warning" : undefined}>
        <FitList
          items={e.services}
          empty="No services due."
          render={(x) => (
            <div className={cn("flex items-center justify-between gap-4 rounded-xl border px-4 py-2.5", x.status === "overdue" ? "border-warning/50 bg-warning/10" : "border-border bg-background/40")}>
              <p className="min-w-0 truncate text-[1.35rem] font-bold">{x.vehicle_name || "A bus"}<span className="ml-3 text-[1.1rem] font-medium text-muted-foreground">{x.service_type}</span></p>
              <Chip tone={x.status === "overdue" ? "warning" : "neutral"} className="shrink-0">{x.status === "overdue" ? "Overdue" : "Due"}</Chip>
            </div>
          )}
        />
      </Panel>
    </div>
  );
}

// Fuel and mileage per bus, last 30 days.
export function FuelLayout({ feed }) {
  const f = feed?.fuel;
  if (!f) return down(feed, "fuel") ? <Unavailable what="fuel" /> : null;
  const money = (n) => `$${Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-4">
      <div className="grid grid-cols-3 gap-4">
        <Stat label={`Litres, last ${f.days} days`} value={Math.round(f.total_litres).toLocaleString("en-US")} />
        <Stat label="Spent on fuel (XCD)" value={money(f.total_cost)} />
        <Stat label="Fleet average per 100 km" value={f.average_per_100km === null ? "–" : `${f.average_per_100km} L`} />
      </div>
      <Panel title="By bus" count={f.buses.length}>
        <FitList
          items={f.buses}
          empty="No buses."
          render={(b) => (
            <div className={cn("grid grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))] items-center gap-3 rounded-xl border px-4 py-2", b.high ? "border-warning/50 bg-warning/10" : "border-border bg-background/40")}>
              <p className="flex min-w-0 items-center gap-2 truncate text-[1.35rem] font-bold"><Fuel className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />{b.name}</p>
              <p className="text-[1.2rem] tabular-nums">{b.fills ? `${b.litres} L` : "No fills"}</p>
              <p className="text-[1.2rem] tabular-nums">{b.fills ? money(b.cost) : ""}</p>
              <p className="text-[1.2rem] tabular-nums">{b.km !== null ? `${b.km.toLocaleString("en-US")} km` : b.odometer !== null ? `${Math.round(b.odometer).toLocaleString("en-US")} km on clock` : ""}</p>
              <p className={cn("text-[1.2rem] font-semibold tabular-nums", b.high && "text-warning")}>{b.per_100km !== null ? `${b.per_100km} L/100 km${b.high ? " · high" : ""}` : ""}</p>
            </div>
          )}
        />
      </Panel>
    </div>
  );
}

// Workshop parts at or under their minimum, empty ones first.
export function StockLayout({ feed }) {
  const s = feed?.stock;
  if (!s) return down(feed, "stock") ? <Unavailable what="workshop stock" /> : null;
  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-4">
      <div className="grid grid-cols-3 gap-4">
        <Stat label="Running low" value={s.low} />
        <Stat label="Out of stock" value={s.out} />
        <Stat label="Parts with a minimum set" value={s.tracked} />
      </div>
      <Panel title="Parts to reorder" count={s.low} tone={s.out ? "warning" : undefined}>
        <FitList
          items={s.items}
          empty={s.tracked ? "Nothing is running low." : "No part has a minimum set yet."}
          render={(p) => (
            <div className={cn("grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-3 rounded-xl border px-4 py-2", p.out ? "border-destructive/50 bg-destructive/10" : "border-warning/50 bg-warning/10")}>
              <p className="flex min-w-0 items-center gap-2 truncate text-[1.35rem] font-bold"><Package className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />{p.name}</p>
              <p className={cn("text-[1.3rem] font-semibold tabular-nums", p.out && "text-destructive")}>{p.out ? "Out" : `${p.qty} left`}<span className="ml-2 text-[1rem] font-normal text-muted-foreground">min {p.min}</span></p>
              <p className="truncate text-[1.1rem] text-muted-foreground">{p.bin}</p>
              <p className="truncate text-[1.1rem] text-muted-foreground">{p.supplier}</p>
            </div>
          )}
        />
      </Panel>
    </div>
  );
}
