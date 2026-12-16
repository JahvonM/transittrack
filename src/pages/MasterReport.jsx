import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Banknote, CalendarCheck, FileSpreadsheet, Gauge, PackageSearch, Printer, Users, Wrench } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import AppLayout from "@/components/AppLayout";
import BusLoader from "@/components/BusLoader";
import { Kpi, KpiRow, PageActions, Segmented } from "@/components/admin/kit";
import BarPanel from "@/components/admin/reports/BarPanel";
import { RANGES, XCD_PER_USD, buckets, ecd, jobMoney, perBucket, rangeOf, topBy } from "@/lib/masterReport";
import { writeXlsx } from "@/lib/xlsx";

// Admin → Reports → Master report: the whole operation for a period on one
// page. Jobs and the money from them, passengers boarding, driving alerts,
// faults, inspections and lost items, each as a bar chart with its numbers a
// tap away, and all of it as one Excel file. The detailed reports are the
// other tabs.

const LIMIT = 5000;
const rows = (r) => (r.status === "fulfilled" && Array.isArray(r.value) ? r.value : []);

const SOURCES = (since) => [
  ["jobs", "Jobs", () => base44.entities.Trip.filter({ status: "completed", completed_at: { $gte: since } }, "-completed_at", LIMIT)],
  ["boardings", "Boardings", () => base44.entities.StaffCheckIn.filter({ boarded_at: { $gte: since } }, "-boarded_at", LIMIT)],
  ["driving", "Driving alerts", () => base44.entities.DrivingEvent.filter({ occurred_at: { $gte: since } }, "-occurred_at", LIMIT)],
  ["speeding", "Speeding", () => base44.entities.Incident.filter({ type: "speeding", occurred_at: { $gte: since } }, "-occurred_at", LIMIT)],
  ["faults", "Faults", () => base44.entities.Fault.filter({ created_date: { $gte: since } }, "-created_date", LIMIT)],
  ["inspections", "Inspections", () => base44.entities.InspectionResult.filter({ inspection_date: { $gte: since } }, "-inspection_date", LIMIT)],
  ["lost", "Lost items", () => base44.entities.LostItemReport.filter({ created_date: { $gte: since } }, "-created_date", LIMIT)],
];

