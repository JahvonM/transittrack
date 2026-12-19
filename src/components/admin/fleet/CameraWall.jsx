import React, { useEffect, useMemo, useRef, useState } from "react";
import { Bus, Camera, ChevronLeft, ChevronRight, LayoutGrid, List, MapPin, Maximize2, MonitorUp, Search, Star, Video, X } from "lucide-react";
import { EmptyState, Segmented, StatusChip } from "@/components/admin/kit";
import { TRANSIT_TIME_ZONE } from "@/lib/localTime";
import { CAMERAS_PER_TABLET, filterBuses, MONITOR_FILTERS, speedText } from "@/lib/fleetWorkspace";
import { CYCLE_OPTIONS, monitorPath, nextPage, secondScreenFeatures } from "@/lib/monitorWindow";
import { SNAPSHOT_OPTIONS } from "@/lib/snapshotMode";
import { PRESENCE_OPTIONS, SHIFT_OPTIONS, SIDE_OPTIONS, cameraOrder, companyChoices, refineBuses, routeChoices } from "@/lib/cameraWallFilters";
import { WALL_LAYOUTS, WALL_STORAGE_KEY, gridClassFor, pageSizeFor, readWallPrefs, toggleFavourite, writeWallPrefs } from "@/lib/cameraWallLayout";
import { PROTECTION_LABEL } from "@/lib/kioskProtection";
import BusArtwork from "@/components/BusArtwork";
import TabletRemoteViewer from "@/components/admin/TabletRemoteViewer";
import TabletRecordingsViewer from "@/components/admin/TabletRecordingsViewer";

// Admin → Live fleet → Cameras: a tile per bus, laid out as the admin chooses
// (2×2 up to 5×5, or automatic), and Saved clips. Layouts are display
// preferences, not fleet limits: a larger fleet pages through the wall. A live
// view starts only when an admin taps a bus (one tap starts its back camera in
// the box; Front camera switches), the tablet shows a Stop button, it stays on
// until stopped and is logged, and only tiles on screen keep a live view. Driver
// tablets' front and back cameras only (never a boarding tablet's QR camera).

export const time = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { timeZone: TRANSIT_TIME_ZONE, hour: "numeric", minute: "2-digit" }) : "");
export const LOCATION_TEXT = { live: "Live", last_known: "Last known", unavailable: "No location" };
export const LOCATION_TONE = { live: "success", last_known: "warning", unavailable: "neutral" };
export const PROTECTION_TONE = { ok: "success", limited: "warning", setup: "warning", unsupported: "neutral", failed: "danger" };
import { tileNetwork, tilePicture } from "@/lib/tileDetails";
export const tabletKind = (k) => (k.kiosk_type === "driver" ? "Driver" : k.kiosk_type === "bus_boarding" ? "Boarding" : "Signing");

