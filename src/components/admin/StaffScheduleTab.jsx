import React, { useCallback, useEffect, useMemo, useState } from "react";
import { BarChart3, BellRing, LayoutList, Bus, CalendarDays, CalendarPlus, Clock, Gauge, Printer, X, Minus, Pencil, Plus, Search, Trash2, TriangleAlert, Users } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { confirmAction } from "@/components/ConfirmHost";
import BusLoader from "@/components/BusLoader";
import { EmptyState, PageIntro, Panel, Segmented, StatusChip } from "@/components/admin/kit";
import { clockText, DAY_TYPES, scheduleToday } from "../../../base44/shared/staffSchedule.ts";
import HotelMonthReport from "@/components/admin/HotelMonthReport";
import StaffHomeLayout from "@/components/admin/StaffHomeLayout";

import RefreshButton from "@/components/RefreshButton";
// Admin → Routes → Staff schedule: shifts with their pickup and drop-off runs
// (stop times worked out from the route's learned speed, each adjustable),
// which shift each staff member works on each weekday, and holidays.
// Server: staffSchedule (shared/staffSchedule.ts has the rules).

const DAY_LABEL = { weekday: "Mon–Sat", holiday: "Sundays & holidays" };
const DIR_LABEL = { to_work: "Pickup run", to_home: "Drop-off run" };
// Monday first, as a work week reads. Keys are JS weekdays (0 = Sunday).
const WEEK = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"]];
const minutesText = (m) => (m == null ? "—" : clockText(m));
const errorText = (e, fallback) => e?.response?.data?.error || e?.message || fallback;
const selectClass = "h-10 w-full min-w-0 rounded-lg border border-input bg-background px-2 text-body-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export default function StaffScheduleTab({ companyId: fixedCompanyId = "" }) {
  const { toast } = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [companyId, setCompanyId] = useState(fixedCompanyId);
  const [view, setView] = useState("shifts");
  const [editing, setEditing] = useState(null); // shift being edited, {} for new
  const [printing, setPrinting] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [homeLayout, setHomeLayout] = useState(false);

  const call = useCallback(async (body) => {
    const { data: r } = await base44.functions.invoke("staffSchedule", { ...(companyId ? { company_id: companyId } : {}), ...body });
    if (r?.error) throw new Error(r.error);
    return r;
  }, [companyId]);
  const load = useCallback(async () => {
    setError("");
    try {
      const r = await call({ action: "load" });
      setData((prev) => ({ ...r, companies: r.companies || prev?.companies || [] }));
      if (!companyId && r.company?.id) setCompanyId(r.company.id);
    } catch (e) { setError(errorText(e, "Couldn't load the schedule")); }
  }, [call, companyId]);
  useEffect(() => { load(); }, [load]);

  const apply = (r) => setData((prev) => ({ ...prev, ...r, companies: prev?.companies || r.companies || [] }));
  const saveShift = async (shift) => { apply(await call({ action: "save_shift", shift })); toast({ title: "Shift saved" }); };
  const deleteShift = async (shift) => {
    if (!(await confirmAction({ title: `Delete ${shift.name}?`, description: "Its runs leave the driver tablets, and staff on it go back to no shift on those days.", confirmLabel: "Delete shift", destructive: true }))) return;
    try { apply(await call({ action: "delete_shift", id: shift.id })); toast({ title: "Shift deleted" }); }
    catch (e) { toast({ title: errorText(e, "Couldn't delete the shift"), variant: "destructive" }); }
  };

  if (error) return <EmptyState icon={TriangleAlert} title="Couldn't load the staff schedule" action={<Button onClick={load}>Try again</Button>}>{error}</EmptyState>;
  if (!data) return <div className="grid place-items-center py-16"><BusLoader label="Loading the staff schedule…" /></div>;
  if (!data.company) return <EmptyState icon={CalendarDays} title="No company yet">Add a company first, then set up its shifts here.</EmptyState>;

  const companies = data.companies || [];
  return (
    <div className="space-y-4">
      <PageIntro>Set each shift's times, choose the bus for its pickup and drop-off runs, and put staff on shifts. Staff see their times in the app; driver tablets get each day's runs.</PageIntro>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented label="Schedule part" value={view} onChange={setView} options={[
          { value: "shifts", label: "Shifts", icon: Clock, count: data.shifts.length },
          { value: "staff", label: "Staff", icon: Users, count: data.people.length },
          { value: "holidays", label: "Holidays", icon: CalendarDays },
        ]} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!fixedCompanyId && companies.length > 1 && <select aria-label="Company" className={selectClass + " sm:w-56"} value={companyId} onChange={(e) => { setData(null); setCompanyId(e.target.value); }}>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>}
          <RefreshButton onRefresh={load} />
          {data.buses.length > 0 && <Button variant="outline" onClick={() => setPrinting(true)}><Printer className="mr-2 h-4 w-4" />Print timetable</Button>}
          <Button variant="outline" onClick={() => setReporting(true)}><BarChart3 className="mr-2 h-4 w-4" />Monthly report</Button>
          <Button variant="outline" onClick={() => setHomeLayout(true)}><LayoutList className="mr-2 h-4 w-4" />Staff app home</Button>
          {view === "shifts" && <Button onClick={() => setEditing({})}><Plus className="mr-2 h-4 w-4" />New shift</Button>}
        </div>
      </div>
      <BusLoads key={data.company.id + ":" + (data.loads?.warn_pct ?? "")} loads={data.loads} call={call} onLoads={(loads) => setData((prev) => ({ ...prev, loads }))} />
      {data.notices?.length > 0 && <TellStaff notices={data.notices} call={call} apply={apply} />}
      {view === "shifts" && (data.shifts.length === 0
        ? <EmptyState icon={Clock} title="No shifts yet" action={<Button onClick={() => setEditing({})}><Plus className="mr-2 h-4 w-4" />New shift</Button>}>Add a shift such as pickup 4:45 AM, drop-off 7:30 PM, then choose the bus for its runs.</EmptyState>
        : <div className="grid items-start gap-4 xl:grid-cols-2">{data.shifts.map((s) => <ShiftCard key={s.id} shift={s} preview={data.previews?.[s.id]} people={data.people} call={call} onEdit={() => setEditing(s)} onDelete={() => deleteShift(s)} onSave={saveShift} />)}</div>)}
      {view === "staff" && <StaffWeeks data={data} call={call} onSaved={(key, patch, notices, loads) => setData((prev) => ({ ...prev, notices: notices || prev.notices, loads: loads || prev.loads, people: prev.people.map((p) => (p.key === key ? { ...p, ...patch } : p)) }))} />}
      {view === "holidays" && <Holidays data={data} call={call} apply={apply} />}
      {homeLayout && <StaffHomeLayout company={data.company} call={call} onClose={() => setHomeLayout(false)} onSaved={(staff_home) => setData((prev) => ({ ...prev, company: { ...prev.company, staff_home } }))} />}
      {reporting && <HotelMonthReport company={data.company} call={call} onClose={() => setReporting(false)} />}
      {printing && <PrintTimetable buses={data.buses} shifts={data.shifts} company={data.company} call={call} onClose={() => setPrinting(false)} />}
      {editing && <ShiftDialog shift={editing} buses={data.buses} workplaces={data.workplaces} onClose={() => setEditing(null)} onSave={async (s) => { await saveShift(s); setEditing(null); }} />}
    </div>
  );
}