function download(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function MasterReport() {
  const [rangeId, setRangeId] = useState("30d");
  const range = useMemo(() => rangeOf(rangeId), [rangeId]);
  const [data, setData] = useState(null);
  const [missing, setMissing] = useState([]);

  useEffect(() => {
    let live = true;
    setData(null);
    const since = range.start.toISOString();
    const sources = SOURCES(since);
    Promise.allSettled(sources.map(([, , load]) => load())).then((results) => {
      if (!live) return;
      setData(Object.fromEntries(sources.map(([key], i) => [key, rows(results[i])])));
      setMissing(sources.filter((_, i) => results[i].status === "rejected").map(([, label]) => label));
    });
    return () => { live = false; };
  }, [range]);

  const report = useMemo(() => {
    if (!data) return null;
    const bks = buckets(range);
    // A run of empty days says "Nothing in this period" rather than flat bars.
    const series = (list) => (list.some((d) => d.value) ? list : []);
    const boarded = data.boardings.filter((b) => (b.status || "boarded") === "boarded");
    const alerts = [...data.driving, ...data.speeding];
    const checked = data.inspections;
    const failed = checked.filter((i) => i.fault_found);
    const money = data.jobs.reduce((sum, t) => sum + jobMoney(t), 0);
    const usd = data.jobs.some((t) => t.currency === "USD" && jobMoney(t) > 0);
    return {
      kpis: { jobs: data.jobs.length, money, usd, boarded: boarded.length, alerts: alerts.length, faults: data.faults.length, checked: checked.length, failed: failed.length, lost: data.lost.length },
      charts: [
        { id: "jobs-time", title: "Jobs done", description: `Completed jobs, by ${range.step}`, data: series(perBucket(data.jobs, (t) => t.completed_at, bks)), x: "label", time: true },
        { id: "money-client", title: "Money from jobs, by client", description: `In EC$${usd ? `; US$ counted at EC$${XCD_PER_USD.toFixed(2)}` : ""}`, data: topBy(data.jobs, (t) => t.client_name, jobMoney).filter((d) => d.value > 0), x: "name", money: true },
        { id: "boardings-time", title: "Passengers boarding", description: `Card and app boardings, by ${range.step}`, data: series(perBucket(boarded, (b) => b.boarded_at, bks)), x: "label", time: true },
        { id: "boardings-bus", title: "Boardings by bus", description: "The busiest buses", data: topBy(boarded, (b) => b.vehicle_name), x: "name" },
        { id: "jobs-bus", title: "Jobs by bus", description: "Completed jobs per bus", data: topBy(data.jobs, (t) => t.vehicle_name), x: "name" },
        { id: "alerts-driver", title: "Driving alerts, by driver", description: "Speeding, hard braking and the like", data: topBy(alerts, (e) => e.driver_name || e.vehicle_name), x: "name" },
        { id: "faults-bus", title: "Faults reported, by bus", description: "Faults opened in the period", data: topBy(data.faults, (f) => f.vehicle_name), x: "name" },
        { id: "inspections-bus", title: "Inspection checks with a fault, by bus", description: `${failed.length} of ${checked.length} checks found a fault`, data: topBy(failed, (i) => i.vehicle_name), x: "name" },
      ],
    };
  }, [data, range]);

  const exportExcel = () => {
    if (!report) return;
    const k = report.kpis;
    const period = `${range.start.toLocaleDateString()} to ${range.end.toLocaleDateString()}`;
    const sheets = [
      { name: "Summary", rows: [["Master report", period], [], ["Jobs done", k.jobs], ["Money from jobs (EC$)", Math.round(k.money)], ["Passengers boarded", k.boarded], ["Driving alerts", k.alerts], ["Faults reported", k.faults], ["Inspection checks", k.checked], ["Checks with a fault", k.failed], ["Lost items reported", k.lost]] },
      ...report.charts.map((c) => ({ name: c.title.replace(/,.*$/, ""), rows: [[c.x === "label" ? "Period" : "Name", c.money ? "EC$" : "Count"], ...c.data.map((d) => [d[c.x], d.value])] })),
    ];
    download(writeXlsx(sheets), `McSween master report ${range.label}.xlsx`);
  };

  return (
    <AppLayout title="Master report">
      <PageActions>
        <Button size="sm" variant="outline" onClick={exportExcel} disabled={!report}><FileSpreadsheet className="h-4 w-4" /> Excel</Button>
        <Button size="sm" variant="outline" onClick={() => window.print()} disabled={!report}><Printer className="h-4 w-4" /> Print</Button>
      </PageActions>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Segmented label="Period" value={rangeId} onChange={setRangeId} options={RANGES.map((r) => ({ value: r.id, label: r.label }))} />
        <p className="text-body-sm text-muted-foreground">{range.start.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })} to today</p>
      </div>
      {missing.length > 0 && (
        <p role="status" className="mb-4 flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-body-sm">
          <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          Couldn't load {missing.join(", ").toLowerCase()} just now; those charts are empty. Refresh to try again.
        </p>
      )}
      {!report ? (
        <BusLoader className="py-12" />
      ) : (
        <>
          <KpiRow className="xl:grid-cols-6">
            <Kpi label="Jobs done" value={report.kpis.jobs} icon={CalendarCheck} />
            <Kpi label="Money from jobs" value={ecd(report.kpis.money)} icon={Banknote} detail={report.kpis.usd ? `US$ at EC$${XCD_PER_USD.toFixed(2)}` : "Prices on the jobs"} />
            <Kpi label="Passengers boarded" value={report.kpis.boarded} icon={Users} />
            <Kpi label="Driving alerts" value={report.kpis.alerts} icon={Gauge} tone={report.kpis.alerts ? "warning" : undefined} />
            <Kpi label="Faults reported" value={report.kpis.faults} icon={Wrench} detail={`${report.kpis.failed} of ${report.kpis.checked} checks found one`} />
            <Kpi label="Lost items" value={report.kpis.lost} icon={PackageSearch} />
          </KpiRow>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {report.charts.map((c) => (
              <BarPanel key={c.id} title={c.title} description={c.description} data={c.data} x={c.x} y="value"
                xInterval={c.time ? "preserveStartEnd" : 0} format={c.money ? ecd : undefined} empty="Nothing in this period." />
            ))}
          </div>
        </>
      )}
    </AppLayout>
  );
}
