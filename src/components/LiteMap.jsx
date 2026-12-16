import React, { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker, Polyline, CircleMarker, Popup, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { LocateFixed } from "lucide-react";
import { MAPBOX_TOKEN, mapAccentFor } from "@/lib/mapbox";
import { useIsDark } from "@/lib/useTheme";
import { statusColor } from "@/lib/vehicleStatus";
import { fetchDrivingRoute } from "@/lib/geo";
import useSmoothPosition from "@/hooks/useSmoothPosition";
import { drawnRoad } from "@/lib/routeRoad";

// Basic map for devices that can't run the full map engine (no WebGL 2).
// Same Mapbox street / dark styles, served as plain images through Leaflet,
// which works on practically any browser. Takes the same props as MapboxMap
// plus a few the driver's Navigate screen uses.

const tileUrl = (isDark) =>
  `https://api.mapbox.com/styles/v1/mapbox/${isDark ? "dark-v11" : "streets-v12"}/tiles/512/{z}/{x}/{y}?access_token=${MAPBOX_TOKEN}`;

function busIcon(color, { size = 34, heading = null, label = "", imageUrl = "", plain = false } = {}) {
  const arrow = heading == null ? "" :
    `<div style="position:absolute;inset:-9px;transform:rotate(${heading}deg)"><div style="margin:0 auto;width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-bottom:9px solid ${color}"></div></div>`;
  const safeImage = (imageUrl || "/images/transit-bus-3d.webp").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const html = `
    <div style="position:relative;width:${size}px;height:${size}px">
      ${arrow}
      <div style="width:${size}px;height:${size}px;border-radius:50%;background:${plain ? "transparent" : "#0B0B0D"};border:${plain ? "0" : "3px solid "+color};display:grid;place-items:center;box-shadow:0 2px 8px rgba(0,0,0,.45)">
        <img src="${safeImage}" alt="" style="width:${size+12}px;height:${size+12}px;max-width:none;object-fit:contain;filter:drop-shadow(0 2px 3px #0008)" />
      </div>
      ${label ? `<div style="position:absolute;top:${size + 2}px;left:50%;transform:translateX(-50%);white-space:nowrap;font:600 11px/1.2 system-ui,sans-serif;color:#fff;background:rgba(11,11,13,.8);padding:2px 6px;border-radius:999px">${label.replace(/[<>&"]/g, "")}</div>` : ""}
    </div>`;
  return L.divIcon({ html, className: "", iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
}

// Fits every point once, when the map first has something to show. Without
// animation: Leaflet finishes a zoom animation on a timer even after the map
// is closed, and fails if the screen was left within that quarter second.
function FitOnce({ points, skip }) {
  const map = useMap();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || skip || !points.length) return;
    done.current = true;
    if (points.length === 1) map.setView(points[0], 15, { animate: false });
    else map.fitBounds(points, { padding: [40, 40], maxZoom: 15, animate: false });
  }, [points, skip, map]);
  return null;
}

// Keeps the camera on the user while following; a drag turns following off.
function Follow({ target, following, onDragStart, autoRecenterMs = 0, onRecenter }) {
  const map = useMap();
  const first = useRef(true);
  const timer=useRef(null);
  const pause=()=>{
    onDragStart?.();clearTimeout(timer.current);
    if(autoRecenterMs>0)timer.current=setTimeout(()=>onRecenter?.(),autoRecenterMs);
  };
  useMapEvents({ dragstart: pause, drag: pause });
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  useEffect(() => {
    if (!following || !target) return;
    if (first.current) { first.current = false; map.setView([target.lat, target.lng], Math.max(map.getZoom(), 15)); }
    else map.panTo([target.lat, target.lng], { animate: true, duration: 0.8 });
  }, [following, target?.lat, target?.lng, map]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function LocateOnce({ target, skip }) {
  const map = useMap();
  const done = useRef(false);
  useMapEvents({ dragstart: () => { done.current = true; } });
  useEffect(() => {
    if (done.current || skip || !target) return;
    done.current = true;
    map.setView([target.lat, target.lng], 15);
  }, [target, skip, map]);
  return null;
}

// Leaflet measures its box once; re-measure if the box was hidden (e.g. an
// inactive tab) when the map was created.
function SizeWatch() {
  const map = useMap();
  useEffect(() => {
    const el = map.getContainer();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el);
    return () => ro.disconnect();
  }, [map]);
  return null;
}

// Fly to a vehicle picked outside the map (see focusVehicleId).
function FocusOn({ target, nonce }) {
  const map = useMap();
  useEffect(() => {
    if (!target) return;
    map.flyTo([target.current_lat, target.current_lng], Math.max(map.getZoom(), 16), { duration: 0.9 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.id, nonce]);
  return null;
}

// A numbered stop (s.number), so a list beside the map can say "Spot 3".
const numberIcons = new Map();
function numberIcon(n, picked) {
  const num = Math.max(0, Math.min(99, Math.round(Number(n)) || 0));
  const key = num + (picked ? "p" : "");
  if (!numberIcons.has(key)) {
    numberIcons.set(key, L.divIcon({ className: "tt-map-num-anchor", iconSize: [0, 0], html: `<div class="tt-map-num${picked ? " picked" : ""}">${num}</div>` }));
  }
  return numberIcons.get(key);
}
const numbered = (s) => s.number != null && Number.isFinite(Number(s.number));

// The name over a picked stop. A marker rather than a Leaflet tooltip, which
// can leave an empty bubble behind when the pick moves to another stop.
const pickedIcons = new Map();
function pickedLabelIcon(text) {
  const label = String(text).slice(0, 60);
  if (!pickedIcons.has(label)) {
    if (pickedIcons.size > 50) pickedIcons.clear();
    pickedIcons.set(label, L.divIcon({ className: "tt-map-picked-anchor", iconSize: [0, 0], html: `<div class="tt-map-picked">${label.replace(/[<>&"]/g, "")}</div>` }));
  }
  return pickedIcons.get(label);
}

// One bus. It moves steadily between GPS updates; its icon is built once per
// look (colour, size, heading, label, photo), not on every animation frame,
// so the photo doesn't reload while it moves.
function BusMarker({ v, glide, road }) {
  const smooth = useSmoothPosition(glide ? v.current_lat : null, glide ? v.current_lng : null, { road });
  const color = v.marker_color || statusColor(v.status);
  const size = v.marker_size || 46;
  const markerHeading = v.marker_heading === undefined ? v.heading : v.marker_heading;
  const heading = markerHeading == null ? null : Math.round(markerHeading);
  const label = v.marker_label ?? v.name;
  const icon = useMemo(() => busIcon(color, { size, heading, label, imageUrl: v.image_url, plain: v.marker_plain === true }),
    [color, size, heading, label, v.image_url, v.marker_plain]);
  const at = glide && smooth ? [smooth.lat, smooth.lng] : [v.current_lat, v.current_lng];
  return (
    <Marker position={at} icon={icon}>
      {v.name && (
        <Popup>
          <strong>{v.name}</strong>
          {v.status ? <div>{String(v.status).replace(/_/g, " ")}</div> : null}
        </Popup>
      )}
    </Marker>
  );
}

export default function LiteMap({
  mapStyle = null,
  vehicles = [],
  stops = [],
  road = null, // drawn road as [lng, lat] pairs; else the road between the stops
  routes = [], // buses on a route with a drawn road follow its bends between updates
  userLocation = null,
  center = null,
  className = "",
  height = "45vh",
  interactive = true,
  followUser = false,
  pins = [],
  // Extra lines [{ coords: [[lng, lat], …], color, width, opacity, dashed }]
  lines = [],
  showUserDot = true,
  showRecenter = true,
  alwaysShowRecenter = false,
  showEngineLabel = true,
  onDragStart,
  onStopClick,
  autoRecenterMs = 0,
  fill = false, // fill the parent box instead of using `height`
  focusVehicleId = null,
  // Buses move steadily between GPS updates (src/lib/vehicleMotion.js). Off
  // where the position given is already smoothed (the driver's own map).
  glide = true,
  focusKey = 0,
}) {
  const isDark = useIsDark();
  const accent = mapAccentFor(isDark);
  const [following, setFollowing] = useState(followUser);
  const [tileProblem,setTileProblem]=useState(false);
  const [tileVersion,setTileVersion]=useState(0);
  useEffect(() => { setFollowing(followUser); }, [followUser]);

  const liveVehicles = vehicles.filter((v) => v.current_lat != null && v.current_lng != null);
  const roads = useMemo(() => new Map((routes || []).map((r) => [r.id, drawnRoad(r)]).filter(([, line]) => line)), [routes]);
  const stopPts = (stops || []).filter((s) => s.lat != null && s.lng != null);

  // Road-following route through the stops, like the full map.
  const drawn = Array.isArray(road) && road.length >= 2 ? road : null;
  const stopSig = (drawn ? "road:" + drawn.length + ":" + drawn[0].join(",") + "|" : "") + stopPts.map((s) => `${s.lng},${s.lat}`).join(";");
  const [routeGeom, setRouteGeom] = useState(null);
  useEffect(() => {
    let cancelled = false;
    if (drawn) { setRouteGeom(drawn); return undefined; }
    if (stopPts.length < 2) { setRouteGeom(null); return undefined; }
    fetchDrivingRoute(stopPts.map((s) => ({ lat: s.lat, lng: s.lng }))).then((res) => { if (!cancelled) setRouteGeom(res?.geometry || null); });
    return () => { cancelled = true; };
  }, [stopSig]); // eslint-disable-line react-hooks/exhaustive-deps
  const routeLine = (routeGeom || stopPts.map((s) => [s.lng, s.lat])).map(([lng, lat]) => [lat, lng]);

  const fitPoints = useMemo(() => [
    ...liveVehicles.map((v) => [v.current_lat, v.current_lng]),
    ...stopPts.map((s) => [s.lat, s.lng]),
    // A drawn road with no stops still frames the map: its two ends.
    ...(drawn && !stopPts.length ? [drawn[0], drawn[drawn.length - 1]].map(([lng, lat]) => [lat, lng]) : []),
    ...(pins || []).filter((p) => p.lat != null && p.lng != null).map((p) => [p.lat, p.lng]),
    ...(userLocation ? [[userLocation.lat, userLocation.lng]] : []),
  ], [liveVehicles.length, stopSig, pins?.length, !!userLocation]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = center ? [center[1], center[0]] : userLocation ? [userLocation.lat, userLocation.lng] : fitPoints[0] || [12.05, -61.7];

  return (
    // data-vaul-no-drag: panning the map inside a sheet moves the map, not the sheet.
    <div data-vaul-no-drag className={`relative isolate ${className}`} style={fill ? { height: "100%" } : { height }}>
      {tileProblem && <div data-map-tile-error role="status" className="absolute left-3 right-3 top-3 z-[600] rounded-xl border border-border bg-background/95 p-3 text-sm">Some map tiles couldn’t load. Check the connection.<button type="button" className="ml-3 min-h-11 rounded-lg border px-3 font-semibold" onClick={()=>{setTileProblem(false);setTileVersion(v=>v+1);}}>Retry map</button></div>}
      <MapContainer
        center={start}
        zoom={center || userLocation ? 15 : 13}
        style={{ width: "100%", height: "100%", background: isDark ? "#0b0b0d" : "#e5e7eb" }}
        zoomControl={interactive}
        dragging={interactive}
        scrollWheelZoom={interactive}
        doubleClickZoom={interactive}
        touchZoom={interactive}
        attributionControl={mapStyle === "satellite"}
      >
        <TileLayer key={(mapStyle || (isDark ? "dark" : "light"))+tileVersion} url={mapStyle === "satellite" ? tileUrl(isDark).replace(/(?:dark-v11|streets-v12)/, "satellite-streets-v12") : tileUrl(mapStyle==="streets" ? false : isDark)} attribution={mapStyle === "satellite" ? '<a href="https://www.mapbox.com/about/maps/">© Mapbox</a> <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>' : undefined} tileSize={512} zoomOffset={-1} maxZoom={19} keepBuffer={1} updateWhenIdle eventHandlers={{tileerror:()=>setTileProblem(true)}} />
        <SizeWatch />
        <FitOnce points={fitPoints} skip={!!center || !!userLocation || followUser || !!focusVehicleId} />
        <LocateOnce target={userLocation} skip={!!center || followUser || !!focusVehicleId} />
        <FocusOn target={liveVehicles.find((v) => v.id === focusVehicleId) || null} nonce={focusKey} />
        {followUser && (
          <Follow target={userLocation} following={following} autoRecenterMs={autoRecenterMs} onRecenter={()=>setFollowing(true)} onDragStart={() => { setFollowing(false); onDragStart?.(); }} />
        )}
        {routeLine.length > 1 && (
          <Polyline positions={routeLine} pathOptions={{ color: accent, weight: 4, opacity: routeGeom ? 0.9 : 0.7, dashArray: routeGeom ? null : "6 6" }} />
        )}
        {lines.filter((l) => l.coords?.length > 1).map((l, i) => (
          <Polyline key={`line-${i}`} positions={l.coords.map(([lng, lat]) => [lat, lng])} pathOptions={{ color: l.color || accent, weight: l.width || 4, opacity: l.opacity ?? 0.85, dashArray: l.dashed ? "6 6" : null }} />
        ))}
        {liveVehicles.filter((v) => v.trail?.length > 1).map((v) => (
          <Polyline key={`trail-${v.id}`} positions={v.trail.filter((p) => p.lat != null && p.lng != null).map((p) => [p.lat, p.lng])} pathOptions={{ color: accent, weight: 3, opacity: 0.4 }} />
        ))}
        {(pins || []).filter((p) => p.lat != null && p.lng != null).map((p, i) => (
          <CircleMarker key={`pin-${i}`} center={[p.lat, p.lng]} radius={7} pathOptions={{ color: "#fff", weight: 2, fillColor: p.color || "#34d399", fillOpacity: 1 }}>
            {p.label && <Popup>{p.label}</Popup>}
          </CircleMarker>
        ))}
        {stopPts.map((s, i) => [s, i]).filter(([s]) => !s.selected).map(([s, i]) => numbered(s) ? (
          <Marker key={`stop-num-${i}`} position={[s.lat, s.lng]} icon={numberIcon(s.number, false)} title={`Spot ${s.number}`} eventHandlers={onStopClick ? { click: () => onStopClick(s) } : undefined} interactive={!!onStopClick} />
        ) : (
          <CircleMarker eventHandlers={onStopClick ? { click: () => onStopClick(s) } : undefined} key={`stop-${i}`} center={[s.lat, s.lng]} radius={onStopClick ? 13 : 8} pathOptions={{ color: "#0B0B0D", weight: 2.5, fillColor: s.color || accent, fillOpacity: 1 }}>
            {s.name && !onStopClick && <Popup>{s.name}</Popup>}
          </CircleMarker>
        ))}
        {/* The stop someone just picked: on top, bigger, with a glow and its name. */}
        {stopPts.map((s, i) => [s, i]).filter(([s]) => s.selected).map(([s, i]) => (
          <React.Fragment key={`picked-${i}`}>
            <CircleMarker center={[s.lat, s.lng]} radius={26} interactive={false} pathOptions={{ stroke: false, fillColor: s.color || accent, fillOpacity: 0.28 }} />
            {numbered(s) ? (
              <Marker position={[s.lat, s.lng]} icon={numberIcon(s.number, true)} title={`Spot ${s.number}`} eventHandlers={onStopClick ? { click: () => onStopClick(s) } : undefined} interactive={!!onStopClick} zIndexOffset={900} />
            ) : (
              <CircleMarker eventHandlers={onStopClick ? { click: () => onStopClick(s) } : undefined} center={[s.lat, s.lng]} radius={15} pathOptions={{ color: "#ffffff", weight: 4, fillColor: s.color || accent, fillOpacity: 1 }} />
            )}
            {(s.pickLabel || s.name) && <Marker position={[s.lat, s.lng]} icon={pickedLabelIcon(s.pickLabel || s.name)} interactive={false} keyboard={false} zIndexOffset={1000} />}
          </React.Fragment>
        ))}
        {liveVehicles.map((v) => <BusMarker key={`v-${v.id}`} v={v} glide={glide} road={roads.get(v.route_id) || (v.id === focusVehicleId ? drawn : null)} />)}
        {userLocation && showUserDot && (
          <CircleMarker center={[userLocation.lat, userLocation.lng]} radius={8} pathOptions={{ color: "#0B0B0D", weight: 3, fillColor: accent, fillOpacity: 1 }} />
        )}
      </MapContainer>
      {showRecenter && userLocation && followUser && (alwaysShowRecenter || !following) && (
        <button
          type="button"
          onClick={() => setFollowing(true)}
          className="absolute left-3 bottom-3 z-[500] w-11 h-11 rounded-full border shadow-md grid place-items-center bg-primary border-primary animate-pulse"
          title="Tap to re-center and follow"
          aria-label="Re-center on my position"
        >
          <LocateFixed className="w-5 h-5 text-primary-foreground" />
        </button>
      )}
      {showEngineLabel && <div className="absolute left-1/2 -translate-x-1/2 bottom-2 z-[500] px-2 py-0.5 rounded-full bg-black/60 text-caption text-white/85 pointer-events-none">
        Basic map
      </div>}
    </div>
  );
}
