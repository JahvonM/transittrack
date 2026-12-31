import { ChoiceSelect } from "@/components/ui/choice-picker";
import React, { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Bus, ChevronRight, CircleCheck, Gauge, MapPinOff, OctagonAlert, SatelliteDish, Search, Siren, Smartphone, Plus, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";
import { base44 } from "@/api/base44Client";
import { computeOccupancyByVehicle } from "@/lib/occupancy";
import { freshnessOf, formatAge } from "@/components/system/status";
import RecentActivityFeed from "@/components/admin/RecentActivityFeed";
import BusArtwork from "@/components/BusArtwork";

import { adminTabletHealth } from "@/lib/adminTabletHealth";
import { PageActions } from "@/components/admin/kit";
import { RemoveMenu, useFeedHidden } from "@/components/admin/RemoveMenu";
import { Button } from "@/components/ui/button";
import { useOperator } from "@/hooks/useOperator";
import { OperatorPicker } from "@/components/admin/OperatorSwitch";
import { Settings2 } from "lucide-react";
import { IncidentsPanel, Panel, QuickLinksPanel, TodayRunsPanel, UpcomingJobsPanel } from "@/components/admin/OverviewExtras";
import { DEFAULT_DASHBOARD, DEFAULT_LINKS, cleanDashboard } from "../../../base44/shared/dashboardLayout.ts";

const CustomiseDashboard = lazy(() => import("@/components/admin/CustomiseDashboard"));
const FaultReportSheet = lazy(() => import("@/components/FaultReportSheet"));

const LiveTransitMap = lazy(() => import("@/components/map3d/LiveTransitMap"));

// One status word for a bus, for staff (emergencies included).
export function fleetStatus(v, now = Date.now()) {
  if (v.status === "emergency") return { key: "sos", label: "SOS", tone: "danger" };
  if (v.status === "maintenance") return { key: "out", label: "Maintenance", tone: "warning" };
  if (v.status === "offline") return { key: "idle", label: "Offline", tone: "offline" };
  if (v.in_service === false) return { key: "out", label: "Out of service", tone: "warning" };
  if (!v.tracking_active || v.current_lat == null) return { key: "idle", label: "Not tracking", tone: "offline" };
  const f = freshnessOf(v.last_location_update, { now });
  if (f.state === "lost" || f.state === "unknown") return { key: "lost", label: "Signal lost", tone: "warning" };
  if (v.status === "speeding") return { key: "speed", label: "Speeding", tone: "danger" };
  if (f.state === "stale") return { key: "stale", label: "Location delayed", tone: "warning" };
  return { key: "live", label: "On route", tone: "success" };
}

const PILL = {
  success: "text-success", warning: "text-warning", danger: "text-danger", offline: "text-muted-foreground", info: "text-info",
};
const DOT = { success: "bg-success", warning: "bg-warning", danger: "bg-danger", offline: "bg-offline", info: "bg-info" };

export function StatusPill({ status }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 text-body-sm font-semibold", PILL[status.tone])}>
      <span className={cn("h-2 w-2 rounded-full", DOT[status.tone], status.key === "live" && "tt-live-pulse text-success")} aria-hidden="true" />
      {status.label}
    </span>
  );
}

// The main numbers, as frosted cards on the photo. Only a count that needs
// action (faults, tablets) takes a colour.
export function Stat({ tone, value, label, detail, onClick }) {
  return (
    <button type="button" onClick={onClick} className={cn("tt-admin-tile", tone && "tt-admin-tile-" + tone)}>
      <span className="tt-admin-tile-value">{value}</span>
      <span>
        <span className="tt-admin-tile-label">{label}</span>
        {detail && <span className="tt-admin-tile-detail">{detail}</span>}
      </span>
    </button>
  );
}

// The day, in Grenada.
const today = (now) => new Date(now).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", timeZone: "America/Grenada" });
const COLOUR = { success: "hsl(var(--success))", warning: "hsl(var(--warning))", danger: "hsl(var(--danger))", offline: "hsl(var(--muted-foreground) / .55)", info: "hsl(var(--info))" };

