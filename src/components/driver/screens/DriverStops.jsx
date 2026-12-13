import React, { useMemo, useState } from "react";
import { Building2, MapPinOff, MapPinPlus, MapPinned, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { haversineKm } from "@/lib/geo";
import { accountName } from "@/lib/userName";
import { routeProgress } from "@/components/TripProgress";
import { arrivalClock, sortStops } from "@/components/passenger/passengerState";
import useStopEtas from "@/components/passenger/useStopEtas";
import { confirmAction } from "@/components/ConfirmHost";
import { ROAD_EDIT_M, busOnRoad, nextRoadStopIndex, roadStopsOf } from "@/lib/roadStops";

/**
 * Stops and passengers for this bus. Stops: the route in order with the
 * time each stop ahead is reached (same estimates as everywhere else) and
 * who gets on there. On a drawn road (Route Planner) that is the road's own
 * stop list: the route's stops and the passengers' pickups, in the order
 * the bus reaches them. Otherwise each pickup is listed at the stop nearest
 * it. Passengers: the pickup list and booked trips, passed in by the app.
 */
const EDIT_RADIUS_M = 150;
const FRESH_MS = 2 * 60_000;

// "Fix a stop" for places the map gets wrong. Uses the bus's last GPS fix:
// near a stop it offers to move that stop here (a pickup: everyone who meets
// there, and they're told), anywhere else to add a new stop here. On a drawn
// road only on the road. The server re-checks everything against its own GPS fix.
function StopEditor({ vehicle, route, stops, onDrawnRoad, invoke, refresh }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const fresh = vehicle?.current_lat != null && Date.now() - Date.parse(vehicle?.last_location_update || "") <= FRESH_MS;
  const nearest = useMemo(() => {
    if (!fresh) return null;
    let best = null;
    stops.forEach((st) => { const d = haversineKm(vehicle.current_lat, vehicle.current_lng, st.lat, st.lng) * 1000; if (!best || d < best.d) best = { d, stop: st }; });
    return best;
  }, [fresh, stops, vehicle?.current_lat, vehicle?.current_lng]);
  if (!invoke) return null;
  const near = nearest && nearest.d <= EDIT_RADIUS_M ? nearest : null;
  const road = onDrawnRoad && fresh ? busOnRoad(route, vehicle.current_lat, vehicle.current_lng) : null;
  const offRoad = onDrawnRoad && fresh && !(road && road.off <= ROAD_EDIT_M);
  const movePickup = async (stop) => {
    const names = stop.riders.map((r) => r.name);
    if (!(await confirmAction({
      title: `Move ${stop.name} here?`,
      description: `${names.join(", ")} will meet the bus here from now on. They get a message on their phone.`,
      confirmLabel: "Move pickup",
    }))) return;
    run("move_pickup", { stop_key: stop.key }, `${stop.name} moved here. ${names.length === 1 ? "The passenger has" : `All ${names.length} passengers have`} been told.`);
  };

  const run = async (action, payload, done) => {
    setBusy(true); setMsg(null);
    try {
      const data = await invoke(action, payload);
      if (data?.ok !== true) throw new Error("not saved");
      setMsg({ ok: true, text: done });
      setName("");
      await refresh?.();
    } catch (e) {
      setMsg({ ok: false, text: e?.response?.data?.error || "Couldn't save. Check the connection and try again." });
    } finally { setBusy(false); }
  };

  return (
    <section className="mb-4 rounded-2xl border border-border bg-card p-4" aria-labelledby="tt-fix-stop">
      <h2 id="tt-fix-stop" className="flex items-center gap-2 font-semibold"><MapPinned className="h-5 w-5 text-muted-foreground" aria-hidden="true" /> Fix a stop on the map</h2>
      {!fresh ? (
        <p className="mt-1 text-body-sm text-muted-foreground">Turn on location sharing and stop the bus where the stop really is.</p>
      ) : offRoad ? (
        <p className="mt-1 text-body-sm text-muted-foreground">The bus is {road ? `${Math.round(road.off)} m` : "too far"} from this route&apos;s road. Stops can only be changed on the road the bus drives (within {ROAD_EDIT_M} m).</p>
      ) : near && near.stop.fixed === false ? (
        <>
          <p className="mt-1 text-body-sm text-muted-foreground">The bus is {Math.round(near.d)} m from <span className="font-semibold text-foreground">{near.stop.name}</span>, where {near.stop.riders.map((r) => r.name).join(", ")} get{near.stop.riders.length === 1 ? "s" : ""} on.</p>
          <Button className="mt-3 w-full" size="lg" disabled={busy} onClick={() => movePickup(near.stop)}>
            <MapPinned className="h-5 w-5" aria-hidden="true" /> Move this pickup here
          </Button>
        </>
      ) : near ? (
        <>
          <p className="mt-1 text-body-sm text-muted-foreground">The bus is {Math.round(near.d)} m from <span className="font-semibold text-foreground">{near.stop.name}</span>.</p>
          <Button className="mt-3 w-full" size="lg" disabled={busy} onClick={() => run("move_stop", { stop_name: near.stop.name }, `${near.stop.name} now uses this location.`)}>
            <MapPinned className="h-5 w-5" aria-hidden="true" /> Use this location for {near.stop.name}
          </Button>
        </>
      ) : (
        <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); const n = name.trim(); if (n.length >= 2) run("add_stop", { name: n }, `${n} added to the route here.`); }}>
          <p className="text-body-sm text-muted-foreground">No stop within {EDIT_RADIUS_M} m{nearest ? ` (nearest: ${nearest.stop.name}, ${nearest.d >= 1000 ? `${(nearest.d / 1000).toFixed(1)} km` : `${Math.round(nearest.d)} m`})` : ""}. Add one where the bus is now:</p>
          <label htmlFor="tt-new-stop" className="sr-only">New stop name</label>
          <Input id="tt-new-stop" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Stop name, e.g. Morne Jaloux junction" className="h-12" />
          <Button type="submit" size="lg" className="w-full" disabled={busy || name.trim().length < 2} disabledReason={name.trim().length < 2 ? "Enter a name first" : undefined}>
            <MapPinPlus className="h-5 w-5" aria-hidden="true" /> Add a new stop here
          </Button>
        </form>
      )}
      {msg && <p role={msg.ok ? "status" : "alert"} className={cn("mt-2 text-body-sm", msg.ok ? "text-success" : "text-danger")}>{msg.text}</p>}
    </section>
  );
}

