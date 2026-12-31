import React, { useEffect, useState } from "react";
import { ArrowUpRight, Briefcase, CalendarClock, ChevronRight, CircleCheck, Link2, Siren, TriangleAlert } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { cn } from "@/lib/utils";
import { clockText, minutesNow } from "../../../base44/shared/staffSchedule.ts";

// A card with its title and, top right, a small arrow to the full page.
export function Panel({ title, go, goLabel, children, className, extra }) {
  return (
    <section className={cn("tt-admin-card flex min-w-0 flex-col rounded-2xl border border-border bg-card", className)} aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 pb-2 pt-4">
        <h2 className="text-title-sm font-semibold">{title}</h2>
        <span className="flex min-w-0 max-w-full items-center gap-2">{extra}{go && <button type="button" onClick={go} aria-label={goLabel} title={goLabel} className="tt-admin-card-go"><ArrowUpRight className="h-4 w-4" aria-hidden="true" /></button>}</span>
      </div>
      {children}
    </section>
  );
}

// The admin pages an office can pin as quick links (shared/dashboardLayout.ts).
export const LINK_LABELS = {
  fleet: "Live fleet", trips: "Jobs", "staff-schedule": "Staff schedule", messaging: "Messaging", vehicles: "Vehicles", drivers: "Drivers",
  directory: "Passengers", "route-planner": "Route planner", "plan-pickups": "Plan pickups", kiosks: "Kiosk tablets", health: "Fleet health",
  faults: "Faults", schedule: "Maintenance schedule", "incident-reports": "Incident reports", shifts: "Driver shifts", companies: "Companies",
  support: "Passenger support", "master-report": "Master report",
};

const Empty = ({ children }) => <p className="flex items-center gap-2 px-5 pb-5 pt-1 text-body-sm text-muted-foreground"><CircleCheck className="h-5 w-5 text-success" aria-hidden="true" />{children}</p>;

// Today's runs on every bus, from Admin → Staff schedule.
export function TodayRunsPanel({ onNavigate, scope = "all" }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let live = true;
    base44.functions.invoke("staffSchedule", { action: "today_runs", ...(scope !== "all" ? { company_id: scope } : {}) })
      .then(({ data: r }) => { if (live) setData(r || { buses: [] }); })
      .catch(() => { if (live) setError(true); });
    return () => { live = false; };
  }, [scope]);
  const minute = minutesNow();
  return (
    <Panel title="Today's staff runs" go={() => onNavigate("staff-schedule")} goLabel="Open staff schedule">
      {error ? <p className="px-5 pb-5 text-body-sm text-warning" role="status">Couldn't load today's runs.</p>
        : !data ? <p className="px-5 pb-5 text-body-sm text-muted-foreground" role="status">Loading…</p>
        : !data.buses.length ? <Empty>No staff runs today.</Empty>
        : <ul className="divide-y px-5 pb-3">{data.buses.map((b) => {
          const next = b.runs.find((r) => r.depart != null && r.depart + 5 >= minute);
          return <li key={b.bus_id} className="py-2">
            <p className="flex items-center justify-between gap-2 font-semibold"><span className="truncate">{b.bus_name}</span><span className="shrink-0 text-caption text-muted-foreground">{b.runs.length} run{b.runs.length === 1 ? "" : "s"}</span></p>
            <p className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm tabular-nums">{b.runs.map((r) => {
              const done = r.depart != null && r.depart + 5 < minute;
              return <span key={r.id} className={cn(done && "text-muted-foreground line-through", r === next && "font-semibold text-primary")}>{clockText(r.depart)} {r.direction === "to_home" ? "drop-off" : "pickup"} · {r.riders}{b.seats && r.riders >= b.seats ? <strong className="text-danger">{r.riders > b.seats ? " · over" : " · full"}</strong> : null}</span>;
            })}</p>
          </li>;
        })}</ul>}
    </Panel>
  );
}

const when = (iso) => {
  const d = new Date(iso);
  const today = d.toDateString() === new Date().toDateString();
  return (today ? "Today" : d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })) + ", " + d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};