// ---------- shifts ----------

function ShiftCard({ shift, preview, people, call, onEdit, onDelete, onSave }) {
  const { toast } = useToast();
  const [real, setReal] = useState({}); // dir -> { loading, stops: Map }
  const types = DAY_TYPES.filter((t) => shift.times?.[t]);
  const [type, setType] = useState(types[0] || "weekday");
  const [adjust, setAdjust] = useState({ to_work: shift.runs?.to_work?.adjust || {}, to_home: shift.runs?.to_home?.adjust || {} });
  const [saving, setSaving] = useState(false);
  useEffect(() => { setAdjust({ to_work: shift.runs?.to_work?.adjust || {}, to_home: shift.runs?.to_home?.adjust || {} }); }, [shift]);
  useEffect(() => { setReal({}); }, [type]);
  const checkReal = async (dir) => {
    setReal((r) => ({ ...r, [dir]: { loading: true } }));
    try {
      const res = await call({ action: "suggest", shift_id: shift.id, direction: dir, day_type: type });
      setReal((r) => ({ ...r, [dir]: { stops: new Map((res.stops || []).map((x) => [x.key, x])) } }));
    } catch (e) { setReal((r) => ({ ...r, [dir]: null })); toast({ title: errorText(e, "Couldn't check real times"), variant: "destructive" }); }
  };
  const applyReal = (dir) => setAdjust((a) => {
    const d = { ...a[dir] };
    for (const x of real[dir]?.stops?.values() || []) if (x.adjust != null) { if (x.adjust) d[x.key] = x.adjust; else delete d[x.key]; }
    return { ...a, [dir]: d };
  });
  const dirty = JSON.stringify(adjust) !== JSON.stringify({ to_work: shift.runs?.to_work?.adjust || {}, to_home: shift.runs?.to_home?.adjust || {} });
  const onShift = people.filter((p) => Object.values(p.days || {}).includes(shift.id)).length;
  const nudge = (dir, key, by) => setAdjust((a) => {
    const next = Math.max(-60, Math.min(60, (a[dir][key] || 0) + by));
    const d = { ...a[dir] };
    if (next) d[key] = next; else delete d[key];
    return { ...a, [dir]: d };
  });
  const save = async () => {
    setSaving(true);
    try { await onSave({ ...shift, runs: { to_work: { ...shift.runs?.to_work, adjust: adjust.to_work }, to_home: { ...shift.runs?.to_home, adjust: adjust.to_home } } }); }
    finally { setSaving(false); }
  };
  return (
    <Panel title={shift.name} icon={Clock} description={[shift.workplace_name, `${onShift} staff on this shift`].filter(Boolean).join(" · ")}
      actions={<><Button variant="outline" size="sm" onClick={onEdit}><Pencil className="mr-1.5 h-4 w-4" />Edit</Button><Button variant="ghost" size="sm" aria-label={`Delete ${shift.name}`} onClick={onDelete}><Trash2 className="h-4 w-4" /></Button></>}
      bodyClassName="space-y-4">
      {shift.active === false && <StatusChip tone="warning">Paused: not on tablets or in the staff app</StatusChip>}
      <dl className="grid grid-cols-2 gap-2 text-body-sm">
        {DAY_TYPES.map((t) => <div key={t} className="rounded-xl bg-secondary px-3 py-2"><dt className="text-caption text-muted-foreground">{DAY_LABEL[t]}</dt>
          <dd className="font-semibold tabular-nums">{shiftTimesText(shift.times?.[t])}</dd></div>)}
      </dl>
      {types.length > 1 && <Segmented size="sm" label={`${shift.name} stop times for`} value={type} onChange={setType} options={types.map((t) => ({ value: t, label: DAY_LABEL[t] }))} />}
      {["to_work", "to_home"].map((dir) => <RunTimes key={dir} dir={dir} run={shift.runs?.[dir]} plan={preview?.[dir]?.[type]} adjust={adjust[dir]} onNudge={(key, by) => nudge(dir, key, by)} real={real[dir]} onCheck={() => checkReal(dir)} onUseReal={() => applyReal(dir)} />)}
      {dirty && <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/40 bg-primary/5 p-3">
        <p className="min-w-0 flex-1 text-body-sm">Stop time changes aren't saved yet.</p>
        <Button variant="ghost" onClick={() => setAdjust({ to_work: shift.runs?.to_work?.adjust || {}, to_home: shift.runs?.to_home?.adjust || {} })}>Undo</Button>
        <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save stop times"}</Button>
      </div>}
    </Panel>
  );
}
const toMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
// "Pickup 4:45 AM · drop-off 7:30 PM"
function shiftTimesText(t) {
  if (!t || (!t.pickup && !t.dropoff)) return "No shift";
  return [t.pickup && `Pickup ${clockText(toMin(t.pickup))}`, t.dropoff && `${t.pickup ? "drop-off" : "Drop-off"} ${clockText(toMin(t.dropoff))}`].filter(Boolean).join(" · ");
}

