import { Link, useSearchParams } from "react-router-dom";
import BusArtwork from "@/components/BusArtwork";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { confirmAction } from "@/components/ConfirmHost";
import { Bus, FileSpreadsheet, FileText, History, Images, OctagonAlert, Pencil, Plus, Search, Timer, Trash2, Wrench } from "lucide-react";
import { EmptyState, FocusNote, PageActions, Segmented, StatusChip } from "@/components/admin/kit";
import useAdminFocus from "@/hooks/useAdminFocus";
import { cn } from "@/lib/utils";
import { exportToCSV, exportToPDF } from "@/lib/exporters";
import VehicleHistoryDialog from "./VehicleHistoryDialog";
import VehicleFormDialog from "@/components/VehicleFormDialog";
import { VehicleModelThumb } from "@/components/VehicleModelPicker";
import { getModel, modelIdFor } from "@/lib/vehicleModels";
import VehicleStatusTags from "@/components/admin/VehicleStatusTags";
import { VehicleDocumentsDialog } from "@/components/admin/DriverDocuments";
import { expiryState } from "../../../base44/shared/documentExpiry.ts";

const VEHICLE_COLS = [
  { key: "name", label: "Name" },
  { key: "fleet_number", label: "Vehicle no." },
  { key: "plate_number", label: "Plate" },
  { key: "vin", label: "Chassis (VIN)" },
  { key: "current_odometer", label: "Mileage (km)" },
  { key: "type", label: "Type" },
  { key: "company_name", label: "Company" },
  { key: "driver_name", label: "Driver" },
  { key: "status", label: "Status" },
  { key: "capacity", label: "Seats" },
  { key: "created_date", label: "Created" },
];

const km = (n) => (n == null || n === "" ? null : `${Number(n).toLocaleString()} km`);
const enc = encodeURIComponent;

