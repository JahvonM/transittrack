import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MobileSelect } from "@/components/ui/mobile-select";
import ListSkeleton from "@/components/ListSkeleton";
import useFutureAppearance from "@/hooks/useFutureAppearance";
import { ArrowLeft, Car, CheckCircle2, MapPin } from "lucide-react";

export default function BookTaxi() {
  // Follow the phone's Light/Dark setting like the rest of the passenger app (a tester got a white page in dark mode).
  useFutureAppearance(true, "tt-passenger-app");
  const [companies, setCompanies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({
    passenger_name: "",
    phone: "",
    pickup_name: "",
    dropoff_name: "",
    company_id: "",
  });
  const [pickup, setPickup] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(null);
  const [authed, setAuthed] = useState(null);

  useEffect(() => {
    base44.auth.isAuthenticated().then(setAuthed);
  }, []);

  useEffect(() => {
    if (authed !== true) return;
    base44.functions
      .invoke("bookTaxi", { action: "list" })
      .then((res) => setCompanies(res.data?.companies || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [authed]);

  const useMyLocation = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((p) => {
      setPickup({ lat: p.coords.latitude, lng: p.coords.longitude });
      setForm((f) => ({ ...f, pickup_name: f.pickup_name || "My current location" }));
    });
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!form.passenger_name || !form.phone || !form.pickup_name || !form.dropoff_name || !form.company_id) return;
    setSubmitting(true);
    try {
      const res = await base44.functions.invoke("bookTaxi", {
        action: "book",
        ...form,
        pickup_lat: pickup?.lat,
        pickup_lng: pickup?.lng,
      });
      setDone(res.data);
    } catch (err) {
      setDone({ error: err.message || "Booking failed" });
    } finally {
      setSubmitting(false);
    }
  };

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  return (
    <div className="min-h-screen bg-background bg-grid text-foreground">
      <header className="sticky top-0 z-40 h-14 border-b border-border bg-background/70 backdrop-blur-[12px] safe-area-top">
        <div className="max-w-3xl mx-auto px-4 h-full flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5 font-heading font-semibold text-lg">
            <span className="w-8 h-8 rounded-xl bg-primary text-primary-foreground grid place-items-center">
              <Car className="w-4 h-4" />
            </span>
            Book a taxi
          </Link>
          <Link to="/" className="text-sm text-muted-foreground hover:text-foreground inline-flex min-h-12 items-center gap-1 px-2">
            <ArrowLeft className="w-4 h-4" />Back
          </Link>
        </div>
      </header>

      <main className="max-w-md mx-auto px-4 pt-10 pb-24 md:pb-10">
        {authed === null ? (
          <p className="text-sm text-muted-foreground text-center">Checking session…</p>
        ) : authed === false ? (
          <div className="text-center space-y-4 p-6 rounded-[1.25rem] border border-border bg-card/60 backdrop-blur-[12px]">
            <Car className="w-10 h-10 text-primary mx-auto" />
            <h1 className="text-title font-bold">Sign in to book a taxi</h1>
            <p className="text-sm text-muted-foreground">You need an account to request a ride.</p>
            <div className="flex flex-col gap-2">
              <Button asChild className="rounded-full bg-primary text-primary-foreground hover:bg-primary/90">
                <Link to="/login?returnTo=/book-taxi">Sign in</Link>
              </Button>
              <Button asChild variant="outline" className="rounded-full">
                <Link to="/register?returnTo=/book-taxi">Create account</Link>
              </Button>
            </div>
          </div>
        ) : done ? (
          done.error ? (
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="text-center space-y-4">
              <p className="text-destructive">{done.error}</p>
              <Button onClick={() => setDone(null)} variant="outline" className="rounded-full">
                Try again
              </Button>
            </motion.div>
          ) : (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-center space-y-5"
            >
              <CheckCircle2 className="w-14 h-14 text-success mx-auto" />
              <div>
                <h1 className="text-headline font-bold">Taxi booked</h1>
                <p className="text-muted-foreground mt-1">
                  We've sent your request to {done.company}. A driver will be assigned shortly.
                </p>
              </div>
              <div className="text-xs text-muted-foreground">Booking ref: {done.trip_id}</div>
              <Button asChild className="rounded-full bg-primary text-primary-foreground hover:bg-primary/90">
                <Link to="/">Back to home</Link>
              </Button>
            </motion.div>
          )
        ) : (
          <motion.form
            onSubmit={submit}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4 p-6 rounded-[1.25rem] border border-border bg-card/60 backdrop-blur-[12px]"
          >
            <div className="flex items-center gap-2 text-primary">
              <Car className="w-5 h-5" />
              <h1 className="text-title font-bold">Request a taxi</h1>
            </div>
            <p className="text-sm text-muted-foreground -mt-2">We'll match you with an available taxi operator.</p>

            {loading ? (
              <ListSkeleton rows={2} rowClassName="h-10" label="Loading available operators…" />
            ) : companies.length === 0 ? (
              <p className="text-sm text-warning">
                No taxi operators available right now. Please check back later.
              </p>
            ) : (
              <div className="space-y-1.5">
                <Label>Taxi operator</Label>
                <MobileSelect
                  value={form.company_id}
                  onValueChange={(v) => setForm({ ...form, company_id: v })}
                  placeholder="Choose an operator"
                  options={companies.map((c) => ({ value: c.id, label: c.name }))}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Your name</Label>
              <Input value={form.passenger_name} onChange={set("passenger_name")} placeholder="Jane Doe" />
            </div>
            <div className="space-y-1.5">
              <Label>Phone</Label>
              <Input value={form.phone} onChange={set("phone")} placeholder="+1 473-..." />
            </div>
            <div className="space-y-1.5">
              <Label>Pickup location</Label>
              <Input value={form.pickup_name} onChange={set("pickup_name")} placeholder="Hotel lobby, airport, address…" />
              <button
                type="button"
                onClick={useMyLocation}
                className="text-xs text-primary inline-flex items-center gap-1"
              >
                <MapPin className="w-3.5 h-3.5" />
                Use my current location
              </button>
            </div>
            <div className="space-y-1.5">
              <Label>Drop-off</Label>
              <Input value={form.dropoff_name} onChange={set("dropoff_name")} placeholder="Destination" />
            </div>
            <Button
              type="submit"
              className="w-full rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
              disabled={
                submitting ||
                !form.company_id ||
                !form.passenger_name ||
                !form.phone ||
                !form.pickup_name ||
                !form.dropoff_name
              }
            >
              {submitting ? "Requesting…" : "Request taxi"}
            </Button>
          </motion.form>
        )}
      </main>
    </div>
  );
}