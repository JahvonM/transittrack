import React, { useEffect, useState } from "react";
import { CalendarClock, Mail, Printer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/use-toast";
import BusLoader from "@/components/BusLoader";
import RideRatings from "@/components/admin/RideRatings";
import { scheduleToday } from "../../../base44/shared/staffSchedule.ts";
import { previousMonth } from "../../../base44/shared/hotelReport.ts";

// Admin → Staff schedule → Monthly report: a hotel's month of staff transport
// on one page, to print, save as PDF or email to the hotel (functions
// staffSchedule month_report; shared/hotelReport.ts works it out), and send
// it by itself on the 1st of each month (report_settings, functions hotelReports).

const errorText = (e, fallback) => e?.response?.data?.error || e?.message || fallback;
const MONTH = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const monthName = (m) => MONTH.format(new Date(m + "-15T12:00:00Z"));
const dayName = (d) => DAY.format(new Date(d + "T12:00:00Z"));
const PROBLEM = { emergency: "SOS", breakdown: "Breakdown", accident: "Accident", delay: "Delay" };
const pct = (v) => (v == null ? "—" : `${v}%`);

function Stat({ label, value, note }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <p className="text-body-sm text-muted-foreground">{label}</p>
      <p className="font-display text-title font-semibold tabular-nums">{value}</p>
      {note && <p className="text-caption text-muted-foreground">{note}</p>}
    </div>
  );
}

// Rides each day: one bar a day, the busiest day full height.
function DayBars({ days }) {
  const top = Math.max(1, ...days.map((d) => d.rides));
  return (
    <figure aria-label="Rides each day">
      <div className="flex h-24 items-end gap-[2px]" role="img" aria-label={`Rides each day, the most on one day was ${top}`}>
        {days.map((d) => <span key={d.date} title={`${dayName(d.date)}: ${d.rides} rides`} className={d.rides ? "flex-1 rounded-t-sm bg-primary/80" : "flex-1 rounded-t-sm bg-secondary"} style={{ height: `${Math.max(4, (d.rides / top) * 100)}%` }} />)}
      </div>
      <figcaption className="mt-1 flex justify-between text-caption text-muted-foreground tabular-nums"><span>{dayName(days[0].date)}</span><span>{dayName(days[days.length - 1].date)}</span></figcaption>
    </figure>
  );
}