function RunTimes({ dir, run, plan, adjust, onNudge, real, onCheck, onUseReal }) {
  const label = DIR_LABEL[dir];
  if (!run?.vehicle_id) return <div className="rounded-xl border border-dashed p-3 text-body-sm text-muted-foreground"><span className="font-semibold text-foreground">{label}:</span> no bus chosen. Use Edit to pick one.</div>;
  if (!plan) return <div className="rounded-xl border p-3 text-body-sm"><span className="font-semibold">{label}</span> · {run.vehicle_name || "Bus"} · no run on these days.</div>;
  const head = plan.no_road
    ? (dir === "to_work" ? `Leaves ${minutesText(plan.depart)}` : `Leaves work ${minutesText(plan.depart)}`)
    : dir === "to_work" ? `Leaves ${minutesText(plan.depart)} · at work ${minutesText(plan.arrive)}` : `Leaves work ${minutesText(plan.depart)} · last stop ${minutesText(plan.arrive)}`;
  return (
    <section className="rounded-xl border" aria-label={`${label} stop times`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        <p className="flex items-center gap-2 font-semibold"><Bus className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{label} · {run.vehicle_name || "Bus"}</p>
        <p className="text-body-sm tabular-nums text-muted-foreground">{head}</p>
      </div>
      {!plan.no_road && plan.stops.length > 0 && <RealTimesBar dir={dir} real={real} plan={plan} adjust={adjust} onCheck={onCheck} onUseReal={onUseReal} />}
      {plan.no_road ? <p className="p-3 text-body-sm text-muted-foreground">This bus's route has no drawn road yet, so stop times can't be worked out. Draw it in Route planner.</p>
        : plan.stops.length === 0 ? <p className="p-3 text-body-sm text-muted-foreground">No stops on this bus's road yet.</p>
        : <ol className="divide-y">{plan.stops.map((s) => {
          const extra = adjust?.[s.key] || 0;
          const minute = s.auto + extra;
          return <li key={s.key} className="flex items-center gap-3 px-3 py-2">
            <span className="w-20 shrink-0 font-semibold tabular-nums">{minutesText(minute)}</span>
            <span className="min-w-0 flex-1"><span className="block truncate">{s.name}</span>
              <span className="block text-caption text-muted-foreground">{s.riders?.length ? `${s.riders.length} rider${s.riders.length === 1 ? "" : "s"}` : "Route stop"}{extra ? ` · ${extra > 0 ? "+" : ""}${extra} min from calculated` : ""}</span>
              {real?.stops?.get(s.key)?.trips > 0 && <RealLine x={real.stops.get(s.key)} minute={minute} />}</span>
            <span className="flex shrink-0 items-center gap-1">
              <Button variant="outline" size="icon" className="h-9 w-9" aria-label={`1 minute earlier at ${s.name}`} onClick={() => onNudge(s.key, -1)}><Minus className="h-4 w-4" /></Button>
              <Button variant="outline" size="icon" className="h-9 w-9" aria-label={`1 minute later at ${s.name}`} onClick={() => onNudge(s.key, 1)}><Plus className="h-4 w-4" /></Button>
            </span>
          </li>;
        })}</ol>}
      {plan.speed_kmh && !plan.no_road && <p className="border-t px-3 py-2 text-caption text-muted-foreground">Worked out at this route's average of {plan.speed_kmh} km/h with 30 seconds at each stop. Use − and + to change a stop by a minute.</p>}
    </section>
  );
}

// What riders' taps say about a run's stop times (Admin checks, then may use).
function RealTimesBar({ dir, real, plan, adjust, onCheck, onUseReal }) {
  const what = dir === "to_work" ? "boarding taps" : "exit taps";
  if (!real) return <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2 text-body-sm">
    <p className="min-w-0 flex-1 text-muted-foreground">Compare these times with riders' {what} from the last 4 weeks.</p>
    <Button variant="outline" size="sm" onClick={onCheck}><Gauge className="mr-1.5 h-4 w-4" aria-hidden="true" />Check real times</Button></div>;
  if (real.loading) return <p className="border-b px-3 py-2 text-body-sm text-muted-foreground" role="status">Checking real times…</p>;
  const found = [...real.stops.values()];
  const ready = found.filter((x) => x.adjust != null);
  const differs = ready.filter((x) => x.auto + (adjust?.[x.key] || 0) !== x.usual);
  const known = new Set(plan.stops.map((s) => s.key));
  return <div className="flex flex-wrap items-center gap-2 border-b bg-secondary/50 px-3 py-2 text-body-sm" role="status">
    <p className="min-w-0 flex-1">{ready.length === 0
      ? `Not enough ${what} yet: each stop needs riders' taps on 3 days of this shift.`
      : differs.length === 0 ? `Every stop with enough ${what} matches its time.`
      : `${differs.length} stop${differs.length === 1 ? "" : "s"} usually ${differs.length === 1 ? "differs" : "differ"} from the planned time.`}</p>
    {differs.length > 0 && known.size > 0 && <Button size="sm" onClick={onUseReal}>Use real times</Button>}
  </div>;
}
function RealLine({ x, minute }) {
  const off = x.usual - minute;
  const note = x.adjust == null ? ` · ${x.trips} trip${x.trips === 1 ? "" : "s"}, need 3` : Math.abs(off) <= 0 ? " · matches" : ` · ${Math.abs(off)} min ${off > 0 ? "later" : "earlier"} than planned`;
  return <span className={"block text-caption " + (x.adjust != null && off ? "font-semibold text-foreground" : "text-muted-foreground")}>Usually {clockText(x.usual)} ({x.trips} trip{x.trips === 1 ? "" : "s"}){note}</span>;
}

// Staff whose bus times changed since they were last told.
// Runs with as many or more people booked than the bus has seats, or nearly
// (from the company's level, 90% unless changed), over the next 14 days.
// Only a warning: nobody is stopped from booking.
const LOAD_TEXT = { over: "Over", full: "Full", nearly: "Nearly full" };
const runDay = (d) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(d + "T12:00:00Z"));
function fullRunsFor(loads, shiftId, match) {
  return (loads?.runs || []).filter((r) => r.level !== "nearly" && r.shift_ids?.includes(shiftId) && match(r));
}
function BusLoads({ loads, call, onLoads }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [pct, setPct] = useState(String(loads?.warn_pct ?? 90));
  const [busy, setBusy] = useState(false);
  if (!loads) return null;
  const full = loads.runs.filter((r) => r.level !== "nearly").length;
  const nearly = loads.runs.length - full;
  if (!loads.runs.length && !loads.no_seats.length) return null;
  const saveLevel = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { const r = await call({ action: "load_settings", warn_pct: Number(pct) }); onLoads(r.loads); toast({ title: `Nearly full now starts at ${r.warn_pct}%` }); }
    catch (err) { toast({ title: errorText(err, "Couldn't save"), variant: "destructive" }); }
    finally { setBusy(false); }
  };
  return (
    <section className={`rounded-xl border p-3 ${full ? "border-danger/40 bg-danger/5" : "border-warning/40 bg-warning/5"}`} aria-label="Bus loads">
      <div className="flex flex-wrap items-center gap-2">
        <Bus className={`h-5 w-5 shrink-0 ${full ? "text-danger" : "text-warning"}`} aria-hidden="true" />
        <p className="min-w-0 flex-1 text-body-sm">
          {loads.runs.length > 0 && <span className="font-semibold">{[full && `${full} run${full === 1 ? "" : "s"} full`, nearly && `${nearly} nearly full`].filter(Boolean).join(", ")} in the next {loads.days} days.</span>}
          {loads.no_seats.length > 0 && <span className="block text-caption text-muted-foreground">Add the number of seats for {loads.no_seats.map((b) => b.bus_name).join(", ")} in Vehicles to check {loads.no_seats.length === 1 ? "it" : "them"}.</span>}
        </p>
        {loads.runs.length > 0 && <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "Hide" : "Show runs"}</Button>}
      </div>
      {open && <>
        <ul className="mt-2 divide-y text-body-sm">{loads.runs.map((r) => (
          <li key={r.date + r.bus_id + r.run_id} className="flex flex-wrap items-center gap-2 py-2">
            <StatusChip tone={r.level === "nearly" ? "warning" : "danger"} dot={false}>{LOAD_TEXT[r.level]}</StatusChip>
            <span className="min-w-0 flex-1"><span className="font-semibold">{runDay(r.date)} · {r.bus_name} {r.depart == null ? "" : clockText(r.depart)}</span>
              <span className="block text-caption text-muted-foreground">{DIR_LABEL[r.direction]} · {r.shift_name}</span></span>
            <span className="tabular-nums">{r.booked} booked, {r.seats} seats</span>
          </li>))}</ul>
        <form onSubmit={saveLevel} className="mt-2 flex flex-wrap items-center gap-2 border-t pt-2 text-body-sm">
          <label htmlFor="load-pct">Nearly full from</label>
          <Input id="load-pct" inputMode="numeric" className="h-9 w-20" value={pct} onChange={(e) => setPct(e.target.value)} />
          <span>% of seats</span>
          <Button type="submit" size="sm" variant="outline" disabled={busy || Number(pct) === loads.warn_pct}>Save</Button>
        </form>
      </>}
    </section>
  );
}