// "Fleet by status": how the buses split, as tick bars.
const SPLIT = [
  { key: "live", label: "On route", keys: ["live", "speed"], tone: "success", icon: Bus },
  { key: "stale", label: "Location delayed", keys: ["stale"], tone: "warning", icon: SatelliteDish },
  { key: "lost", label: "Signal lost", keys: ["lost"], tone: "warning", icon: SatelliteDish },
  { key: "idle", label: "Not tracking", keys: ["idle"], tone: "offline", icon: MapPinOff },
  { key: "out", label: "Off the road", keys: ["out"], tone: "warning", icon: Wrench },
  { key: "sos", label: "SOS", keys: ["sos"], tone: "danger", icon: Siren },
];
// The bus table's filters.
const FILTERS = [
  { key: "all", label: "All", keys: null },
  { key: "live", label: "On route", keys: ["live", "speed"] },
  { key: "delayed", label: "Delayed", keys: ["stale", "lost"] },
  { key: "off", label: "Off the road", keys: ["idle", "out"] },
  { key: "alerts", label: "Alerts", keys: ["sos", "speed"] },
];
const RANK = { sos: 0, speed: 1, lost: 2, stale: 3, out: 4, live: 5, idle: 6 };


export default function AdminOverview({ vehicles=[], routes=[], trips=[], faults=[], schedules=[], companies=[], kiosks=[], kiosksReady=false, checkIns=[], checkInsReady=false, onNavigate, onFaultReported, tools }) {
 const occupancy=useMemo(()=>computeOccupancyByVehicle(checkIns),[checkIns]);
 const occupancyReady=checkInsReady;
 const [scope,setScope]=useState("all");
 // The layout: this admin's own, else the office's, else the app's.
 const operatorInfo=useOperator();
 const {operator,my_dashboard:mine,can_edit_look:canEditLook}=operatorInfo;
 const layout=cleanDashboard(mine)||cleanDashboard(operator?.dashboard)||{sections:DEFAULT_DASHBOARD,links:DEFAULT_LINKS};
 const [customising,setCustomising]=useState(false);
 const [reporting,setReporting]=useState(false);
 const [filter,setFilter]=useState("all");
 const [query,setQuery]=useState("");
 // Needs attention: hidden on this device until the alert changes (never an SOS).
 const attentionHidden=useFeedHidden("needs_attention");
 // Staff runs full in the next 7 days (staffSchedule bus_loads), asked once.
 const [loads,setLoads]=useState([]);
 useEffect(()=>{let live=true;base44.functions.invoke("staffSchedule",{action:"bus_loads",days:7}).then(({data})=>{if(live)setLoads(data?.companies||[]);}).catch(()=>{});return()=>{live=false;};},[]);
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),30000);return()=>clearInterval(timer);},[]);
 const fleet=vehicles.filter(v=>scope==="all"||v.company_id===scope);
 const ids=new Set(fleet.map(v=>v.id));
 const belongs=row=>scope==="all"||row.company_id===scope||ids.has(row.vehicle_id);
 const devices=kiosks.filter(belongs);
 const statuses=useMemo(()=>Object.fromEntries(vehicles.map(v=>[v.id,fleetStatus(v,now)])),[vehicles,now]);
 const tabletStates=useMemo(()=>Object.fromEntries(kiosks.map(d=>[d.id,adminTabletHealth(d,now)])),[kiosks,now]);
 const keyOf=v=>statuses[v.id].key;
 const signal=fleet.filter(v=>["lost","stale"].includes(keyOf(v)));
 const sos=fleet.filter(v=>v.status==="emergency");
 const onTrip=fleet.filter(v=>v.status==="on_trip");
 const inService=fleet.filter(v=>keyOf(v)!=="out");
 const openFaults=faults.filter(belongs).filter(f=>f.status!=="resolved");
 const due=schedules.filter(belongs).filter(s=>["due","overdue"].includes(s.status));
 const needsTablets=devices.filter(d=>tabletStates[d.id]?.attention);
 const onBoard=fleet.reduce((n,v)=>n+(occupancy[v.id]||0),0);
 const nameOf=id=>fleet.find(v=>v.id===id)?.name;
 const companyOf=row=>row.company_name||companies.find(c=>c.id===row.company_id)?.name||"Unassigned company";
 const routeOf=v=>routes.find(r=>r.id===v.route_id);
 const age=iso=>formatAge(freshnessOf(iso,{now}).ageMs)||"No report";
 const ordered=[...fleet].sort((a,b)=>(RANK[keyOf(a)]-RANK[keyOf(b)])||String(a.name).localeCompare(String(b.name),undefined,{numeric:true}));
 const words=query.trim().toLowerCase();
 const matches=v=>!words||[v.name,v.plate_number,v.fleet_number,v.driver_name,routeOf(v)?.name,companyOf(v)].some(t=>String(t||"").toLowerCase().includes(words));
 const shown=ordered.filter(matches);
 const filterOf=key=>FILTERS.find(f=>f.key===key);
 const inFilter=(v,key=filter)=>{const f=filterOf(key);return !f?.keys||f.keys.includes(keyOf(v));};
 const rows=shown.filter(v=>inFilter(v));
 const onRoad=inService.filter(v=>["live","stale","speed"].includes(keyOf(v))).length;
 const alerts=[
  ...sos.map(v=>({id:"sos-"+v.id,vehicle:v,icon:Siren,title:v.name+": SOS",detail:v.driver_name||companyOf(v),go:"fleet",action:"View fleet",tone:"danger"})),
  ...fleet.filter(v=>keyOf(v)==="speed").map(v=>({id:"speed-"+v.id,vehicle:v,icon:Gauge,title:v.name+": speeding",detail:v.driver_name||companyOf(v),go:"fleet",action:"View fleet",tone:"danger"})),
  ...openFaults.map(f=>({id:"fault-"+f.id,vehicle:fleet.find(v=>v.id===f.vehicle_id),icon:OctagonAlert,title:[f.vehicle_name||nameOf(f.vehicle_id),f.title||"Open fault"].filter(Boolean).join(" · "),detail:f.severity ? f.severity+" priority" : "Open fault",go:"faults",action:"Review fault",tone:f.severity==="critical"?"danger":"warning"})),
  ...due.map(m=>({id:"due-"+m.id,vehicle:fleet.find(v=>v.id===m.vehicle_id),icon:Wrench,title:[m.vehicle_name||nameOf(m.vehicle_id),m.service_type||"Maintenance"].filter(Boolean).join(" · "),detail:m.status==="overdue"?"Maintenance overdue":"Maintenance due",go:"schedule",action:"Maintenance",tone:"warning"})),
  ...needsTablets.map(d=>({id:"tablet-"+d.id,icon:Smartphone,title:d.label||d.name||d.vehicle_name||"Tablet",detail:tabletStates[d.id].label,go:"kiosks",action:"View tablet",tone:"warning"})),
  ...loads.filter(c=>scope==="all"||c.company_id===scope).map(c=>({c,full:c.runs.filter(r=>r.level!=="nearly")})).filter(x=>x.full.length).map(({c,full})=>({id:"loads-"+c.company_id,icon:Bus,title:`${full.length} staff run${full.length===1?"":"s"} full in the next 7 days`,detail:`${c.company_name}: ${full[0].bus_name}, ${new Date(full[0].date+"T12:00:00Z").toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short",timeZone:"UTC"})} (${full[0].booked} booked, ${full[0].seats} seats)`,go:"staff-schedule",action:"Staff schedule",tone:"warning"})),
  ...signal.filter(v=>keyOf(v)==="lost").map(v=>({id:"lost-"+v.id,vehicle:v,icon:SatelliteDish,title:v.name+": signal lost",detail:"Last fix "+age(v.last_location_update),go:"fleet",action:"View fleet",tone:"warning"})),
 ];
 const alertKey=a=>[a.id,a.title,a.detail].join("|");
 const shownAlerts=alerts.filter(a=>a.id.startsWith("sos-")||!attentionHidden.isHidden(alertKey(a)));
 const tabletRows=[...devices].sort((a,b)=>Number(tabletStates[b.id]?.attention)-Number(tabletStates[a.id]?.attention)).slice(0,6);
 const totals=[["on board",occupancyReady?onBoard:"—","checkins"],["active trips",trips.filter(belongs).length,"trips"],["signal issues",signal.length,"fleet"],["maintenance due",due.length,"schedule"]];
 const split=SPLIT.filter(s=>s.key!=="sos"||sos.length).map(s=>({...s,n:fleet.filter(v=>s.keys.includes(keyOf(v))).length}));
 // One sentence for the photo strip: how much of the fleet is out, and
 // whether anything needs the admin.
 const summary=[
  inService.length?`${onRoad} of ${inService.length} ${inService.length===1?"bus":"buses"} in service ${onRoad===1?"is":"are"} on the road.`:"No buses in service yet.",
  alerts.length?`${alerts.length} ${alerts.length===1?"thing needs":"things need"} you.`:"Nothing needs you right now.",
 ].join(" ");

 // The sections under the banner, in the order this office (or this admin)
 // chose: Admin → Overview → Customise.
 const section=id=>{switch(id){
  case "map": return <>
   <Panel title="Live fleet" go={()=>onNavigate("fleet")} goLabel="Open live fleet" className="tt-admin-map-panel overflow-hidden h-full"
    extra={<label className="tt-admin-map-search">
      <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="sr-only">Find a bus</span>
      <input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Find a bus, plate or driver" className="min-w-0 flex-1 bg-transparent text-body-sm outline-none placeholder:text-muted-foreground" />
     </label>}>
    <div className="p-2 pt-0">
     <Suspense fallback={<div className="tt-admin-map h-[440px] animate-pulse rounded-xl bg-muted" />}><LiveTransitMap variant="page" className="tt-admin-map h-[440px] rounded-xl" vehicles={shown.filter(v=>v.current_lat!=null&&v.current_lng!=null)} routes={routes} label="Fleet map" /></Suspense>
    </div>
    <p className="px-5 pb-3 pt-1 text-xs text-muted-foreground">Latest recorded positions. Delayed or missing reports show in the list below.</p>
   </Panel>
  </>;
  case "attention": return <>
    <Panel title="Needs attention" go={()=>onNavigate("health")} goLabel="Fleet health">
     <div className="tt-admin-alert-list px-4 pb-4 space-y-2">
      {shownAlerts.slice(0,4).map(a=>{const Icon=a.icon;return <div key={a.id} className="flex items-center gap-1">
       <button type="button" onClick={()=>onNavigate(a.go)} className="tt-admin-attention-row min-w-0 flex-1">
       <span className={cn("tt-admin-attention-icon",a.tone==="danger"?"text-danger":"text-warning")}><Icon className="w-5 h-5" aria-hidden="true" /></span>
       <span className="min-w-0 flex-1"><strong className="block break-words text-body-sm">{a.title}</strong><span className={cn("block text-caption mt-0.5",a.tone==="danger"?"text-danger":"text-warning")}>{a.detail}</span></span>
       <span className="tt-admin-attention-action">{a.action}<ChevronRight className="w-4 h-4" aria-hidden="true" /></span>
       </button>
       {!a.id.startsWith("sos-")&&<RemoveMenu label="this alert" canDelete={false} onHide={()=>attentionHidden.hide(alertKey(a))} />}
      </div>})}
      {attentionHidden.count>0&&alerts.length!==shownAlerts.length&&<button type="button" onClick={attentionHidden.showAll} className="text-caption font-semibold text-muted-foreground hover:text-foreground">Show {alerts.length-shownAlerts.length} hidden</button>}
      {!shownAlerts.length&&<p className="flex gap-2 items-center py-6 text-sm text-muted-foreground"><CircleCheck className="w-5 h-5 text-success" aria-hidden="true" />No issues in the loaded fleet records.</p>}
      {shownAlerts.length>4&&<button type="button" onClick={()=>onNavigate("health")} className="text-caption font-semibold text-muted-foreground hover:text-foreground">{shownAlerts.length-4} more in Fleet health</button>}
      {!kiosksReady&&<p role="status" className="text-sm text-warning">Tablet health could not be loaded.</p>}
     </div>
    </Panel>
  </>;
  case "by_status": return <>
    <Panel title="Fleet by status" go={()=>onNavigate("vehicles")} goLabel="View vehicles">
     <div className="px-5 pb-5">
      <div className="tt-admin-split-bar" aria-hidden="true">{split.filter(s=>s.n>0).map(s=><span key={s.key} style={{ flexGrow: s.n, background: COLOUR[s.tone] }} />)}</div>
      <ul className="mt-3 space-y-0.5">
       {split.map(s=>{const Icon=s.icon;return <li key={s.key}>
        <button type="button" onClick={()=>{setFilter(FILTERS.find(f=>f.keys?.some(k=>s.keys.includes(k)))?.key||"all");document.getElementById("tt-admin-buses")?.scrollIntoView({block:"nearest",behavior:"smooth"});}} className="tt-admin-split-row">
         <span className="tt-admin-split-swatch" style={{ background: COLOUR[s.tone] }} aria-hidden="true" />
         <Icon className={cn("h-4 w-4 shrink-0",PILL[s.tone])} aria-hidden="true" />
         <span className="flex-1 truncate">{s.label}</span>
         <strong className="w-8 text-right tabular-nums">{s.n}</strong>
         <span className="w-10 text-right text-caption tabular-nums text-muted-foreground">{fleet.length?Math.round(100*s.n/fleet.length):0}%</span>
        </button>
       </li>;})}
      </ul>
     </div>
    </Panel>
  </>;
  case "fleet_status": return <>
   <Panel title="Fleet status" go={()=>onNavigate("vehicles")} goLabel="View vehicles"
    extra={<div role="group" aria-label="Show buses" className="tt-admin-segments">{FILTERS.map(f=>{const n=f.keys?shown.filter(v=>f.keys.includes(keyOf(v))).length:shown.length;return <button key={f.key} type="button" aria-pressed={filter===f.key} onClick={()=>setFilter(f.key)}>{f.label}<span className="tabular-nums">{n}</span></button>;})}</div>}>
    <div id="tt-admin-buses" className="overflow-x-auto"><table className="tt-admin-status-table"><thead><tr><th>Vehicle</th><th>Route · company</th><th>Driver</th><th>On board</th><th>Last update</th><th>Status</th></tr></thead><tbody>
     {rows.slice(0,8).map(v=><tr key={v.id}>
      <td><button type="button" onClick={()=>onNavigate("fleet")} className="flex items-center gap-3 text-left"><span className="tt-admin-bus-thumb" aria-hidden="true"><BusArtwork vehicle={v} width={52} /></span><span><strong className="tt-admin-bus-name block">{v.name}</strong><small className="text-muted-foreground">{v.plate_number||"No plate"}</small></span></button></td>
      <td><span className="block">{routeOf(v)?.name||"No route assigned"}</span><small className="text-muted-foreground">{companyOf(v)}</small></td>
      <td>{v.driver_name||<span className="text-muted-foreground">—</span>}</td>
      <td className="tabular-nums">{occupancy[v.id]>0?<>{occupancy[v.id]}{v.capacity?<span className="text-muted-foreground"> / {v.capacity}</span>:null}</>:<span className="text-muted-foreground">—</span>}</td>
      <td className="text-muted-foreground">{age(v.last_location_update)}</td>
      <td><StatusPill status={statuses[v.id]} /></td>
     </tr>)}
    </tbody></table></div>
    {!fleet.length&&<p className="p-5 text-sm text-muted-foreground">No vehicles in this view.</p>}
    {fleet.length>0&&!rows.length&&<p className="p-5 text-sm text-muted-foreground">No buses match{words?` "${query.trim()}"`:""} in this list.</p>}
    {rows.length>8&&<button type="button" onClick={()=>onNavigate("vehicles")} className="mx-5 mb-4 self-start text-caption font-semibold text-muted-foreground hover:text-foreground">{rows.length-8} more in Vehicles</button>}
   </Panel>
  </>;
  case "tablets": return <>
   <Panel title="Tablet health" go={()=>onNavigate("kiosks")} goLabel="View tablets">
    <div className="tt-admin-tablet-grid px-4 pb-4">{tabletRows.map(d=><button key={d.id} type="button" onClick={()=>onNavigate("kiosks")} className="tt-admin-tablet-row"><Smartphone className="w-5 h-5 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="min-w-0 flex-1"><strong className="block break-words">{d.label||d.name||d.vehicle_name||"Tablet"}</strong><small className="block text-muted-foreground">{d.vehicle_name||nameOf(d.vehicle_id)||"No vehicle"} · {companyOf(d)}</small><small className="block text-muted-foreground">Last seen: {age(d.last_seen)}</small></span><StatusPill status={tabletStates[d.id]} /></button>)}</div>
    {!devices.length&&<p className="p-5 text-sm text-muted-foreground">{kiosksReady?"No tablets in this view.":"Tablet data unavailable."}</p>}
   </Panel>
  </>;
  case "activity": return <RecentActivityFeed onNavigate={onNavigate} />;
  case "runs": return <TodayRunsPanel onNavigate={onNavigate} scope={scope} />;
  case "jobs": return <UpcomingJobsPanel trips={trips.filter(belongs)} onNavigate={onNavigate} />;
  case "incidents": return <IncidentsPanel onNavigate={onNavigate} belongs={belongs} />;
  case "links": return <QuickLinksPanel links={layout.links} onNavigate={onNavigate} />;
  default: return null;
 }};
 return <div className="tt-admin-overview space-y-4">
  <PageActions>
   <label className="sr-only" htmlFor="tt-overview-company">Overview company</label>
   <ChoiceSelect aria-label="Overview company" id="tt-overview-company" value={scope} onChange={e=>setScope(e.target.value)} className="h-10 max-w-[230px] rounded-xl border border-input bg-card px-3 text-sm"><option value="all">All companies</option>{companies.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</ChoiceSelect>
   <Button variant="outline" onClick={()=>setCustomising(true)}><Settings2 className="w-4 h-4" />Customise</Button>
   {vehicles.length>0&&<Button variant="outline" onClick={()=>setReporting(true)}><AlertTriangle className="w-4 h-4" />Report a fault</Button>}
   <Button onClick={()=>onNavigate("vehicles?create=1")}><Plus className="w-4 h-4" />Add vehicle</Button>
  </PageActions>
  {/* A main admin's operators, first: tap one to look at it (with the
      removal code), or theirs to go back. */}
  <OperatorPicker />
  {/* Today: the van from above on the coast road, the day's headline and
      the main numbers. */}
  <section aria-label="Today" className="tt-admin-hero">
   <img className="tt-admin-hero-photo" src={operatorInfo.banner||"/images/van-top.webp"} alt="" width="1672" height="941" decoding="async" data-own={operatorInfo.banner?"":undefined} />
   <div>
    <p className="tt-admin-hero-date">{today(now)}{scope==="all"?"":", "+companyOf({company_id:scope})}</p>
    <h2 className="tt-admin-hero-title">Fleet<br />today</h2>
    <p className="tt-admin-hero-sum">{summary}</p>
   </div>
   <section aria-label="Fleet overview" className="tt-admin-stats">
    <Stat value={fleet.length} label="Vehicles" onClick={()=>onNavigate("vehicles")} />
    <Stat value={onTrip.length} label="On trip" onClick={()=>onNavigate("fleet")} />
    <Stat tone={openFaults.length?"alert":null} value={openFaults.length>=500?"500+":openFaults.length} label="Open faults" onClick={()=>onNavigate("faults")} />
    <Stat tone={kiosksReady&&needsTablets.length?"warn":null} value={kiosksReady?needsTablets.length:"—"} label="Tablets needing attention" detail={kiosksReady?null:"Tablet data unavailable"} onClick={()=>onNavigate("kiosks")} />
   </section>
   <ul aria-label="Fleet totals" className="tt-admin-totals">
    {totals.map(([label,value,go])=><li key={label}><button type="button" onClick={()=>onNavigate(go)} className="tt-admin-chip"><strong className="tabular-nums">{value}</strong> {label}</button></li>)}
   </ul>
  </section>
  <div className="tt-admin-home tt-admin-board">
   {layout.sections.filter(sec=>!sec.hidden).map(sec=>{const body=section(sec.id);return body?<div key={sec.id} className={cn("tt-admin-board-item",sec.wide&&"tt-admin-board-wide")} data-section={sec.id}>{body}</div>:null;})}
  </div>
  {customising&&<Suspense fallback={null}><CustomiseDashboard layout={layout} mine={!!mine} myBanner={operatorInfo.my_banner||""} operator={operator} canEditLook={!!canEditLook} onClose={()=>setCustomising(false)} onSaved={operatorInfo.refresh} /></Suspense>}
  {/* A fault on any bus, straight from the dashboard: it joins Faults and
      the bus's open faults in the Workshop. */}
  {reporting&&<Suspense fallback={null}><FaultReportSheet buses={[...vehicles].sort((a,b)=>String(a.name||"").localeCompare(String(b.name||""),undefined,{numeric:true}))} onSaved={()=>onFaultReported?.()} onClose={()=>setReporting(false)} /></Suspense>}
  {tools}
 </div>;
}
