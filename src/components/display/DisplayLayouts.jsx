import React, { Suspense, lazy, useMemo } from "react";
import { ArrowRight, BatteryLow, CircleSlash, ClipboardX, Clock, MapPinOff, Plane, Radio, TabletSmartphone, TriangleAlert, Users, Wrench } from "lucide-react";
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