export default function VehiclesTab({ vehicles, companies, routes, onChange, faults = [], schedules = [], inspectionResults = [] }) {
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [formOpen, setFormOpen] = useState(() => searchParams.get("create") === "1");
  useEffect(() => {
    if (searchParams.get("create") !== "1") return;
    setFormOpen(true);
    const next = new URLSearchParams(searchParams); next.delete("create");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);
  const [editing, setEditing] = useState(null);
  const [historyVehicle, setHistoryVehicle] = useState(null);
  // Each bus's papers (VehicleDocument): a chip when one has expired or ends within 30 days.
  const [vehicleDocs, setVehicleDocs] = useState([]);
  const [docsVehicle, setDocsVehicle] = useState(null);
  const loadDocs = useCallback(() => base44.entities.VehicleDocument.list("-updated_date", 2000).then(setVehicleDocs).catch(() => {}), []);
  useEffect(() => { loadDocs(); }, [loadDocs]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  // The bus (or the driver's buses) picked here or in the Drivers and Driver
  // shifts tabs: shown outlined, and kept when switching tabs.
  const [busFocus, setBusFocus] = useAdminFocus("bus");
  const [driverFocus] = useAdminFocus("driver");
  const focusIds = busFocus ? [busFocus] : driverFocus ? vehicles.filter((v) => v.driver_id === driverFocus).map((v) => v.id) : [];
  const focusKey = focusIds.join(",");
  useEffect(() => {
    if (focusKey) document.getElementById("vehicle-" + focusKey.split(",")[0])?.scrollIntoView?.({ block: "nearest" });
  }, [focusKey]);
  const picked = busFocus ? vehicles.find((v) => v.id === busFocus) : null;
  const pick = (v) => setBusFocus(focusIds.includes(v.id) ? "" : v.id, { driver: focusIds.includes(v.id) ? "" : v.driver_id || "" });

  const openAdd = () => { setEditing(null); setFormOpen(true); };
  const openEdit = (v) => { setEditing(v); setFormOpen(true); };

  const remove = async (v) => {
    if (!(await confirmAction({ title: `Delete ${v.name}?`, description: "Its live tracking stops and it disappears from maps. Trip and inspection history stay." }))) return;
    try {
      await base44.entities.Vehicle.delete(v.id);
      onChange();
    } catch (e) {
      toast({ title: "Couldn't delete vehicle", description: e.message, variant: "destructive" });
    }
  };

  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const routeName = (id) => routes?.find((r) => r.id === id)?.name;
  const openFaults = useMemo(() => {
    const out = {};
    faults.filter((f) => f.status !== "resolved").forEach((f) => { out[f.vehicle_id] = (out[f.vehicle_id] || 0) + 1; });
    return out;
  }, [faults]);
  const serviceDue = useMemo(() => {
    const out = {};
    schedules.filter((x) => x.status === "due" || x.status === "overdue").forEach((x) => { if (out[x.vehicle_id] !== "overdue") out[x.vehicle_id] = x.status; });
    return out;
  }, [schedules]);
  const bucket = (v) => (v.status === "on_trip" ? "on_trip" : v.status === "idle" ? "idle" : "offline");
  const count = (b) => vehicles.filter((v) => bucket(v) === b).length;
  const q = query.trim().toLowerCase();
  const shown = vehicles
    .filter((v) => status === "all" || bucket(v) === status)
    .filter((v) => !q || [v.name, v.plate_number, v.fleet_number, v.vin, v.company_name, v.driver_name, v.driver_email].some((x) => String(x || "").toLowerCase().includes(q)))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));

  return (
    <div>
      <PageActions>
        <Button variant="outline" size="sm" onClick={() => exportToCSV("vehicles", VEHICLE_COLS, vehicles)} disabled={!vehicles.length}>
          <FileSpreadsheet className="h-4 w-4" /> Excel
        </Button>
        <Button variant="outline" size="sm" onClick={() => exportToPDF("vehicles", "Vehicle fleet", VEHICLE_COLS, vehicles)} disabled={!vehicles.length}>
          <FileText className="h-4 w-4" /> PDF
        </Button>
        <Button size="sm" onClick={openAdd}><Plus className="h-4 w-4" /> Add bus</Button>
      </PageActions>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="relative min-w-[220px] flex-1 sm:max-w-sm">
          <span className="sr-only">Search buses</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, plate, VIN, company or driver"
            className="h-10 w-full rounded-xl border border-input bg-card pl-9 pr-3 text-body-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </label>
        <Segmented label="Filter by status" value={status} onChange={setStatus} options={[
          { value: "all", label: "All", count: vehicles.length },
          { value: "on_trip", label: "On trip", count: count("on_trip") },
          { value: "idle", label: "Idle", count: count("idle") },
          { value: "offline", label: "Off duty", count: count("offline") },
        ]} />
      </div>

      {picked && (
        <FocusNote onClear={() => setBusFocus("", { driver: "" })} clearLabel="Clear">
          Picked: <span className="font-semibold">{picked.name}</span>{picked.driver_name ? <> · driver {picked.driver_name}</> : ""}. Drivers and Driver shifts open on it too.
        </FocusNote>
      )}
      {vehicles.length === 0 ? (
        <EmptyState icon={Bus} title="No buses yet" action={<Button size="sm" onClick={openAdd}><Plus className="h-4 w-4" /> Add your first bus</Button>}>
          Add a bus or taxi to start tracking it.
        </EmptyState>
      ) : shown.length === 0 ? (
        <EmptyState icon={Search} title="No buses match">Try another search or filter.</EmptyState>
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {shown.map((v) => {
            const details = [v.fleet_number && `No. ${v.fleet_number}`, v.plate_number, km(v.current_odometer)].filter(Boolean);
            const nFaults = openFaults[v.id] || 0;
            const due = serviceDue[v.id];
            const on = focusIds.includes(v.id);
            const driverName = v.driver_name || v.driver_email;
            const driverCell = v.driver_id
              ? <Link to={`/admin/drivers?driver=${enc(v.driver_id)}&bus=${enc(v.id)}`} className="pointer-events-auto underline-offset-4 hover:underline" aria-label={`Open driver ${driverName || ""} of ${v.name}`}>{driverName || "Open driver"}</Link>
              : driverName || <Link to={`/admin/drivers?bus=${enc(v.id)}`} className="pointer-events-auto font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground" aria-label={`Assign a driver to ${v.name}`}>Assign a driver</Link>;
            return (
              <li key={v.id} id={"vehicle-" + v.id} aria-current={on ? "true" : undefined} className={cn("relative isolate flex flex-col rounded-2xl border border-border bg-card", on && "ring-2 ring-ring")}>
                <Link to={`/vehicle/${enc(v.id)}`} aria-label={`View ${v.name} bus information`}
                  className="absolute inset-0 z-0 rounded-2xl hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                <div className="pointer-events-none relative z-10 flex items-start gap-3 p-4">
                  <div className="shrink-0 rounded-xl bg-secondary" title={getModel(modelIdFor(v)).label}>
                    {v.image_url ? <BusArtwork vehicle={v} width={90} loading="lazy" className="h-16 w-24" alt={`${v.name} artwork`} /> : <VehicleModelThumb model={modelIdFor(v)} size={60} />}
                  </div>
                  <div className="min-w-0 flex-1">
                    {/* The name gets its own line, so a long name or the tags never hide it. */}
                    <h2 className="min-w-0 break-words text-title-sm font-bold leading-tight">
                      {v.name}
                    </h2>
                    <VehicleStatusTags vehicle={v} now={now} className="mt-1" />
                    <p className="truncate text-body-sm text-muted-foreground">{details.join(" · ") || "No details yet"}</p>
                    {v.vin && <p className="truncate text-caption text-muted-foreground">VIN {v.vin}</p>}
                  </div>
                </div>
                <dl className="pointer-events-none relative z-10 grid grid-cols-3 gap-3 border-t border-border px-4 py-3 text-body-sm">
                  {[["Company", v.company_name || "None"], ["Driver", driverCell], ["Route", v.route_id && routeName(v.route_id) ? <Link to={`/admin/route-planner?route=${enc(v.route_id)}`} className="pointer-events-auto underline-offset-4 hover:underline" aria-label={`Open route ${routeName(v.route_id)} of ${v.name}`}>{routeName(v.route_id)}</Link> : "None"]].map(([k, val]) => (
                    <div key={k} className="min-w-0">
                      <dt className="text-caption text-muted-foreground">{k}</dt>
                      <dd className="break-words font-semibold">{typeof val === "string" ? val.replace(/\//g, "/\u200b") : val}</dd>
                    </div>
                  ))}
                </dl>
                <div className="pointer-events-none relative z-10 mt-auto flex flex-wrap items-center gap-2 border-t border-border px-3 py-2">
                  {nFaults > 0 && <StatusChip tone="danger" dot={false}><OctagonAlert className="h-3.5 w-3.5" aria-hidden="true" />{nFaults} open fault{nFaults === 1 ? "" : "s"}</StatusChip>}
                  {due && <StatusChip tone={due === "overdue" ? "danger" : "warning"} dot={false}><Wrench className="h-3.5 w-3.5" aria-hidden="true" />Service {due}</StatusChip>}
                  {(() => {
                    const states = vehicleDocs.filter((d) => d.vehicle_id === v.id).map((d) => expiryState(d.expiry_date));
                    const expired = states.filter((x) => x === "expired").length, soon = states.filter((x) => x === "urgent" || x === "soon").length;
                    return (
                      <Button type="button" variant="outline" size="sm" className={`pointer-events-auto ${expired ? "border-danger text-danger" : soon ? "border-warning text-warning" : ""}`} onClick={() => setDocsVehicle(v)} aria-label={`Documents for ${v.name}`}>
                        <FileText className="mr-1.5 h-4 w-4" aria-hidden="true" />{expired ? `${expired} expired` : soon ? `${soon} ending soon` : "Documents"}
                      </Button>
                    );
                  })()}
                  <Button type="button" variant="outline" size="sm" className="pointer-events-auto"
                    aria-pressed={on} title={on ? "Unpick this bus" : "Pick this bus for the other tabs"} onClick={() => pick(v)}>
                    {on ? "Picked" : "Pick for other tabs"}
                  </Button>
                  <Button variant="outline" size="sm" asChild>
                    <Link to={"/vehicle/" + encodeURIComponent(v.id) + "?tab=studio"} className="pointer-events-auto" aria-label={`Open 360 degree photo viewer for ${v.name}`}>
                      <Images className="mr-1.5 h-4 w-4" aria-hidden="true" /> 360° View
                    </Link>
                  </Button>
                  <Button variant="outline" size="sm" asChild>
                    <Link to={`/admin/shifts?bus=${enc(v.id)}`} className="pointer-events-auto" aria-label={`Shifts on ${v.name}`}>
                      <Timer className="mr-1.5 h-4 w-4" aria-hidden="true" /> Shifts
                    </Link>
                  </Button>
                  <span className="ml-auto flex items-center">
                    <Button variant="ghost" size="icon" className="pointer-events-auto" onClick={() => setHistoryVehicle(v)} aria-label={`History of ${v.name}`} title="History"><History className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" className="pointer-events-auto" onClick={() => openEdit(v)} aria-label={`Edit ${v.name}`} title="Edit"><Pencil className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" className="pointer-events-auto text-danger hover:text-danger" onClick={() => remove(v)} aria-label={`Delete ${v.name}`} title="Delete"><Trash2 className="h-4 w-4" /></Button>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <VehicleDocumentsDialog vehicle={docsVehicle} docs={docsVehicle ? vehicleDocs.filter((d) => d.vehicle_id === docsVehicle.id) : []} open={!!docsVehicle} onOpenChange={(o) => !o && setDocsVehicle(null)} onChanged={loadDocs} />
      <VehicleFormDialog open={formOpen} onOpenChange={setFormOpen} vehicle={editing} companies={companies} routes={routes} onSaved={onChange} />
      <VehicleHistoryDialog
        vehicle={historyVehicle}
        open={!!historyVehicle}
        onOpenChange={(o) => !o && setHistoryVehicle(null)}
        faults={faults}
        schedules={schedules}
        inspectionResults={inspectionResults}
      />
    </div>
  );
}