// The next jobs (Jobs page), soonest first.
export function UpcomingJobsPanel({ trips = [], onNavigate }) {
  const now = Date.now();
  const upcoming = trips.filter((t) => ["scheduled", "on_the_way", "arrived"].includes(t.status) && t.scheduled_time && Date.parse(t.scheduled_time) > now - 6 * 3600_000)
    .sort((a, b) => Date.parse(a.scheduled_time) - Date.parse(b.scheduled_time)).slice(0, 5);
  return (
    <Panel title="Upcoming jobs" go={() => onNavigate("trips")} goLabel="Open jobs">
      {!upcoming.length ? <Empty>No jobs coming up.</Empty>
        : <ul className="divide-y px-5 pb-3">{upcoming.map((t) => (
          <li key={t.id}><button type="button" onClick={() => onNavigate("trips")} className="flex w-full items-center gap-3 py-2 text-left">
            <Briefcase className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{t.pickup_name || "Pickup"} → {t.dropoff_name || "Drop-off"}</span>
              <span className="block truncate text-caption text-muted-foreground">{when(t.scheduled_time)}{t.vehicle_name ? ` · ${t.vehicle_name}` : " · No bus yet"}{t.passenger_name ? ` · ${t.passenger_name}` : ""}</span></span>
            {t.status !== "scheduled" && <span className="shrink-0 text-caption font-semibold text-primary">{t.status === "arrived" ? "Arrived" : "On the way"}</span>}
          </button></li>))}</ul>}
    </Panel>
  );
}

// SOS and problems drivers reported in the last 7 days.
export function IncidentsPanel({ onNavigate, belongs = () => true }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let live = true;
    base44.entities.Incident.list("-occurred_at", 30).then((r) => { if (live) setRows(Array.isArray(r) ? r : []); }).catch(() => { if (live) setRows([]); });
    return () => { live = false; };
  }, []);
  const weekAgo = Date.now() - 7 * 86400_000;
  const shown = (rows || []).filter((i) => belongs(i) && Date.parse(i.occurred_at || i.created_date) > weekAgo && i.type !== "speeding").slice(0, 5);
  return (
    <Panel title="SOS and problems" go={() => onNavigate("incident-reports")} goLabel="Open incident reports">
      {rows === null ? <p className="px-5 pb-5 text-body-sm text-muted-foreground" role="status">Loading…</p>
        : !shown.length ? <Empty>No SOS or problems this week.</Empty>
        : <ul className="divide-y px-5 pb-3">{shown.map((i) => {
          const sos = i.type === "emergency";
          const Icon = sos ? Siren : TriangleAlert;
          return <li key={i.id}><button type="button" onClick={() => onNavigate("incident-reports")} className="flex w-full items-center gap-3 py-2 text-left">
            <Icon className={cn("h-4 w-4 shrink-0", sos ? "text-danger" : "text-warning")} aria-hidden="true" />
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{[i.vehicle_name, sos ? "SOS" : i.type].filter(Boolean).join(" · ")}</span>
              <span className="block truncate text-caption text-muted-foreground">{when(i.occurred_at || i.created_date)}{i.driver_name ? ` · ${i.driver_name}` : ""}{i.details ? ` · ${i.details}` : ""}</span></span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </button></li>;
        })}</ul>}
    </Panel>
  );
}

// The pages this office opens most, one tap away.
export function QuickLinksPanel({ links = [], onNavigate }) {
  return (
    <Panel title="Quick links">
      <div className="grid grid-cols-2 gap-2 px-5 pb-5">
        {links.map((id) => <button key={id} type="button" onClick={() => onNavigate(id)} className="flex min-h-[48px] items-center gap-2 rounded-xl border border-border px-3 text-left text-body-sm font-semibold hover:bg-accent">
          <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="truncate">{LINK_LABELS[id] || id}</span></button>)}
        {!links.length && <p className="col-span-2 text-body-sm text-muted-foreground">Pick links in Customise.</p>}
      </div>
    </Panel>
  );
}

export const SECTION_ICONS = { runs: CalendarClock, jobs: Briefcase, incidents: Siren, links: Link2 };