function TellStaff({ notices, call, apply }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const r = await call({ action: "notify_staff" });
      apply(r);
      toast({ title: r.sent ? `Told ${r.sent} staff member${r.sent === 1 ? "" : "s"} by phone alert` : "Marked as told",
        description: r.no_phone ? `${r.no_phone} ${r.no_phone === 1 ? "has" : "have"} no phone alerts on, so they'll see the change in My rides.` : undefined });
    } catch (e) { toast({ title: errorText(e, "Couldn't send"), variant: "destructive" }); }
    finally { setBusy(false); }
  };
  return (
    <section className="rounded-xl border border-primary/40 bg-primary/5 p-3" aria-label="Staff to tell">
      <div className="flex flex-wrap items-center gap-2">
        <BellRing className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-body-sm"><span className="font-semibold">Bus times changed for {notices.length} staff member{notices.length === 1 ? "" : "s"}.</span> They haven't been told yet.</p>
        <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "Hide" : "Show who"}</Button>
        <Button size="sm" disabled={busy} onClick={send}>{busy ? "Sending…" : "Tell staff"}</Button>
      </div>
      {open && <ul className="mt-2 divide-y text-body-sm">{notices.map((n) => (
        <li key={n.key} className="py-2"><span className="font-semibold">{n.name}</span>
          <span className="block text-caption text-muted-foreground">{n.first ? "First bus times" : n.changes.join(" · ") + (n.count > n.changes.length ? ` and ${n.count - n.changes.length} more` : "")}</span></li>))}</ul>}
    </section>
  );
}