export default function DriverStops({ session, passengers, trips, runs, invoke, refresh }) {
  const [tab, setTab] = useState("stops");
  const home = session?.trip_direction === "to_home";
  const vehicle = session?.vehicle;
  const route = session?.route;
  const roadStops = roadStopsOf(session);
  const stops = useMemo(() => (roadStops || sortStops(route?.stops)).filter((s) => s.lat != null && s.lng != null), [roadStops, route]);
  const roadNext = roadStops && vehicle?.current_lat != null ? nextRoadStopIndex(stops, busOnRoad(route, vehicle.current_lat, vehicle.current_lng)) : null;
  const p = roadNext == null && vehicle?.current_lat != null && stops.length > 1 ? routeProgress(stops, vehicle.current_lat, vehicle.current_lng) : null;
  const nextIndex = roadNext != null ? roadNext : p ? p.nextIndex : null;
  const ahead = useMemo(() => (nextIndex == null ? [] : stops.slice(nextIndex)), [stops, nextIndex]);
  const etas = useStopEtas({ bus: vehicle, route, stops: ahead, record: null, enabled: !!vehicle?.tracking_active && ahead.length > 0 });

  // Who gets on at each stop: on a drawn road, the passengers who meet
  // there; otherwise each pickup at the stop nearest their pinned point.
  const perStop = useMemo(() => {
    const out = {};
    if (roadStops) {
      const skipping = new Set((session?.staff || []).filter((s) => s.skip_pickup_today).map((s) => s.id));
      roadStops.forEach((st) => { out[st.key] = st.riders.filter((r) => !skipping.has(r.ref)).map((r) => r.name); });
      return out;
    }
    (session?.staff || []).forEach((s) => {
      if (s.skip_pickup_today || s.home_lat == null || !stops.length) return;
      let best = null;
      stops.forEach((st) => { const d = haversineKm(s.home_lat, s.home_lng, st.lat, st.lng); if (!best || d < best.d) best = { d, name: st.name }; });
      if (best) (out[best.name] = out[best.name] || []).push(accountName(s) || "Passenger");
    });
    return out;
  }, [session?.staff, stops, roadStops]);
  const workplace = session?.workplace;
  const offRoadRiders = roadStops ? session?.road_stops?.off_road || [] : [];

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-6 sm:px-5 [@media(orientation:landscape)_and_(min-width:960px)]:pt-6">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-title font-bold">{route?.name || "No route assigned"}</h1>
          {stops.length > 1 && <p className="truncate text-body-sm text-muted-foreground">{stops[0].name} to {stops[stops.length - 1].name}</p>}
        </div>
      </div>
      <div className="mb-4 grid grid-cols-2 rounded-xl bg-secondary p-1" role="tablist" aria-label="Stops or passengers">
        {[["stops", "Stops"], ["people", "Passengers"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={cn("h-11 rounded-lg text-body font-semibold transition-colors", tab === id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
            {label}
          </button>
        ))}
      </div>

      {tab === "stops" && runs && <div className="mb-4">{runs}</div>}
      {tab === "stops" && route && <StopEditor vehicle={vehicle} route={route} stops={stops} onDrawnRoad={!!roadStops} invoke={invoke} refresh={refresh} />}
      {tab === "stops" ? (
        stops.length === 0 ? (
          <p className="py-8 text-center text-muted-foreground">This bus has no stops yet. Ask dispatch to assign a route.</p>
        ) : (
          <div role="tabpanel">
            {home && workplace && <div className="mb-3 rounded-xl border border-primary/40 bg-primary/10 p-3"><p className="font-semibold">{workplace.name}</p><p className="text-body-sm text-muted-foreground">Pickup · everyone boards here, then gets off at their home stop</p></div>}
            <ol className="m-0 list-none p-0">
            {stops.map((st, i) => {
              const passed = nextIndex != null && i < nextIndex;
              const isNext = i === nextIndex;
              const e = etas[st.name];
              const names = perStop[roadStops ? st.key : st.name] || [];
              const count = names.length;
              return (
                <li key={st.key || st.name} className={cn("grid min-h-[64px] grid-cols-[32px_minmax(0,1fr)_auto_auto] items-center gap-x-3 rounded-xl pr-2", isNext && "bg-card ring-1 ring-primary/50", passed && "text-muted-foreground")}>
                  <span className="relative h-full" aria-hidden="true">
                    {i > 0 && <span className={cn("absolute left-[14px] top-0 h-1/2 w-1", passed || isNext ? "bg-primary" : "bg-border")} />}
                    {i < stops.length - 1 && <span className={cn("absolute bottom-0 left-[14px] top-1/2 w-1", passed ? "bg-primary" : "bg-border")} />}
                    <span className={cn("absolute left-[7px] top-1/2 h-[18px] w-[18px] -translate-y-1/2 rounded-full border-[3px] bg-background", isNext ? "border-primary" : passed ? "border-primary bg-primary" : "border-muted-foreground/60")} />
                  </span>
                  <span className="min-w-0 py-2">
                    <span className="block truncate font-semibold">{st.name}</span>
                    <span className="block text-body-sm text-muted-foreground">{passed ? "Passed" : isNext ? "Next stop" : i === stops.length - 1 && !workplace ? "Last stop" : roadStops && !st.fixed ? (home ? "Home drop-off" : "Pickup stop") : " "}</span>
                    {names.length > 0 && (
                      <span className="block text-body-sm text-foreground" aria-label={`${home ? "Dropping off" : "Picking up"} ${names.join(", ")}`}>
                        {names.slice(0, 4).join(", ")}{names.length > 4 ? ` +${names.length - 4} more` : ""}
                      </span>
                    )}
                  </span>
                  <span className="text-right font-display text-title-sm font-semibold tabular-nums">
                    {!passed && e?.mins != null ? arrivalClock(e.mins) : ""}
                  </span>
                  <span className={cn("inline-flex min-w-[3rem] items-center justify-end gap-1 font-display text-title-sm font-semibold tabular-nums", count ? "text-foreground" : "text-muted-foreground")} aria-label={`${count} ${home ? "drop-off" : "pickup"}${count === 1 ? "" : "s"}`}>
                    <Users className="h-4 w-4" aria-hidden="true" />{count}
                  </span>
                </li>
              );
            })}
            {workplace && !home && (
              <li className="grid min-h-[64px] grid-cols-[32px_minmax(0,1fr)] items-center gap-x-3 rounded-xl pr-2">
                <span className="grid place-items-center" aria-hidden="true"><Building2 className="h-5 w-5 text-primary" /></span>
                <span className="min-w-0 py-2">
                  <span className="block truncate font-semibold">{workplace.name}</span>
                  <span className="block text-body-sm text-muted-foreground">Drop-off · everyone gets off here</span>
                </span>
              </li>
            )}
          </ol>
          {offRoadRiders.length > 0 && (
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-secondary p-3 text-body-sm" role="note">
              <MapPinOff className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span><span className="font-semibold">Pickup too far from this road:</span> {offRoadRiders.map((r) => r.name).join(", ")}. Dispatch can sort this out in Plan pickups.</span>
            </p>
          )}
          </div>
        )
      ) : (
        <div className="space-y-4" role="tabpanel">
          {trips}
          {passengers}
        </div>
      )}
    </div>
  );
}