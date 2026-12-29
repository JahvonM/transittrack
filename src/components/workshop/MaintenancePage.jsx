import React, { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { AlertTriangle, BookOpenCheck, Calendar, CalendarClock, ClipboardList, History, ListChecks, ShieldCheck, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import BusLoader from "@/components/BusLoader";
import { EmbeddedLayout } from "@/components/AppLayout";
import { NestedPage } from "@/components/admin/kit";
import ServiceQueueTab from "@/components/admin/ServiceQueueTab";
import FaultsTab from "@/components/admin/FaultsTab";
import MaintenanceScheduleTab from "@/components/admin/MaintenanceScheduleTab";
import MaintenanceCalendarTab from "@/components/admin/MaintenanceCalendarTab";
import InspectionTemplatesTab from "@/components/admin/InspectionTemplatesTab";
import InspectionHistoryTab from "@/components/admin/InspectionHistoryTab";
import { Notice, ScreenBar, Tile, useWorkshop } from "@/components/workshop/kit";
import { DATASETS, PAGE } from "@/lib/adminData";
import { maintenanceFor, maintenancePath, maintenanceSection } from "@/lib/workshopMaintenance";

// Workshop → Maintenance: the screens that were Admin's Maintenance group,
// the same screens with the same data, now beside the jobs, parts and
// service. /workshop/maintenance lists them; /workshop/maintenance/<id> opens one.

export const MAINTENANCE_ICONS = {
  faults: AlertTriangle, service: Wrench, schedule: CalendarClock, calendar: Calendar, "inspection-history": History,
  "service-history": ClipboardList, "safety-standards": ShieldCheck, templates: ListChecks, "incident-reports": BookOpenCheck,
};

// Full pages, shown without their own page frame.
const PAGES = {
  "service-history": lazy(() => import("@/pages/ServiceHistory")),
  "incident-reports": lazy(() => import("@/pages/IncidentReports")),
  "safety-standards": lazy(() => import("@/pages/SafetyStandards")),
};
// What each of the other screens needs, from the same loaders Admin uses.
const NEEDS = {
  service: ["serviceQueue"],
  faults: ["faults"],
  schedule: ["schedules", "vehicles"],
  calendar: ["schedules", "vehicles"],
  templates: ["templates", "companies", "vehicles"],
  "inspection-history": ["inspectionResults", "vehicles"],
};

const CRUMBS = [{ to: "/workshop", label: "Workshop" }, { to: "/workshop/maintenance", label: "Maintenance" }];

export function MaintenanceList() {
  const { isAdmin } = useWorkshop();
  return (
    <>
      <ScreenBar crumbs={[{ to: "/workshop", label: "Workshop" }, { label: "Maintenance" }]} title="Maintenance" subtitle="Faults, inspections, services and safety" />
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {maintenanceFor(isAdmin).map((s) => (
          <li key={s.id}><Tile to={maintenancePath(s.id)} icon={MAINTENANCE_ICONS[s.id]} title={s.label} lines={[s.detail]} /></li>
        ))}
      </ul>
    </>
  );
}

export default function MaintenanceSection() {
  const { section: id } = useParams();
  const { isAdmin, vehicles, put } = useWorkshop();
  const section = maintenanceSection(id);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const needs = NEEDS[id];

  const load = useCallback(async () => {
    if (!needs) return;
    setFailed(false);
    try {
      const lists = await Promise.all(needs.map((k) => DATASETS[k].load()));
      const next = Object.fromEntries(needs.map((k, i) => [k, Array.isArray(lists[i]) ? lists[i] : []]));
      setData(next);
      if (next.serviceQueue) setMore(next.serviceQueue.length >= PAGE);
    } catch {
      setFailed(true);
    }
  }, [id]);
  useEffect(() => { setData(null); load(); }, [load]);

  // The service queue loads a page at a time, as in Admin.
  const loadMore = async () => {
    setBusy(true);
    try {
      const page = await DATASETS.serviceQueue.page(data.serviceQueue.length);
      setData((d) => ({ ...d, serviceQueue: [...d.serviceQueue, ...(page || [])] }));
      setMore((page || []).length >= PAGE);
    } finally {
      setBusy(false);
    }
  };

  if (!section || (section.adminOnly && !isAdmin)) return <Navigate to="/workshop/maintenance" replace />;
  const Page = PAGES[id];
  const bar = <ScreenBar crumbs={[...CRUMBS, { label: section.label }]} title={section.label} subtitle={section.detail} />;

  if (Page) {
    return (
      <>
        {bar}
        <EmbeddedLayout.Provider value={true}>
          <Suspense fallback={<BusLoader className="py-12" />}><Page /></Suspense>
        </EmbeddedLayout.Provider>
      </>
    );
  }
  return (
    <>
      {bar}
      {failed && (
        <Notice tone="danger" action={<Button variant="outline" className="h-12 rounded-lg bg-card" onClick={load}>Try again</Button>}>
          Couldn't load {section.label.toLowerCase()}. Check the connection.
        </Notice>
      )}
      {!data && !failed && <BusLoader className="py-12" />}
      {data && (
        <NestedPage>
          {id === "service" && <ServiceQueueTab inspections={data.serviceQueue} onChange={load} hasMore={more} loadingMore={busy} onLoadMore={loadMore} />}
          {id === "faults" && <FaultsTab faults={data.faults} vehicles={vehicles.filter((v) => v.kind === "bus")} onReported={(saved) => put("faults", saved)} onChange={load} />}
          {id === "schedule" && <MaintenanceScheduleTab schedules={data.schedules} vehicles={data.vehicles} onChange={load} />}
          {id === "calendar" && <MaintenanceCalendarTab schedules={data.schedules} vehicles={data.vehicles} />}
          {id === "templates" && <InspectionTemplatesTab templates={data.templates} companies={data.companies} vehicles={data.vehicles} onChange={load} />}
          {id === "inspection-history" && <InspectionHistoryTab results={data.inspectionResults} vehicles={data.vehicles} onChange={load} />}
        </NestedPage>
      )}
    </>
  );
}
