import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Bus, Car, FileText, RefreshCw } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import BusLoader from "@/components/BusLoader";
import { EmptyState, PageIntro, Segmented } from "@/components/admin/kit";
import { cn } from "@/lib/utils";
import DriverDocumentsDialog, { DOC_KINDS, VEHICLE_DOC_KINDS, VehicleDocumentsDialog } from "@/components/admin/DriverDocuments";
import { daysUntil, expiryState, grenadaDay } from "../../../base44/shared/documentExpiry.ts";

// Admin → Vehicles & drivers → Documents: every driver's and bus's papers by
// expiry date, the ones to renew first. Admins get an email 30 days and 7 days
// before each date and on the day (maintenanceAlerts, shared/documentExpiry.ts).

const STATE = {
  expired: { label: "Expired", tone: "bg-danger/15 text-danger" },
  urgent: { label: "7 days or less", tone: "bg-danger/10 text-danger" },
  soon: { label: "Within 30 days", tone: "bg-warning/15 text-warning" },
  ok: { label: "Valid", tone: "bg-success/15 text-success" },
  none: { label: "No expiry date", tone: "bg-secondary text-muted-foreground" },
  missing: { label: "Missing", tone: "bg-secondary text-muted-foreground" },
};
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const dayText = (d) => (d ? DAY.format(new Date(d + "T12:00:00Z")) : "");
const whenText = (n) => (n == null ? "" : n < 0 ? `${-n} day${n === -1 ? "" : "s"} ago` : n === 0 ? "today" : `in ${n} day${n === 1 ? "" : "s"}`);
const ORDER = { expired: 0, urgent: 1, soon: 2, none: 3, ok: 4, missing: 5 };

export default function DocumentsTab() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [view, setView] = useState("renew");
  const [open, setOpen] = useState(null); // { type: 'driver'|'vehicle', id }

  const load = useCallback(async () => {
    setError("");
    try {
      const [drivers, vehicles, driverDocs, vehicleDocs] = await Promise.all([
        base44.entities.Driver.list("full_name", 1000),
        base44.entities.Vehicle.list("name", 1000),
        base44.entities.DriverDocument.list("-updated_date", 2000),
        base44.entities.VehicleDocument.list("-updated_date", 2000),
      ]);
      setData({ drivers, vehicles, driverDocs, vehicleDocs });
    } catch (e) { setError(e?.message || "Couldn't load the documents"); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => {
    if (!data) return [];
    const today = grenadaDay();
    const out = [];
    const add = (type, subject, kinds, docs, name) => {
      for (const k of kinds) {
        const doc = docs.find((d) => d.kind === k.id);
        const has = !!doc && (doc.file_uri || doc.expiry_date || doc.document_number);
        const state = has ? expiryState(doc.expiry_date, today) : "missing";
        out.push({ key: `${type}:${subject.id}:${k.id}`, type, id: subject.id, name, kind: k, doc, state, days: has ? daysUntil(doc.expiry_date, today) : null });
      }
    };
    for (const d of data.drivers) add("driver", d, DOC_KINDS, data.driverDocs.filter((x) => x.driver_id === d.id), d.full_name || d.email || "Driver");
    for (const v of data.vehicles) add("vehicle", v, VEHICLE_DOC_KINDS, data.vehicleDocs.filter((x) => x.vehicle_id === v.id), v.name || v.plate_number || "Bus");
    return out.sort((a, b) => ORDER[a.state] - ORDER[b.state] || (a.days ?? 99999) - (b.days ?? 99999) || a.name.localeCompare(b.name));
  }, [data]);

  if (error) return <EmptyState icon={AlertTriangle} title="Couldn't load the documents" action={<Button onClick={load}>Try again</Button>}>{error}</EmptyState>;
  if (!data) return <div className="grid place-items-center py-16"><BusLoader label="Loading documents…" /></div>;

  const count = (s) => rows.filter((r) => r.state === s).length;
  const renew = rows.filter((r) => ["expired", "urgent", "soon"].includes(r.state));
  const shown = view === "renew" ? renew : view === "missing" ? rows.filter((r) => r.state === "missing") : rows.filter((r) => r.state !== "missing");
  const driver = open?.type === "driver" ? data.drivers.find((d) => d.id === open.id) : null;
  const vehicle = open?.type === "vehicle" ? data.vehicles.find((v) => v.id === open.id) : null;

  return (
    <div className="space-y-4">
      <PageIntro>Drivers' licences, badges and insurance, and each bus's insurance, licence, fitness and hire permit. Admins get an email 30 days and 7 days before an expiry date, and on the day.</PageIntro>
      <section aria-label="Documents at a glance" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[["expired", "Expired"], ["urgent", "7 days or less"], ["soon", "Within 30 days"], ["missing", "Missing"]].map(([s, label]) => (
          <div key={s} className="rounded-xl border bg-card px-3 py-2">
            <p className="text-body-sm text-muted-foreground">{label}</p>
            <p className={cn("font-display text-title font-semibold tabular-nums", count(s) && s !== "missing" && (s === "soon" ? "text-warning" : "text-danger"))}>{count(s)}</p>
          </div>
        ))}
      </section>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented label="Show" value={view} onChange={setView} options={[
          { value: "renew", label: "To renew", count: renew.length },
          { value: "all", label: "All dates" },
          { value: "missing", label: "Missing", count: count("missing") },
        ]} />
        <Button variant="outline" className="ml-auto" onClick={load}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
      </div>
      {shown.length === 0 ? (
        <EmptyState icon={FileText} title={view === "renew" ? "Nothing to renew in the next 30 days" : view === "missing" ? "Every paper is on file" : "No expiry dates yet"}>
          {view === "renew" ? "Papers show here 30 days before they expire." : "Add papers from a driver's or bus's Documents."}
        </EmptyState>
      ) : (
        <ul className="divide-y rounded-xl border bg-card" aria-label="Documents">
          {shown.map((r) => {
            const Icon = r.type === "driver" ? Car : Bus;
            return (
              <li key={r.key} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{r.name} <span className="font-normal text-muted-foreground">· {r.kind.label}</span></p>
                  <p className="text-body-sm text-muted-foreground">
                    {r.state === "missing" ? "Not on file" : r.doc.expiry_date ? `Expires ${dayText(r.doc.expiry_date)} (${whenText(r.days)})` : "No expiry date"}
                    {r.doc?.document_number ? ` · ${r.doc.document_number}` : ""}
                  </p>
                </div>
                <span className={cn("rounded-full px-2 py-0.5 text-caption font-medium", STATE[r.state].tone)}>{STATE[r.state].label}</span>
                <Button size="sm" variant="outline" onClick={() => setOpen({ type: r.type, id: r.id })}>{r.state === "missing" ? "Add" : "Open"}</Button>
              </li>
            );
          })}
        </ul>
      )}
      <DriverDocumentsDialog driver={driver} docs={driver ? data.driverDocs.filter((d) => d.driver_id === driver.id) : []} open={!!driver} onOpenChange={(v) => !v && setOpen(null)} onChanged={load} />
      <VehicleDocumentsDialog vehicle={vehicle} docs={vehicle ? data.vehicleDocs.filter((d) => d.vehicle_id === vehicle.id) : []} open={!!vehicle} onOpenChange={(v) => !v && setOpen(null)} onChanged={load} />
    </div>
  );
}
