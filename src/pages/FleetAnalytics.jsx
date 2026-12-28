import React, { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import AppLayout from "@/components/AppLayout";
import { TrendingUp, Bus, Clock } from "lucide-react";
import BusLoader from "@/components/BusLoader";
import { Kpi, KpiRow, Segmented } from "@/components/admin/kit";
import RideRatings from "@/components/admin/RideRatings";
import BarPanel from "@/components/admin/reports/BarPanel";

// Passengers' ride ratings for the last 30, 90 or 365 days, by bus and by
// driver (functions passengerCases 'ratings', shared/rideRatings.ts).
function RatingsPanel() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setData(null); setError("");
    base44.functions.invoke("passengerCases", { action: "ratings", days })
      .then(({ data: r }) => { if (live) { if (r?.error) setError(r.error); else setData(r.summary); } })
      .catch((e) => { if (live) setError(e?.response?.data?.error || e?.message || "Couldn't load the ratings"); });
    return () => { live = false; };
  }, [days]);
  return (
    <section className="mt-4 rounded-2xl border bg-card p-4" aria-label="Ride ratings">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h2 className="font-semibold">Ride ratings</h2>
          <p className="text-body-sm text-muted-foreground">What passengers gave after their rides. The driver is whoever was on shift on that bus.</p>
        </div>
        <Segmented size="sm" label="Ratings period" value={String(days)} onChange={(v) => setDays(Number(v))} options={[{ value: "30", label: "30 days" }, { value: "90", label: "90 days" }, { value: "365", label: "1 year" }]} />
      </div>
      {error ? <p role="alert" className="text-danger">{error}</p> : !data ? <BusLoader className="py-6" /> : <RideRatings summary={data} showDrivers empty="No ride ratings in this period." />}
    </section>
  );
}

export default function FleetAnalytics() {
  const [trips, setTrips] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [inspections, setInspections] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      base44.entities.Trip.list("-created_date", 200),
      base44.entities.Vehicle.list("-created_date", 100),
      base44.entities.Inspection.list("-created_date", 500),
    ])
      .then(([t, v, insp]) => { setTrips(t); setVehicles(v); setInspections(insp); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const tripsPerVehicle = vehicles
    .map((v) => ({ name: v.name || "—", trips: trips.filter((t) => t.vehicle_id === v.id).length }))
    .sort((a, b) => b.trips - a.trips)
    .slice(0, 10);

  const avgLoad = vehicles
    .map((v) => ({
      name: v.name || "—",
      load: v.capacity ? Math.round((trips.filter((t) => t.vehicle_id === v.id).length / v.capacity) * 100) : 0,
    }))
    .sort((a, b) => b.load - a.load)
    .slice(0, 10);

  const hourCounts = Array.from({ length: 24 }, (_, h) => ({ hour: `${h}:00`, trips: 0 }));
  trips.forEach((t) => {
    const d = t.scheduled_time ? new Date(t.scheduled_time) : t.created_date ? new Date(t.created_date) : null;
    if (d) hourCounts[d.getHours()].trips++;
  });
  const peakHours = hourCounts.filter((h) => h.trips > 0).sort((a, b) => b.trips - a.trips);

  // Latest recorded fuel level per vehicle, from pre-trip inspections — sorted
  // lowest-first so vehicles that need fuel soonest surface at the top.
  const fuelByVehicle = vehicles
    .map((v) => {
      const latest = inspections
        .filter((i) => i.vehicle_id === v.id && i.fuel_level != null)
        .sort((a, b) => (b.created_date || "").localeCompare(a.created_date || ""))[0];
      return { name: v.name || "—", fuel: latest ? latest.fuel_level : null };
    })
    .filter((f) => f.fuel != null)
    .sort((a, b) => a.fuel - b.fuel)
    .slice(0, 10);

  return (
    <AppLayout title="Fleet Analytics">
      {loading ? (
        <BusLoader className="py-12" />
      ) : (
        <div>
          <KpiRow className="xl:grid-cols-3">
            <Kpi label="Total trips" value={trips.length} icon={TrendingUp} detail="Latest 200 trips" />
            <Kpi label="Vehicles" value={vehicles.length} icon={Bus} />
            <Kpi label="Peak hour" value={peakHours[0]?.hour || "—"} icon={Clock} detail={peakHours[0] ? `${peakHours[0].trips} trips start then` : "No trips yet"} />
          </KpiRow>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <BarPanel title="Trips per vehicle" description="Top 10 vehicles" data={tripsPerVehicle} x="name" y="trips" empty="No trips yet." />
            <BarPanel title="Average passenger load" description="Trips per vehicle as a share of its seats" data={avgLoad} x="name" y="load" unit="%" />
            <BarPanel title="Peak operating hours" description="Trips by scheduled start hour" data={[...peakHours].sort((a, b) => parseInt(a.hour) - parseInt(b.hour))} x="hour" y="trips" empty="No trips yet." />
            <BarPanel title="Fuel level by vehicle" description="Most recent pre-trip inspection reading, lowest first" data={fuelByVehicle} x="name" y="fuel" unit="%" domain={[0, 100]} empty="No fuel readings recorded yet." />
          </div>
          <RatingsPanel />
        </div>
      )}
    </AppLayout>
  );
}