// A bus's week of runs, laid out to print or save as PDF.
const PRINT_DAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
function PrintTimetable({ buses, shifts, company, call, onClose }) {
  const used = buses.filter((b) => shifts.some((s) => s.runs?.to_work?.vehicle_id === b.id || s.runs?.to_home?.vehicle_id === b.id));
  const [busId, setBusId] = useState((used[0] || buses[0])?.id || "");
  const [from, setFrom] = useState(scheduleToday());
  const [week, setWeek] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!busId) return undefined;
    let live = true;
    setWeek(null); setError("");
    call({ action: "bus_week", bus_id: busId, from }).then((r) => { if (live) setWeek(r); }).catch((e) => { if (live) setError(errorText(e, "Couldn't load the timetable")); });
    return () => { live = false; };
  }, [busId, from, call]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    document.documentElement.classList.add("tt-printing");
    return () => { window.removeEventListener("keydown", onKey); document.documentElement.classList.remove("tt-printing"); };
  }, [onClose]);
  const days = week?.days?.filter((d) => d.runs.length) || [];
  return (
    <div className="tt-print-root fixed inset-0 z-50 overflow-y-auto bg-background" role="dialog" aria-modal="true" aria-label="Print timetable">
      <div className="tt-no-print sticky top-0 z-10 flex flex-wrap items-end gap-2 border-b bg-background p-3">
        <label className="space-y-1"><span className="block text-body-sm font-semibold">Bus</span>
          <select className={selectClass + " w-56"} value={busId} onChange={(e) => setBusId(e.target.value)}>{(used.length ? used : buses).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label className="space-y-1"><span className="block text-body-sm font-semibold">Week from</span>
          <Input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className="w-44" /></label>
        <span className="flex-1" />
        <Button onClick={() => window.print()} disabled={!week}><Printer className="mr-2 h-4 w-4" />Print</Button>
        <Button variant="outline" onClick={onClose}><X className="mr-2 h-4 w-4" />Close</Button>
      </div>
      <article className="tt-print-sheet mx-auto max-w-4xl p-6 text-foreground">
        {error ? <p role="alert">{error}</p> : !week ? <div className="grid place-items-center py-16"><BusLoader label="Loading the timetable…" /></div> : <>
          <header className="mb-4 border-b pb-3">
            <h1 className="text-title font-bold">{week.bus.name} timetable</h1>
            <p className="text-body-sm text-muted-foreground">{[company?.name, week.route_name].filter(Boolean).join(" · ")} · {PRINT_DAY.format(new Date(week.from + "T12:00:00Z"))} to {PRINT_DAY.format(new Date(week.days[6].date + "T12:00:00Z"))}</p>
            {week.no_road && <p className="mt-1 text-body-sm">This bus's route has no drawn road yet, so only the times at work are shown.</p>}
          </header>
          {days.length === 0 ? <p className="text-muted-foreground">No runs for this bus this week.</p> : days.map((d) => (
            <section key={d.date} className="tt-print-day mb-5">
              <h2 className="mb-2 text-body font-bold">{PRINT_DAY.format(new Date(d.date + "T12:00:00Z"))}{d.holiday ? ` · ${d.holiday}` : d.day_type === "holiday" ? " · Sunday times" : ""}</h2>
              <div className="grid gap-3 md:grid-cols-2">{d.runs.map((r) => (
                <table key={r.id} className="tt-print-run w-full border text-body-sm">
                  <caption className="border border-b-0 bg-secondary px-2 py-1 text-left font-semibold">{r.direction === "to_home" ? `Drop-off, leaves work ${minutesText(r.depart)}` : `Pickup, leaves ${minutesText(r.depart)}${r.arrive != null ? ` · at work ${minutesText(r.arrive)}` : ""}`}<span className="block text-caption font-normal text-muted-foreground">{r.shift_name}</span></caption>
                  <tbody>{r.stops.length === 0 ? <tr><td className="px-2 py-1 text-muted-foreground">No stops worked out.</td></tr> : r.stops.map((st, i) => (
                    <tr key={i} className="border-t align-top"><td className="w-20 px-2 py-1 font-semibold tabular-nums">{minutesText(st.minute)}</td>
                      <td className="px-2 py-1">{st.name}{st.riders.length > 0 && <span className="block text-caption text-muted-foreground">{st.riders.join(", ")}</span>}</td></tr>))}</tbody>
                </table>))}</div>
            </section>))}
          <p className="mt-6 text-caption text-muted-foreground">Planned times; the bus can be a few minutes early or late. Printed {new Date().toLocaleDateString("en-GB")}.</p>
        </>}
      </article>
    </div>
  );
}

function ShiftDialog({ shift, buses, workplaces, onClose, onSave }) {
  const [form, setForm] = useState(() => ({
    name: shift.name || "", workplace_id: shift.workplace_id || "", active: shift.active !== false,
    times: Object.fromEntries(DAY_TYPES.map((t) => [t, shift.times?.[t] || null])),
    to_work: shift.runs?.to_work?.vehicle_id || "", to_home: shift.runs?.to_home?.vehicle_id || "",
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setTime = (t, patch) => setForm((f) => ({ ...f, times: { ...f.times, [t]: { ...(f.times[t] || { pickup: "", dropoff: "" }), ...patch } } }));
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      await onSave({ ...(shift.id ? { id: shift.id } : {}), name: form.name, workplace_id: form.workplace_id, active: form.active,
        times: form.times,
        runs: { to_work: { vehicle_id: form.to_work, adjust: shift.runs?.to_work?.adjust || {} }, to_home: { vehicle_id: form.to_home, adjust: shift.runs?.to_home?.adjust || {} } } });
    } catch (err) { setError(errorText(err, "Couldn't save the shift")); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader><DialogTitle>{shift.id ? `Edit ${shift.name}` : "New shift"}</DialogTitle>
          <DialogDescription>Bus times, Grenada time: when the pickup bus leaves its first stop, and when the drop-off bus leaves work. Leave a time empty for no run; a kind of day left off has no shift.</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <label className="block space-y-1"><span className="text-body-sm font-semibold">Name</span><Input value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Early, out 7:30 PM" maxLength={60} required /></label>
          {workplaces.length > 1 && <label className="block space-y-1"><span className="text-body-sm font-semibold">Workplace</span>
            <select className={selectClass} value={form.workplace_id} onChange={(e) => set({ workplace_id: e.target.value })}><option value="">Not set</option>{workplaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>}
          <fieldset className="space-y-2"><legend className="text-body-sm font-semibold">Bus times</legend>
            {DAY_TYPES.map((t) => <div key={t} className="space-y-2 rounded-xl border p-2">
              <label className="flex min-h-[40px] items-center gap-2 text-body-sm font-semibold"><input type="checkbox" className="h-4 w-4" checked={!!form.times[t]} onChange={(e) => set({ times: { ...form.times, [t]: e.target.checked ? { pickup: "", dropoff: "" } : null } })} />{DAY_LABEL[t]}</label>
              {form.times[t] ? <div className="grid gap-2 sm:grid-cols-2">
                <label className="block space-y-1"><span className="text-caption text-muted-foreground">Pickup leaves first stop</span>
                  <Input type="time" aria-label={`${DAY_LABEL[t]} pickup leaves`} value={form.times[t].pickup || ""} onChange={(e) => setTime(t, { pickup: e.target.value })} /></label>
                <label className="block space-y-1"><span className="text-caption text-muted-foreground">Drop-off leaves work</span>
                  <Input type="time" aria-label={`${DAY_LABEL[t]} drop-off leaves`} value={form.times[t].dropoff || ""} onChange={(e) => setTime(t, { dropoff: e.target.value })} /></label>
              </div> : <span className="block text-body-sm text-muted-foreground">No shift</span>}
            </div>)}
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1"><span className="text-body-sm font-semibold">Pickup run bus</span>
              <select className={selectClass} value={form.to_work} onChange={(e) => set({ to_work: e.target.value })}><option value="">No pickup run</option>{buses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            <label className="block space-y-1"><span className="text-body-sm font-semibold">Drop-off run bus</span>
              <select className={selectClass} value={form.to_home} onChange={(e) => set({ to_home: e.target.value })}><option value="">No drop-off run</option>{buses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          </div>
          <label className="flex min-h-[40px] items-center gap-2 text-body-sm"><input type="checkbox" className="h-4 w-4" checked={form.active} onChange={(e) => set({ active: e.target.checked })} />Shift in use (shown on tablets and in the staff app)</label>
          {error && <p role="alert" className="text-body-sm text-danger">{error}</p>}
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save shift"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------- staff ----------

function StaffWeeks({ data, call, onSaved }) {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState("");
  const [datesFor, setDatesFor] = useState(null);
  const shiftName = useMemo(() => new Map(data.shifts.map((s) => [s.id, s.name])), [data.shifts]);
  const people = data.people.filter((p) => !search || (p.name + " " + p.bus_name).toLowerCase().includes(search.toLowerCase()));
  const save = async (person, days) => {
    // Warn (not stop) when the new shift's bus is already full on one of those days.
    const changed = Object.entries(days).filter(([d, id]) => id && person.days?.[d] !== id);
    const full = changed.flatMap(([d, id]) => fullRunsFor(data.loads, id, (r) => String(new Date(r.date + "T12:00:00Z").getUTCDay()) === d && !(person.dates?.[r.date])));
    if (full.length && !(await confirmAction({ title: `${full[0].bus_name} is full`, description: `${full.slice(0, 3).map((r) => `${runDay(r.date)}: ${r.booked} booked, ${r.seats} seats`).join("; ")}${full.length > 3 ? ` and ${full.length - 3} more` : ""}. Put ${person.name} on it anyway?`, confirmLabel: "Save anyway" }))) return;
    setSaving(person.key);
    try { const r = await call({ action: "save_assignment", person_key: person.key, days }); onSaved(person.key, { days: r.days, dates: r.dates || person.dates }, r.notices, r.loads); }
    catch (e) { toast({ title: errorText(e, "Couldn't save"), variant: "destructive" }); }
    finally { setSaving(""); }
  };
  if (!data.shifts.length) return <EmptyState icon={Clock} title="Add a shift first">Then put each staff member on a shift for each day of the week.</EmptyState>;
  if (!data.people.length) return <EmptyState icon={Users} title="No staff in this company yet">Staff appear here once they join the company in the app or are added in Passengers.</EmptyState>;
  return (
    <Panel title="Staff shifts" icon={Users} description="Choose each person's shift for each day. Changes save straight away." bodyClassName="space-y-3">
      <div className="relative max-w-sm"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input aria-label="Search staff" placeholder="Search name or bus" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" /></div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-body-sm">
          <thead><tr className="text-left text-caption text-muted-foreground"><th className="py-2 pr-3 font-semibold">Staff member</th>{WEEK.map(([, d]) => <th key={d} className="px-1 py-2 font-semibold">{d}</th>)}<th className="sr-only">Actions</th></tr></thead>
          <tbody className="divide-y">{people.map((p) => {
            const days = p.days || {};
            return <tr key={p.key} aria-busy={saving === p.key}>
              <td className="py-2 pr-3"><span className="block font-semibold">{p.name}</span><span className="block text-caption text-muted-foreground">{p.bus_name || "No bus"}{p.has_pickup ? "" : " · no pickup set"}</span></td>
              {WEEK.map(([d, label]) => <td key={d} className="px-1 py-2">
                <select aria-label={`${p.name}, ${label}`} className={selectClass + " min-w-[92px]"} value={days[d] || ""} disabled={saving === p.key} onChange={(e) => save(p, { ...days, [d]: e.target.value })}>
                  <option value="">Off</option>
                  <ShiftOptions shifts={data.shifts} busId={p.bus_id} busName={p.bus_name} kind={d === 0 ? "holiday" : "weekday"} current={days[d]} />
                </select></td>)}
              <td className="py-2 pl-2"><span className="flex items-center gap-1">
                <Button variant="ghost" size="sm" disabled={saving === p.key || !days[1]} title={days[1] ? `Use ${shiftName.get(days[1])} Tuesday to Saturday too` : "Choose Monday first"} onClick={() => save(p, { ...days, 2: days[1], 3: days[1], 4: days[1], 5: days[1], 6: days[1] })}>Mon → Sat</Button>
                <Button variant="outline" size="sm" aria-label={`Dates for ${p.name}`} onClick={() => setDatesFor(p.key)}><CalendarPlus className="mr-1.5 h-4 w-4" aria-hidden="true" />Dates{Object.keys(p.dates || {}).length ? ` · ${Object.keys(p.dates).length}` : ""}</Button>
              </span></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      {datesFor && <PersonDates person={data.people.find((p) => p.key === datesFor)} shifts={data.shifts} loads={data.loads} call={call} onSaved={(dates, notices, loads) => onSaved(datesFor, { dates }, notices, loads)} onClose={() => setDatesFor(null)} />}
    </Panel>
  );
}

// The shifts that run on a kind of day, the person's own bus first.
function ShiftOptions({ shifts, busId, busName, kind, current }) {
  const runs = (s) => !!s.times?.[kind] || s.id === current;
  const onBus = (s) => busId && (s.runs?.to_work?.vehicle_id === busId || s.runs?.to_home?.vehicle_id === busId);
  const mine = shifts.filter((s) => runs(s) && onBus(s));
  const other = shifts.filter((s) => runs(s) && !onBus(s));
  if (!mine.length) return other.map((s) => <option key={s.id} value={s.id}>{s.name}</option>);
  return <>
    <optgroup label={busName || "Their bus"}>{mine.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
    {other.length > 0 && <optgroup label="Other buses">{other.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>}
  </>;
}

// One person's single-date changes: overtime, a swapped shift or a day off.
// They win over the usual week for that date only.
const DATE_TEXT = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const dateText = (d) => DATE_TEXT.format(new Date(d + "T12:00:00Z"));
function PersonDates({ person, shifts, loads, call, onSaved, onClose }) {
  const { toast } = useToast();
  const [date, setDate] = useState("");
  const [shiftId, setShiftId] = useState(shifts[0]?.id || "off");
  const [busy, setBusy] = useState(false);
  if (!person) return null;
  const today = scheduleToday();
  const name = new Map(shifts.map((s) => [s.id, s.name]));
  const usual = (d) => name.get(person.days?.[String(new Date(d + "T12:00:00Z").getUTCDay())]) || "Off";
  const send = async (body, done) => {
    const full = body.shift_id && body.shift_id !== "off" ? fullRunsFor(loads, body.shift_id, (r) => r.date === body.date) : [];
    if (full.length && !(await confirmAction({ title: `${full[0].bus_name} is full that day`, description: `${full[0].booked} booked, ${full[0].seats} seats. Put ${person.name} on it anyway?`, confirmLabel: "Save anyway" }))) return;
    setBusy(true);
    try { const r = await call({ action: "save_date", person_key: person.key, ...body }); onSaved(r.dates || {}, r.notices, r.loads); done?.(); }
    catch (e) { toast({ title: errorText(e, "Couldn't save"), variant: "destructive" }); }
    finally { setBusy(false); }
  };
  const entries = Object.entries(person.dates || {}).sort(([a], [b]) => a.localeCompare(b));
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader><DialogTitle>Dates for {person.name}</DialogTitle>
          <DialogDescription>Put {person.name} on a different shift, or give them the day off, for one date. Their usual week stays the same.</DialogDescription></DialogHeader>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); send({ date, shift_id: shiftId }, () => setDate("")); }}>
          <label className="space-y-1"><span className="block text-body-sm font-semibold">Date</span>
            <Input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} required className="w-44" /></label>
          <label className="min-w-[140px] flex-1 space-y-1"><span className="block text-body-sm font-semibold">Shift that day</span>
            <select className={selectClass} value={shiftId} onChange={(e) => setShiftId(e.target.value)}>
              {shifts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}<option value="off">Day off</option>
            </select></label>
          <Button type="submit" disabled={busy || !date}><Plus className="mr-2 h-4 w-4" />Add</Button>
        </form>
        {date && <p className="text-caption text-muted-foreground">Usually that day: {usual(date)}</p>}
        {entries.length === 0 ? <p className="py-2 text-body-sm text-muted-foreground">No changed dates. {person.name} follows their usual week.</p>
          : <ul className="divide-y" aria-label="Changed dates">{entries.map(([d, v]) => (
            <li key={d} className="flex items-center gap-2 py-2">
              <span className="w-36 shrink-0 tabular-nums">{dateText(d)}</span>
              <span className="min-w-0 flex-1"><span className="font-semibold">{v === "off" ? "Day off" : name.get(v) || "Shift"}</span>
                <span className="block text-caption text-muted-foreground">Usually {usual(d)}</span></span>
              <Button variant="ghost" size="sm" aria-label={`Remove change on ${dateText(d)}`} disabled={busy} onClick={() => send({ date: d, shift_id: "" })}><Trash2 className="h-4 w-4" /></Button>
            </li>))}</ul>}
      </DialogContent>
    </Dialog>
  );
}

// ---------- holidays ----------

function Holidays({ data, call, apply }) {
  const { toast } = useToast();
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const changes = data.holidays?.changes || [];
  const run = async (body, done) => {
    setBusy(true);
    try { apply(await call(body)); done?.(); }
    catch (e) { toast({ title: errorText(e, "Couldn't save"), variant: "destructive" }); }
    finally { setBusy(false); }
  };
  const removedChange = (d) => changes.find((c) => c.date === d && c.kind === "removed");
  return (
    <div className="space-y-4">
      <Panel title="Add a company holiday" icon={CalendarDays} description="A day that runs on Sunday and holiday bus times, besides Grenada's public holidays.">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); run({ action: "save_holiday", date, name, kind: "extra" }, () => { setDate(""); setName(""); }); }}>
          <label className="space-y-1"><span className="block text-body-sm font-semibold">Date</span><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required className="w-44" /></label>
          <label className="min-w-[200px] flex-1 space-y-1"><span className="block text-body-sm font-semibold">Name</span><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Staff appreciation day" maxLength={80} required /></label>
          <Button type="submit" disabled={busy}><Plus className="mr-2 h-4 w-4" />Add</Button>
        </form>
      </Panel>
      <div className="grid items-start gap-4 lg:grid-cols-2">{(data.holidays?.years || []).map(({ year, built_in, effective }) => {
        const extras = effective.filter((h) => !h.built_in);
        return <Panel key={year} title={`${year} holidays`} icon={CalendarDays}>
          <ul className="divide-y">
            {[...built_in.map((h) => ({ ...h, built_in: true })), ...extras].sort((a, b) => a.date.localeCompare(b.date)).map((h) => {
              const off = h.built_in && removedChange(h.date);
              const extra = !h.built_in && changes.find((c) => c.date === h.date && c.kind === "extra");
              return <li key={h.date + h.name} className="flex flex-wrap items-center gap-2 py-2">
                <span className="w-28 shrink-0 tabular-nums text-muted-foreground">{new Date(h.date + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}</span>
                <span className={"min-w-0 flex-1 " + (off ? "text-muted-foreground line-through" : "")}>{h.name}</span>
                {!h.built_in && <StatusChip tone="info">Company</StatusChip>}
                {off && <StatusChip tone="neutral">Normal day</StatusChip>}
                {h.built_in
                  ? (off ? <Button variant="ghost" size="sm" disabled={busy} onClick={() => run({ action: "delete_holiday", id: off.id })}>Make holiday again</Button>
                    : <Button variant="ghost" size="sm" disabled={busy} onClick={() => run({ action: "save_holiday", date: h.date, kind: "removed", name: h.name })}>Run as normal day</Button>)
                  : extra && <Button variant="ghost" size="sm" aria-label={`Remove ${h.name}`} disabled={busy} onClick={() => run({ action: "delete_holiday", id: extra.id })}><Trash2 className="h-4 w-4" /></Button>}
              </li>;
            })}
          </ul>
        </Panel>;
      })}</div>
    </div>
  );
}
