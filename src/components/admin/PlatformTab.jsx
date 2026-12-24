import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, Bug, RefreshCw, Tablet, Wifi } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { EmptyState, Kpi, KpiRow, PageIntro, Panel, Segmented, StatusChip } from "@/components/admin/kit";
import PlatformBills from "@/components/admin/PlatformBills";
import PlatformAlerts from "@/components/admin/PlatformAlerts";
import PlatformHealth from "@/components/admin/PlatformHealth";
import BusLoader from "@/components/BusLoader";
import { IT_SUPPORT_EMAIL } from "../../../base44/shared/contactEmails.ts";
import { errorSummary, healthLevel, tabletSummary } from "@/lib/platformOverview";

const LEVEL = {
  ok: { tone: "success", text: "All clear" },
  watch: { tone: "warning", text: "Worth a look" },
  problem: { tone: "danger", text: "Needs attention" },
};
const ago = (at) => {
  if (!at) return "never reported";
  const m = Math.round((Date.now() - at) / 60000);
  return m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

// Main admins only (see MAIN_ADMIN_SECTIONS). One page that says whether anything needs the owner's attention,
// from the tablets and error reports Admin already collects. Services, bills and calls are added here next.
function Overview({ onOpen }) {
  const [devices, setDevices] = useState(null), [errors, setErrors] = useState(null), [failed, setFailed] = useState(false), [loadedAt, setLoadedAt] = useState(0);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [d, e] = await Promise.all([
        base44.entities.KioskDevice.list("-created_date", 500),
        base44.entities.ClientError.list("-created_date", 1000).catch(() => []),
      ]);
      setDevices(d); setErrors(e); setLoadedAt(Date.now());
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { void load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);

  const tablets = useMemo(() => tabletSummary(devices || []), [devices]);
  const errs = useMemo(() => errorSummary(errors || []), [errors]);

  if (failed && !devices) return <EmptyState icon={Activity} title="Couldn't load the platform overview" action={<Button onClick={load}><RefreshCw className="h-4 w-4" /> Try again</Button>}>Check the connection and try again.</EmptyState>;
  if (!devices) return <BusLoader className="py-12" />;
  const level = LEVEL[healthLevel(tablets, errs)];

  return (
    <div className="space-y-4">
      <PageIntro>The state of the whole platform at a glance: the bus tablets and the errors people hit. Refreshes every minute. Services, bills and phone alerts are being added here.</PageIntro>
      <div className="flex flex-wrap items-center gap-3">
        <StatusChip tone={level.tone}>{level.text}</StatusChip>
        <span className="text-body-sm text-muted-foreground">Updated {new Date(loadedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
        <Button variant="outline" size="sm" onClick={load}><RefreshCw className="h-4 w-4" /> Refresh</Button>
        <a className="text-body-sm font-semibold text-primary hover:underline" href={`mailto:${IT_SUPPORT_EMAIL}?subject=${encodeURIComponent("McSween platform issue")}`}>Email IT support · {IT_SUPPORT_EMAIL}</a>
      </div>
      <KpiRow>
        <Kpi icon={Wifi} label="Tablets online" value={`${tablets.online} of ${tablets.total - tablets.unpaired}`} tone={tablets.online === 0 && tablets.total ? "danger" : undefined} detail="Reported in the last 10 minutes" />
        <Kpi icon={Tablet} label="Quiet tablets" value={tablets.stale + tablets.silent} tone={tablets.stale + tablets.silent ? "warning" : undefined} detail="Not reporting" />
        <Kpi icon={Bug} label="Errors this hour" value={errs.lastHour} tone={errs.lastHour >= 5 ? "warning" : undefined} detail={`${errs.lastDay} in the last 24 hours`} />
        <Kpi icon={AlertTriangle} label="Open errors" value={errs.open} detail="Not marked fixed" />
      </KpiRow>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Tablets that are not reporting" description="Longest quiet first." actions={<Button variant="outline" size="sm" onClick={() => onOpen("kiosks")}>Open tablets</Button>}>
          {tablets.offline.length === 0 ? <p className="p-4 text-body-sm text-muted-foreground">Every paired tablet has reported recently.</p> : (
            <ul className="divide-y divide-border">
              {tablets.offline.slice(0, 12).map((t) => <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-body-sm"><span className="truncate font-semibold">{t.name}</span><span className="shrink-0 text-muted-foreground">{ago(t.at)}</span></li>)}
            </ul>
          )}
        </Panel>
        <Panel title="App versions on tablets" description="Which version each reporting tablet runs." actions={tablets.updateAvailable ? <StatusChip tone="warning">{tablets.updateAvailable} can update</StatusChip> : null}>
          {Object.keys(tablets.versions).length === 0 ? <p className="p-4 text-body-sm text-muted-foreground">No tablet has reported a version yet.</p> : (
            <ul className="divide-y divide-border">
              {Object.entries(tablets.versions).sort((a, b) => b[1] - a[1]).map(([v, n]) => <li key={v} className="flex items-center justify-between gap-3 px-4 py-2.5 text-body-sm"><span>{v}</span><span className="text-muted-foreground">{n} tablet{n === 1 ? "" : "s"}</span></li>)}
            </ul>
          )}
        </Panel>
        <Panel title="Commonest errors, last 24 hours" description="Open errors only." actions={<Button variant="outline" size="sm" onClick={() => onOpen("app-errors")}>Open app errors</Button>}>
          {errs.top.length === 0 ? <p className="p-4 text-body-sm text-muted-foreground">No open errors in the last 24 hours.</p> : (
            <ul className="divide-y divide-border">
              {errs.top.map((e) => <li key={e.message} className="flex items-center justify-between gap-3 px-4 py-2.5 text-body-sm"><span className="min-w-0 truncate">{e.message}</span><span className="shrink-0 font-semibold">{e.count}</span></li>)}
            </ul>
          )}
        </Panel>
        <Panel title="Errors by part of the app" description="Open errors, last 24 hours.">
          {Object.keys(errs.byArea).length === 0 ? <p className="p-4 text-body-sm text-muted-foreground">Nothing to show.</p> : (
            <ul className="divide-y divide-border">
              {Object.entries(errs.byArea).sort((a, b) => b[1] - a[1]).map(([a, n]) => <li key={a} className="flex items-center justify-between gap-3 px-4 py-2.5 text-body-sm"><span>{a}</span><span className="font-semibold">{n}</span></li>)}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

const TABS = [{ value: "overview", label: "Overview" }, { value: "health", label: "Services & users" }, { value: "bills", label: "Bills & renewals" }, { value: "alerts", label: "Alerts" }];
export default function PlatformTab({ onOpen = () => {} }) {
  const [tab, setTab] = useState("overview");
  return (
    <div className="space-y-4">
      <Segmented label="Platform sections" value={tab} onChange={setTab} options={TABS} />
      {tab === "overview" && <Overview onOpen={onOpen} />}
      {tab === "health" && <PlatformHealth />}
      {tab === "bills" && <PlatformBills />}
      {tab === "alerts" && <PlatformAlerts />}
    </div>
  );
}