// One bus: its status, what it can show, and a live camera when opened.
function BusTile({ row, camera, open, canOpen, onOpen, onClose, onOpenBus, picked = false, favourite = false, onFavourite = () => {}, onLocate = null, side = "camera_back", snapshotEvery = 0, routine = false }) {
  const tile = useRef(null);
  const [watchLive, setWatchLive] = useState(false); // this bus only: live video instead of snapshots
  // Full screen is the enlarged view: better picture while it's big, back to low data when it isn't.
  const [enlarged, setEnlarged] = useState(false);
  useEffect(() => {
    const sync = () => setEnlarged(!!tile.current && document.fullscreenElement === tile.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const v = row.vehicle;
  const live = row.location.state === "live";
  const full = () => { try { tile.current?.requestFullscreen?.(); } catch { /* not available here */ } };
  return (
    <li ref={tile} id={"tile-" + v.id} aria-current={picked ? "true" : undefined} className={`flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card ${picked ? "ring-2 ring-ring" : ""}`} aria-label={v.name}>
      <div className="flex items-center gap-2 px-3 pt-2.5">
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${live ? "bg-success" : row.location.state === "last_known" ? "bg-warning" : "bg-muted-foreground/40"}`} aria-hidden="true" />
        <button type="button" onClick={() => onOpenBus(v.id)} className="min-w-0 flex-1 truncate text-left font-bold underline-offset-4 hover:underline" aria-label={`Open ${v.name}`}>{v.name}</button>
        {onLocate && row.location.state !== "unavailable" && <button type="button" onClick={onLocate} aria-label={`Show ${v.name} on the map`} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg hover:bg-accent"><MapPin className="h-4 w-4 text-muted-foreground" aria-hidden="true" /></button>}
        <button type="button" onClick={onFavourite} aria-pressed={favourite} aria-label={favourite ? `Remove ${v.name} from favourites` : `Add ${v.name} to favourites`} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg hover:bg-accent"><Star className={`h-4 w-4 ${favourite ? "fill-warning text-warning" : "text-muted-foreground"}`} aria-hidden="true" /></button>
        <span className="flex shrink-0 items-center gap-1 text-caption text-muted-foreground"><Camera className="h-3.5 w-3.5" aria-hidden="true" />{camera ? `${CAMERAS_PER_TABLET} cams` : "No live camera"}</span>
      </div>
      <div className="relative m-2 overflow-hidden rounded-xl bg-secondary">
        {open && camera ? (
          <div className="space-y-2 p-2" onDoubleClick={full} title="Double-click to enlarge">
            <TabletRemoteViewer key={watchLive ? "live" : "still"} device={camera} compact capabilities={cameraOrder(side)} start={side} quality={enlarged ? "enlarged" : "grid"} snapshotEverySec={watchLive ? 0 : snapshotEvery} routine={routine || (snapshotEvery > 0 && !watchLive)} />
            <div className="flex gap-2">
              <button type="button" onClick={full} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-caption font-semibold hover:bg-accent" aria-label={`Full screen: ${v.name}`}><Maximize2 className="h-4 w-4" aria-hidden="true" />Full screen</button>
              {snapshotEvery > 0 && <button type="button" onClick={() => setWatchLive((v) => !v)} aria-pressed={watchLive} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-caption font-semibold hover:bg-accent" aria-label={watchLive ? `Back to snapshots: ${v.name}` : `Watch live: ${v.name}`}><Video className="h-4 w-4" aria-hidden="true" />{watchLive ? "Back to snapshots" : "Watch live"}</button>}
              <button type="button" onClick={onClose} className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-caption font-semibold hover:bg-accent" aria-label={`Close camera: ${v.name}`}><X className="h-4 w-4" aria-hidden="true" />Close</button>
            </div>
          </div>
        ) : (
          <button type="button" disabled={!camera || !canOpen} onClick={onOpen} className="group relative block aspect-video w-full text-left disabled:cursor-default" aria-label={camera ? `Open live camera: ${v.name}` : `${v.name}: no live camera`}>
            <BusArtwork vehicle={v} width={320} loading="lazy" className="h-full w-full object-contain opacity-90" />
            <span className="absolute inset-x-2 bottom-2 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-background/90 px-2 py-0.5 text-caption font-semibold">
                <Video className="h-3.5 w-3.5" aria-hidden="true" />{!camera ? "No camera to view" : canOpen ? "Tap to watch live" : "Close another view first"}
              </span>
            </span>
          </button>
        )}
      </div>
      <div className="mt-auto space-y-1 px-3 pb-3 text-caption text-muted-foreground">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <StatusChip tone={LOCATION_TONE[row.location.state]}>{LOCATION_TEXT[row.location.state]}{row.location.state !== "unavailable" ? ` · ${time(row.location.at)}` : ""}</StatusChip>
          <span>{speedText(row)}</span>
          <span>{row.onBoard != null ? `${row.onBoard} on board` : row.onBoardWhy}</span>
        </p>
        <p className="truncate">{row.shift ? `On shift since ${time(row.shift.started_at)}${row.shift.driver_name ? ` · ${row.shift.driver_name}` : ""}` : "No shift open"}{row.faults ? ` · ${row.faults} open fault${row.faults === 1 ? "" : "s"}` : ""}</p>
        {camera && <p className="truncate">{tileNetwork(camera)}{open ? ` · ${tilePicture(enlarged)}` : ""}</p>}
        {row.protection.length > 0 && <p className="flex flex-wrap gap-1">{row.protection.map((p) => <StatusChip key={p.tablet.id} tone={PROTECTION_TONE[p.tone]}>{tabletKind(p.tablet)}: {PROTECTION_LABEL[p.tone]}</StatusChip>)}</p>}
      </div>
    </li>
  );
}

export default function CameraWall({ rows, cameraOf, cameraIds, alertBusIds, pickedId, onOpenBus, onLocate = null, monitor = false, routes = [] }) {
  const [filter, setFilter] = useState(() => { try { return readWallPrefs(localStorage.getItem(WALL_STORAGE_KEY)).filter; } catch { return "all"; } });
  const [query, setQuery] = useState("");
  const [layout, setLayout] = useState("grid"); // Tiles or List
  const [wall, setWall] = useState(() => { try { return readWallPrefs(localStorage.getItem(WALL_STORAGE_KEY)); } catch { return readWallPrefs(""); } });
  const [page, setPage] = useState(0);
  const [openIds, setOpenIds] = useState([]);
  const [company, setCompany] = useState("");
  const [route, setRoute] = useState("");
  const [shift, setShift] = useState("any");
  const [presence, setPresence] = useState("any");
  const [side, setSide] = useState("camera_back");
  const companies = useMemo(() => companyChoices(rows), [rows]);
  const routeList = useMemo(() => routeChoices(rows, routes), [rows, routes]);
  useEffect(() => { try { localStorage.setItem(WALL_STORAGE_KEY, writeWallPrefs({ ...wall, filter })); } catch { /* storage unavailable */ } }, [wall, filter]);
  const favourites = useMemo(() => new Set(wall.favourites), [wall.favourites]);
  const pageSize = pageSizeFor(wall.layout);
  const matching = (value) => (value === "favourites" ? rows.filter((r) => favourites.has(r.vehicle.id)) : filterBuses(rows, { filter: value, cameraIds, alertBusIds }));
  const shown = useMemo(() => {
    const base = filter === "favourites" ? rows.filter((r) => favourites.has(r.vehicle.id)) : rows;
    return refineBuses(filterBuses(base, { filter: filter === "favourites" ? "all" : filter, query, cameraIds, alertBusIds }), { companyId: company, routeId: route, shift, presence });
  }, [rows, filter, query, cameraIds, alertBusIds, favourites, company, route, shift, presence]);
  const pages = Math.max(1, Math.ceil(shown.length / pageSize));
  const current = Math.min(page, pages - 1);
  const pageRows = shown.slice(current * pageSize, (current + 1) * pageSize);
  const open = (id) => setOpenIds((ids) => (ids.includes(id) ? ids : [...ids, id]));
  const close = (id) => setOpenIds((ids) => ids.filter((x) => x !== id));
  // A view whose tile leaves the screen (search, filter, another page, List)
  // has ended, so stop counting it.
  const onScreen = layout === "grid" ? pageRows.map((r) => r.vehicle.id).join(",") : "";
  useEffect(() => {
    const visible = new Set(onScreen.split(",").filter(Boolean));
    setOpenIds((ids) => (ids.every((id) => visible.has(id)) ? ids : ids.filter((id) => visible.has(id))));
  }, [onScreen]);
  // A bus picked on the map: go to the page that has its tile and scroll to it.
  useEffect(() => {
    if (!pickedId) return;
    const at = shown.findIndex((r) => r.vehicle.id === pickedId);
    if (at < 0) return;
    setPage(Math.floor(at / pageSize));
    const t = setTimeout(() => document.getElementById("tile-" + pickedId)?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }), 50);
    return () => clearTimeout(t);
  }, [pickedId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Office monitoring. Cycling moves the wall on by itself; "start cameras automatically" is an
  // explicit opt-in, in the monitor window only, that opens every camera on the page being shown (each
  // tablet still shows its Stop button and each start is logged). Both are remembered for this computer.
  useEffect(() => {
    if (!wall.cycle || pages <= 1) return undefined;
    const t = setInterval(() => setPage((p) => nextPage(Math.min(p, pages - 1), pages)), wall.cycle * 1000);
    return () => clearInterval(t);
  }, [wall.cycle, pages]);
  useEffect(() => {
    if (!monitor || !wall.autoStart || layout !== "grid") return;
    setOpenIds(pageRows.filter((r) => cameraOf(r.vehicle.id)).map((r) => r.vehicle.id));
  }, [wall.autoStart, onScreen]); // eslint-disable-line react-hooks/exhaustive-deps
  // Keep the screen awake while this window is a monitor.
  useEffect(() => {
    if (!monitor || !navigator.wakeLock) return undefined;
    let lock = null, stopped = false;
    const grab = async () => { try { lock = await navigator.wakeLock.request("screen"); } catch { /* not allowed right now */ } };
    const again = () => { if (!stopped && document.visibilityState === "visible") void grab(); };
    void grab(); document.addEventListener("visibilitychange", again);
    return () => { stopped = true; document.removeEventListener("visibilitychange", again); lock?.release?.().catch(() => {}); };
  }, [monitor]);
  const openMonitor = async () => {
    let features = secondScreenFeatures();
    try { if (window.getScreenDetails) features = secondScreenFeatures((await window.getScreenDetails()).screens); } catch { /* permission refused: open a normal pop-up */ }
    window.open(monitorPath(), "tt-camera-monitor", features);
  };
  const fullScreen = () => { try { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.(); } catch { /* not available here */ } };
  const hasCameras = rows.some((r) => cameraOf(r.vehicle.id));

  return (
    <section className="min-w-0 space-y-3" aria-label="Live fleet view">
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="fleet-filter">Show</label>
        <select id="fleet-filter" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(0); }} className="h-10 rounded-xl border border-border bg-background px-3 text-body-sm">
          {[...MONITOR_FILTERS, { value: "favourites", label: "Favourites" }].map((f) => <option key={f.value} value={f.value}>{f.label} ({matching(f.value).length})</option>)}
        </select>
        {companies.length > 0 && <>
          <label className="sr-only" htmlFor="wall-company">Company</label>
          <select id="wall-company" value={company} onChange={(e) => { setCompany(e.target.value); setPage(0); }} className="h-10 rounded-xl border border-border bg-background px-3 text-body-sm">
            <option value="">All companies</option>{companies.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </>}
        {routeList.length > 0 && <>
          <label className="sr-only" htmlFor="wall-route">Route</label>
          <select id="wall-route" value={route} onChange={(e) => { setRoute(e.target.value); setPage(0); }} className="h-10 rounded-xl border border-border bg-background px-3 text-body-sm">
            <option value="">All routes</option>{routeList.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </>}
        <label className="sr-only" htmlFor="wall-shift">Shift</label>
        <select id="wall-shift" value={shift} onChange={(e) => { setShift(e.target.value); setPage(0); }} className="h-10 rounded-xl border border-border bg-background px-3 text-body-sm">
          {SHIFT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <label className="sr-only" htmlFor="wall-presence">Online</label>
        <select id="wall-presence" value={presence} onChange={(e) => { setPresence(e.target.value); setPage(0); }} className="h-10 rounded-xl border border-border bg-background px-3 text-body-sm">
          {PRESENCE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <label className="sr-only" htmlFor="wall-side">Camera</label>
        <select id="wall-side" value={side} onChange={(e) => setSide(e.target.value)} className="h-10 rounded-xl border border-border bg-background px-3 text-body-sm" title="Which camera opens first on each bus">
          {SIDE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <label className="sr-only" htmlFor="wall-layout">Layout</label>
        <select id="wall-layout" value={wall.layout} onChange={(e) => { setWall((w) => ({ ...w, layout: e.target.value })); setPage(0); }} className="h-10 rounded-xl border border-border bg-background px-3 text-body-sm">
          {WALL_LAYOUTS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
        </select>
        <label className="flex h-10 items-center gap-2 rounded-xl border border-border bg-background px-3 text-body-sm">
          <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <input value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} placeholder="Search bus or driver" aria-label="Search buses" className="w-40 bg-transparent outline-none" />
        </label>
        <label className="sr-only" htmlFor="wall-snapshot">Live video or snapshots</label>
        <select id="wall-snapshot" value={wall.snapshot} onChange={(e) => { setWall((w) => ({ ...w, snapshot: Number(e.target.value) })); setOpenIds([]); }} className="h-10 rounded-xl border border-border bg-background px-3 text-body-sm" title="Snapshots use much less mobile data than continuous video. A snapshot always says how old it is.">
          {SNAPSHOT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <label className="sr-only" htmlFor="wall-cycle">Change page automatically</label>
        <select id="wall-cycle" value={wall.cycle} onChange={(e) => setWall((w) => ({ ...w, cycle: Number(e.target.value) }))} className="h-10 rounded-xl border border-border bg-background px-3 text-body-sm" title="Move to the next page of buses automatically">
          {CYCLE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.value ? `Cycle ${o.label.toLowerCase()}` : "No cycling"}</option>)}
        </select>
        {monitor && <label className="flex h-10 items-center gap-2 rounded-xl border border-border bg-background px-3 text-body-sm" title="Opens every camera on the page shown. Each tablet still shows its Stop button and every start is logged. Only in this monitor window.">
          <input type="checkbox" checked={wall.autoStart} onChange={(e) => setWall((w) => ({ ...w, autoStart: e.target.checked }))} />Start cameras automatically
        </label>}
        {!monitor && <button type="button" onClick={openMonitor} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border px-3 text-body-sm font-semibold hover:bg-accent"><MonitorUp className="h-4 w-4" aria-hidden="true" />Open on another screen</button>}
        <button type="button" onClick={fullScreen} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border px-3 text-body-sm font-semibold hover:bg-accent"><Maximize2 className="h-4 w-4" aria-hidden="true" />Full screen</button>
        <Segmented size="sm" label="View" value={layout} onChange={setLayout} options={[{ value: "grid", label: "Tiles", icon: LayoutGrid }, { value: "list", label: "List", icon: List }]} />
      </div>
      {hasCameras && <p role="status" className="text-body-sm text-muted-foreground">{openIds.length > 0 ? `${openIds.length} live view${openIds.length === 1 ? "" : "s"} open.` : "Tap a bus to watch live."} Back camera first; Front camera switches. {wall.snapshot > 0 ? "Snapshot mode: each picture is labelled with its age and is never shown as live; Watch live switches one bus to video." : "Each view shows a Stop button on the tablet, stays live until stopped and is logged."} Showing {pageSize} tile{pageSize === 1 ? "" : "s"} per page.</p>}
      {pageRows.length === 0 ? <EmptyState icon={Bus} title={rows.length ? "No buses match" : "No buses yet"} /> : layout === "grid" ? (
        <ul className={`grid gap-3 ${gridClassFor(wall.layout)}`} aria-label="Bus tiles">
          {pageRows.map((r) => <BusTile key={r.vehicle.id} row={r} routine={monitor && wall.autoStart} snapshotEvery={wall.snapshot} side={side} onLocate={onLocate ? () => onLocate(r.vehicle.id) : null} favourite={favourites.has(r.vehicle.id)} onFavourite={() => setWall((w) => ({ ...w, favourites: toggleFavourite(w.favourites, r.vehicle.id) }))} camera={cameraOf(r.vehicle.id)} open={openIds.includes(r.vehicle.id)} canOpen onOpen={() => open(r.vehicle.id)} onClose={() => close(r.vehicle.id)} onOpenBus={onOpenBus} picked={r.vehicle.id === pickedId} />)}
        </ul>
      ) : (
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card" aria-label="Bus list">
          {pageRows.map((r) => (
            <li key={r.vehicle.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
              <button type="button" onClick={() => onOpenBus(r.vehicle.id)} className="min-w-[8rem] text-left font-bold underline-offset-4 hover:underline" aria-label={`Open ${r.vehicle.name}`}>{r.vehicle.name}</button>
              <StatusChip tone={LOCATION_TONE[r.location.state]}>{LOCATION_TEXT[r.location.state]}</StatusChip>
              <span className="text-body-sm text-muted-foreground">{speedText(r)} · {r.onBoard != null ? `${r.onBoard} on board` : r.onBoardWhy} · {r.shift ? `on shift since ${time(r.shift.started_at)}` : "no shift open"}</span>
              <button type="button" disabled={!cameraOf(r.vehicle.id) || false} onClick={() => { setLayout("grid"); open(r.vehicle.id); }} className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-caption font-semibold text-primary disabled:text-muted-foreground" aria-label={`Open live camera: ${r.vehicle.name}`}><Video className="h-4 w-4" aria-hidden="true" />{cameraOf(r.vehicle.id) ? "View live" : "No camera"}</button>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <nav className="flex items-center justify-center gap-1" aria-label="Pages">
          <button type="button" disabled={current === 0} onClick={() => setPage(current - 1)} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-accent disabled:opacity-40" aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
          {Array.from({ length: pages }, (_, i) => <button key={i} type="button" aria-current={i === current ? "page" : undefined} onClick={() => setPage(i)} className={`h-9 min-w-9 rounded-lg px-2 text-body-sm font-semibold ${i === current ? "bg-primary text-primary-foreground" : "hover:bg-accent"}`}>{i + 1}</button>)}
          <button type="button" disabled={current >= pages - 1} onClick={() => setPage(current + 1)} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-accent disabled:opacity-40" aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
        </nav>
      )}
    </section>
  );
}

// Saved dashcam clips on driver tablets. A clip is sent from the tablet only
// when asked for, while the tablet is online.
export function SavedClips({ tablets, vehicles, initialId = "" }) {
  const [pickedId, setPickedId] = useState(initialId);
  const picked = tablets.find((k) => k.id === pickedId) || null;
  if (tablets.length === 0) return <p className="text-body-sm text-muted-foreground">No driver tablet has saved recordings to offer yet. The rear dashcam must be on in the tablet's settings.</p>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Choose a bus">
        {tablets.map((k) => <button key={k.id} type="button" aria-pressed={k.id === pickedId} onClick={() => setPickedId(k.id)} className={`min-h-10 rounded-full border px-3 text-body-sm font-semibold ${k.id === pickedId ? "border-primary bg-primary/10" : "border-border hover:bg-accent"}`}>{vehicles.find((v) => v.id === k.vehicle_id)?.name || "Bus"} · {k.label || "Driver tablet"}</button>)}
      </div>
      {picked ? <TabletRecordingsViewer key={picked.id} device={picked} /> : <p className="text-body-sm text-muted-foreground">Choose a bus to see its saved clips.</p>}
    </div>
  );
}