export default function HotelMonthReport({ company, call, onClose }) {
  const { toast } = useToast();
  const thisMonth = scheduleToday().slice(0, 7);
  const [month, setMonth] = useState(previousMonth(scheduleToday()));
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [to, setTo] = useState("");
  const [sending, setSending] = useState(false);
  const [settings, setSettings] = useState(null);
  const [autoEmail, setAutoEmail] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    setReport(null); setError("");
    call({ action: "month_report", month }).then((r) => {
      if (!live) return;
      setReport(r.report);
      if (r.settings) setSettings((prev) => { if (!prev) { setAutoEmail(r.settings.email || ""); setTo((t) => t || r.settings.email || ""); } return r.settings; });
    }).catch((e) => { if (live) setError(errorText(e, "Couldn't make the report")); });
    return () => { live = false; };
  }, [month, call]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    document.documentElement.classList.add("tt-printing");
    return () => { window.removeEventListener("keydown", onKey); document.documentElement.classList.remove("tt-printing"); };
  }, [onClose]);

  const send = async (e) => {
    e.preventDefault();
    setSending(true);
    try { await call({ action: "email_month_report", month, to: to.trim() }); toast({ title: `Report sent to ${to.trim()}` }); }
    catch (err) { toast({ title: errorText(err, "The email didn't send"), variant: "destructive" }); }
    finally { setSending(false); }
  };
  const saveAuto = async (auto) => {
    setSaving(true);
    try {
      const r = await call({ action: "report_settings", email: autoEmail.trim(), auto });
      setSettings(r.settings);
      toast({ title: auto ? `Every month, on the 1st, last month's report goes to ${r.settings.email}` : "The monthly email is off" });
    } catch (err) { toast({ title: errorText(err, "Couldn't save that"), variant: "destructive" }); }
    finally { setSaving(false); }
  };
  const t = report?.totals;

  return (
    <div className="tt-print-root fixed inset-0 z-50 overflow-y-auto bg-background" role="dialog" aria-modal="true" aria-label="Monthly report">
      <div className="tt-no-print sticky top-0 z-10 flex flex-wrap items-end gap-2 border-b bg-background p-3">
        <label className="space-y-1"><span className="block text-body-sm font-semibold">Month</span>
          <Input type="month" value={month} max={thisMonth} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-44" /></label>
        <form onSubmit={send} className="flex flex-wrap items-end gap-2">
          <label className="space-y-1"><span className="block text-body-sm font-semibold">Email it to</span>
            <Input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="manager@hotel.com" className="w-64" /></label>
          <Button type="submit" variant="outline" disabled={!report || sending || !to.trim()}><Mail className="mr-2 h-4 w-4" />{sending ? "Sending…" : "Send"}</Button>
        </form>
        <span className="flex-1" />
        <Button onClick={() => window.print()} disabled={!report}><Printer className="mr-2 h-4 w-4" />Print or save PDF</Button>
        <Button variant="outline" onClick={onClose}><X className="mr-2 h-4 w-4" />Close</Button>
      </div>
      {settings && <section className="tt-no-print mx-auto mt-4 max-w-4xl rounded-xl border bg-card p-3" aria-label="Send every month">
        <p className="flex items-center gap-1.5 font-semibold"><CalendarClock className="h-4 w-4" aria-hidden="true" />Send every month</p>
        <p className="text-body-sm text-muted-foreground">{settings.auto ? `On the 1st of each month, last month's report goes to ${settings.email}.` : `Email ${company?.name || "the hotel"} last month's report by itself on the 1st of each month.`}{settings.last_sent ? ` Last sent: ${monthName(settings.last_sent)}.` : ""}</p>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="space-y-1"><span className="block text-body-sm font-semibold">Send to</span>
            <Input type="email" value={autoEmail} onChange={(e) => setAutoEmail(e.target.value)} placeholder="manager@hotel.com" className="w-64" aria-label="Monthly report email" /></label>
          <Button disabled={saving || !autoEmail.trim()} onClick={() => saveAuto(true)}>{saving ? "Saving…" : settings.auto ? "Save" : "Send every month"}</Button>
          {settings.auto && <Button variant="outline" disabled={saving} onClick={() => saveAuto(false)}>Stop</Button>}
        </div>
      </section>}
      <article className="tt-print-sheet mx-auto max-w-4xl space-y-6 p-6 text-foreground">
        {error ? <p role="alert">{error}</p> : !report ? <div className="grid place-items-center py-16"><BusLoader label="Working out the month…" /></div> : <>
          <header className="border-b pb-3">
            <p className="text-body-sm text-muted-foreground">McSween Transport · staff transport report</p>
            <h1 className="text-title font-bold">{company?.name || "Company"}: {monthName(report.month)}</h1>
            {month === thisMonth && <p className="text-body-sm text-muted-foreground">This month so far.</p>}
          </header>

          <section aria-label="The month at a glance" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="Rides" value={t.rides} note={`${t.service_days} days with service`} />
            <Stat label="Staff carried" value={t.riders} />
            <Stat label="Runs left on time" value={pct(t.on_time_pct)} note={t.runs_timed ? `of ${t.runs_timed} runs with riders` : "No timed runs"} />
            <Stat label="Runs planned" value={t.runs_planned} />
            <Stat label="No-shows" value={t.no_shows} />
            <Stat label="SOS and problems" value={t.problems} note={t.sos ? `${t.sos} SOS` : undefined} />
            {t.rating_count > 0 && <Stat label="Ride rating" value={`${t.rating_avg} of 5`} note={`${t.rating_count} rating${t.rating_count === 1 ? "" : "s"} from riders`} />}
          </section>

          {t.rides > 0 && <section><h2 className="mb-2 font-semibold">Rides each day</h2><DayBars days={report.days} /></section>}

          <section>
            <h2 className="mb-2 font-semibold">Each bus</h2>
            {report.buses.length === 0 ? <p className="text-muted-foreground">No buses ran for this company this month.</p> : (
              <table className="w-full border text-body-sm">
                <thead className="bg-secondary text-left"><tr><th className="px-2 py-1.5">Bus</th><th className="px-2 py-1.5 text-right">Rides</th><th className="px-2 py-1.5 text-right">Staff</th><th className="px-2 py-1.5 text-right">Runs planned</th><th className="px-2 py-1.5 text-right">On time</th><th className="px-2 py-1.5 text-right">Average late</th></tr></thead>
                <tbody>{report.buses.map((b) => (
                  <tr key={b.id} className="border-t"><td className="px-2 py-1.5 font-semibold">{b.name}</td><td className="px-2 py-1.5 text-right tabular-nums">{b.rides}</td><td className="px-2 py-1.5 text-right tabular-nums">{b.riders}</td><td className="px-2 py-1.5 text-right tabular-nums">{b.runs_planned}</td><td className="px-2 py-1.5 text-right tabular-nums">{pct(b.on_time_pct)}</td><td className="px-2 py-1.5 text-right tabular-nums">{b.avg_late_min == null ? "—" : `${b.avg_late_min} min`}</td></tr>))}</tbody>
              </table>)}
          </section>

          {report.runs.length > 0 && <section>
            <h2 className="mb-2 font-semibold">Each run on the timetable</h2>
            <table className="w-full border text-body-sm">
              <thead className="bg-secondary text-left"><tr><th className="px-2 py-1.5">Run</th><th className="px-2 py-1.5">Shift</th><th className="px-2 py-1.5 text-right">Days run</th><th className="px-2 py-1.5 text-right">Riders a day</th><th className="px-2 py-1.5 text-right">On time</th></tr></thead>
              <tbody>{report.runs.map((r) => (
                <tr key={`${r.bus_id}-${r.direction}-${r.time}`} className="border-t"><td className="px-2 py-1.5"><b>{r.bus_name}</b> · {r.direction === "to_work" ? `pickup ${r.time}` : `drop-off ${r.time}`}</td><td className="px-2 py-1.5">{r.shift_name}</td><td className="px-2 py-1.5 text-right tabular-nums">{r.ran} of {r.planned}</td><td className="px-2 py-1.5 text-right tabular-nums">{r.avg_riders}</td><td className="px-2 py-1.5 text-right tabular-nums">{pct(r.on_time_pct)}</td></tr>))}</tbody>
            </table>
          </section>}

          <section aria-label="Ride ratings">
            <h2 className="mb-2 font-semibold">Ride ratings</h2>
            <RideRatings summary={report.ratings} empty="No rider rated a ride this month." />
          </section>

          <div className="grid gap-6 md:grid-cols-2">
            <section>
              <h2 className="mb-2 font-semibold">No-shows</h2>
              {report.no_shows.length === 0 ? <p className="text-muted-foreground">Nobody missed their pickup.</p> : (
                <ul className="divide-y rounded-xl border text-body-sm">{report.no_shows.map((p, i) => <li key={i} className="flex justify-between px-3 py-1.5"><span>{p.name}</span><span className="tabular-nums">{p.count}</span></li>)}</ul>)}
            </section>
            <section>
              <h2 className="mb-2 font-semibold">SOS and problems</h2>
              {report.problems.length === 0 ? <p className="text-muted-foreground">No SOS or problems.</p> : (
                <ul className="divide-y rounded-xl border text-body-sm">{report.problems.map((p, i) => <li key={i} className="px-3 py-1.5"><b>{dayName(p.date)} · {PROBLEM[p.type] || p.type}</b>{p.bus ? ` · ${p.bus}` : ""}{p.details && <span className="block text-muted-foreground">{p.details}</span>}</li>)}</ul>)}
            </section>
          </div>

          <p className="text-caption text-muted-foreground">Times come from the riders' card taps: a pickup run left its first stop when the first rider tapped, a drop-off run left work after the last rider tapped. Up to 10 minutes late counts as on time. Made {new Date().toLocaleDateString("en-GB")}.</p>
        </>}
      </article>
    </div>
  );
}
