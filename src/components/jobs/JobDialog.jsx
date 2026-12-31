import React, { useEffect, useMemo, useState } from "react";
import CustomFieldInputs from "@/components/CustomFieldInputs";
import { useOperator } from "@/hooks/useOperator";
import { cleanCustomValues, fieldsFor, missingRequired } from "../../../base44/shared/customFields.ts";
import { AlertTriangle, ArrowDown, ArrowLeftRight, ArrowUp, Copy, Plus, Trash2, XCircle } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { Segmented, StatusChip } from "@/components/admin/kit";
import { cn } from "@/lib/utils";
import PlaceField from "@/components/jobs/PlaceField";
import ClientDialog from "@/components/jobs/ClientDialog";
import TrackingLinks from "@/components/jobs/TrackingLinks";
import RepeatSection from "@/components/jobs/RepeatSection";
import { JOB_ICONS } from "@/components/jobs/JobTypeIcon";
import { orderedJobPlaces } from "@/lib/jobPlaces";
import {
  CURRENCIES, JOB_TYPES, addMinutesToInput, busAvailability, defaultMinutes, findClashes, flightPickupNote, fromLocalInput, isAirportJob,
  jobTypeOf, jobWindow, listPrice, pickupFromFlight, toLocalInput,
} from "@/lib/jobs";
import { copyForm, hasReturnTrip, repeatCopies, repeatDays, returnTripForm } from "@/lib/jobCopies";
import { STATUS_LABEL } from "@/lib/trip";
import { errorData } from "@/lib/requestError";
import { noteOwnChange } from "@/lib/adminAlerts";

const NONE = "__none";
const placeOf = (t, side) => (t?.[`${side}_name`] ? {
  name: t[`${side}_name`], address: t[`${side}_address`] || "", lat: t[`${side}_lat`] ?? null, lng: t[`${side}_lng`] ?? null,
  ...(side === "pickup" && t.route_id ? { route_id: t.route_id, route_name: t.route_name } : {}),
} : null);
const timeOf = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const NO_REPEAT = { on: false, weekdays: new Set(), until: "" };

// The form's starting values. startTouched: the pickup time was chosen on
// purpose (typed, an existing job, a time tapped on the timeline), so a flight
// time no longer moves it. preset: { form } from the timeline, a return trip
// or a copy.
function blankForm(day, job, draft, preset) {
  if (!job && !draft && preset?.form) {
    const f = { ...blankForm(day, null), ...preset.form };
    if (preset.form.start !== undefined && preset.form.end === undefined) f.end = f.start ? addMinutesToInput(f.start, defaultMinutes(f.job_type)) : "";
    return f;
  }
  if (!job && draft) {
    const start = toLocalInput(draft.scheduled_time);
    return {
      ...blankForm(day, null),
      job_type: draft.job_type, start, startTouched: !!start, end: start ? addMinutesToInput(start, defaultMinutes(draft.job_type)) : "",
      flight_number: draft.flight_number || "", pickup: draft.pickup, dropoff: draft.dropoff,
      guests: draft.guests ?? "", luggage: draft.luggage ?? "", passenger_name: draft.passenger_name || "",
      passenger_phone: draft.passenger_phone || "", notes: draft.notes || "", shared: draft.shared_with_company === true,
    };
  }
  if (job) {
    const type = jobTypeOf(job);
    return {
      job_type: type, client_id: job.client_id || "", vehicle_id: job.vehicle_id || "",
      start: toLocalInput(job.scheduled_time), startTouched: true, end: toLocalInput(job.end_time), endTouched: !!job.end_time,
      flight_number: job.flight_number || "", flight_time: toLocalInput(job.flight_time),
      pickup: placeOf(job, "pickup"), dropoff: placeOf(job, "dropoff"), stops: (job.stops || []).map((s) => ({ ...s })),
      guests: job.guests ?? "", luggage: job.luggage ?? "", passenger_name: job.passenger_name || "", passenger_phone: job.passenger_phone || "",
      notes: job.notes || "", price: job.price ?? "", currency: job.currency || "XCD", shared: job.shared_with_company === true,
      custom: { ...(job.custom_values || {}) },
    };
  }
  const start = day ? `${day}T09:00` : "";
  return {
    job_type: "airport_pickup", client_id: "", vehicle_id: "", start, startTouched: false,
    end: start ? addMinutesToInput(start, defaultMinutes("airport_pickup")) : "", endTouched: false,
    flight_number: "", flight_time: "", pickup: null, dropoff: null, stops: [], guests: "", luggage: "",
    passenger_name: "", passenger_phone: "", notes: "", price: "", currency: "XCD", shared: false, custom: {},
  };
}

// Create or change a job: what kind, for whom, which bus, when, where, and
// what the driver should know. Saving tells the bus's tablet within a minute.
// A saved job can start its return trip or a copy (onStartNew(preset)), and
// any job can repeat on chosen weekdays.
export default function JobDialog({ open, onOpenChange, job, draft = null, preset = null, day, vehicles = [], places = [], clients = [], trips = [], onSaved, onStartNew, onPlaceSaved, onClientSaved }) {
  const { toast } = useToast();
  const [form, setForm] = useState(() => blankForm(day, job, draft, preset));
  // The office's own job fields (Admin → Settings → Your own fields).
  const customFields = useOperator().custom_fields;
  const [repeat, setRepeat] = useState(NO_REPEAT);
  const [saving, setSaving] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelEmail, setCancelEmail] = useState(true);
  const [clientOpen, setClientOpen] = useState(false);
  const [newClients, setNewClients] = useState([]);

  useEffect(() => {
    if (!open) return;
    setForm(blankForm(day, job, draft, preset));
    setRepeat(NO_REPEAT);
    setConfirmCancel(false);
    setNewClients([]);
  }, [open, job, day, draft, preset]);

  const allClients = useMemo(() => {
    const ids = new Set(clients.map((c) => c.id));
    return [...clients, ...newClients.filter((c) => !ids.has(c.id))].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }, [clients, newClients]);
  const airport = orderedJobPlaces(places).find((p) => p.kind === "airport");
  const airportPlace = airport ? { name: airport.name, address: airport.address || "", lat: airport.lat ?? null, lng: airport.lng ?? null, notes: airport.notes || "" } : null;
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  // The client's price for this kind of job, until someone types their own.
  const withListPrice = (f, client) => {
    if (f.price !== "" && !f.priceFromList) return f;
    const p = listPrice(client, f.job_type);
    return p == null ? { ...f, price: f.priceFromList ? "" : f.price, priceFromList: false } : { ...f, price: String(p), priceFromList: true };
  };
  const setType = (job_type) => setForm((f) => {
    const fromFlight = !f.startTouched && pickupFromFlight(job_type, f.flight_time);
    const start = fromFlight || f.start;
    return withListPrice({
      ...f, job_type, start,
      end: f.endTouched || !start ? f.end : addMinutesToInput(start, defaultMinutes(job_type)),
      pickup: f.pickup || (job_type === "airport_pickup" ? airportPlace : null),
      dropoff: f.dropoff || (job_type === "airport_dropoff" ? airportPlace : null),
    }, allClients.find((c) => c.id === f.client_id));
  });
  // The airport is filled in for a new airport pickup (also when places load
  // after the form opened). Checked against the form as it is now, not as it
  // was when another job was last open.
  useEffect(() => {
    if (!open || job || !airportPlace) return;
    setForm((f) => (f.job_type === "airport_pickup" && !f.pickup ? { ...f, pickup: airportPlace } : f));
  }, [open, job, airport?.id]);
  const setStart = (start) => setForm((f) => ({ ...f, start, startTouched: true, end: f.endTouched ? f.end : addMinutesToInput(start, defaultMinutes(f.job_type)) }));
  // "Use 2:35 PM": the pickup follows the flight again.
  const followFlight = () => setForm((f) => {
    const start = pickupFromFlight(f.job_type, f.flight_time);
    return start ? { ...f, start, startTouched: false, end: f.endTouched ? f.end : addMinutesToInput(start, defaultMinutes(f.job_type)) } : f;
  });
  // The flight time sets the pickup time until that is chosen by hand.
  const setFlightTime = (flight_time) => setForm((f) => {
    const start = !f.startTouched && pickupFromFlight(f.job_type, flight_time);
    if (!start) return { ...f, flight_time };
    return { ...f, flight_time, start, end: f.endTouched ? f.end : addMinutesToInput(start, defaultMinutes(f.job_type)) };
  });
  const setClient = (value) => {
    const client_id = value === NONE ? "" : value;
    const client = allClients.find((c) => c.id === client_id);
    setForm((f) => withListPrice({ ...f, client_id, currency: (f.price === "" || f.priceFromList) && client?.currency ? client.currency : f.currency }, client));
  };

  const vehicle = vehicles.find((v) => v.id === form.vehicle_id);
  // A job not yet given to a bus still belongs to a company; with one
  // company among the buses that is clear.
  const companies = [...new Set(vehicles.map((v) => v.company_id).filter(Boolean))];
  const companyId = vehicle?.company_id || job?.company_id || (companies.length === 1 ? companies[0] : "");
  const companyName = vehicle?.company_name || job?.company_name || vehicles.find((v) => v.company_id === companyId)?.company_name || "";
  const scheduled = fromLocalInput(form.start);
  const endIso = fromLocalInput(form.end);
  const tour = form.job_type === "hotel_tour";
  const clashes = findClashes({ id: job?.id, vehicle_id: form.vehicle_id, job_type: form.job_type, scheduled_time: scheduled, end_time: endIso }, trips);
  const missingCustom = missingRequired(customFields, "job", form.custom);
  const problems = [
    !scheduled && "the pickup time",
    !form.pickup && "the pickup place",
    !form.dropoff && "the drop-off place",
    !companyId && "a bus",
    endIso && scheduled && Date.parse(endIso) <= Date.parse(scheduled) && "a finish time after the pickup",
    tour && form.stops.length === 0 && "at least one tour stop",
    ...missingCustom,
  ].filter(Boolean);
  const locked = job && ["completed", "cancelled"].includes(job.status);

  // Which buses are free at this job's time (null until it has a time).
  const availability = busAvailability({ id: job?.id, job_type: form.job_type, scheduled_time: scheduled, end_time: endIso }, vehicles, trips);
  const freeCount = availability?.filter((a) => a.clashes.length === 0).length ?? 0;
  const slot = jobWindow({ job_type: form.job_type, scheduled_time: scheduled, end_time: endIso });
  const busHint = (v) => {
    const seats = Number(v.capacity) > 0 ? `${v.capacity} seats` : "";
    const a = availability?.find((x) => x.vehicle.id === v.id);
    if (!a) return seats;
    const first = a.clashes.length ? jobWindow(a.clashes[0]) : null;
    return (
      <>
        {seats}{seats && " · "}
        {first
          ? <span className="text-warning">Busy {clock(first.start)}–{clock(first.end)}{a.clashes.length > 1 ? ` +${a.clashes.length - 1}` : ""}</span>
          : <span className="text-success">Free</span>}
      </>
    );
  };
  const guests = form.guests === "" ? 0 : Number(form.guests);
  const tooMany = Number(vehicle?.capacity) > 0 && guests > Number(vehicle.capacity);
  const flightPickup = isAirportJob(form.job_type) ? pickupFromFlight(form.job_type, form.flight_time) : "";

  // Repeats: the job as it will be saved, for the preview and the copies.
  const firstDay = form.start ? form.start.split("T")[0] : "";
  const canRepeat = !locked && !draft;
  const repeatBase = useMemo(() => ({
    job_type: form.job_type, vehicle_id: form.vehicle_id || "", scheduled_time: scheduled, end_time: endIso,
    flight_time: isAirportJob(form.job_type) ? fromLocalInput(form.flight_time) : null,
    pickup_name: form.pickup?.name || "", dropoff_name: form.dropoff?.name || "",
  }), [form.job_type, form.vehicle_id, scheduled, endIso, form.flight_time, form.pickup?.name, form.dropoff?.name]);
  const startNew = (make, title, note) => onStartNew?.({ form: make(blankForm(day, job)), title, note });

  const save = async () => {
    setSaving(true);
    try {
      const place = (side, p) => ({ [`${side}_name`]: p.name, [`${side}_address`]: p.address || "", [`${side}_lat`]: p.lat ?? null, [`${side}_lng`]: p.lng ?? null });
      const data = {
        job_type: form.job_type, client_id: form.client_id || "",
        vehicle_id: vehicle?.id || "", vehicle_name: vehicle?.name || "", plate_number: vehicle?.plate_number || "",
        driver_email: vehicle?.driver_email || "", driver_name: vehicle?.driver_name || "",
        company_id: companyId, company_name: companyName,
        route_id: form.pickup.route_id || "", route_name: form.pickup.route_name || "",
        ...place("pickup", form.pickup), ...place("dropoff", form.dropoff),
        scheduled_time: scheduled, end_time: endIso,
        flight_number: isAirportJob(form.job_type) ? form.flight_number.trim().toUpperCase() : "",
        flight_time: isAirportJob(form.job_type) ? fromLocalInput(form.flight_time) : null,
        stops: tour ? form.stops.map(({ name, address, lat, lng, reached_at }) => ({ name, address: address || "", lat: lat ?? null, lng: lng ?? null, ...(reached_at ? { reached_at } : {}) })) : [],
        guests: form.guests === "" ? null : Number(form.guests), luggage: form.luggage === "" ? null : Number(form.luggage),
        passenger_name: form.passenger_name.trim(), passenger_phone: form.passenger_phone.trim(), notes: form.notes.trim(),
        price: form.price === "" ? null : Number(form.price), currency: form.currency,
        // Shown in the bus company's portal, with the bus while the job is under way.
        shared_with_company: !!(form.shared && companyId),
        ...(fieldsFor(customFields, "job").length || job?.custom_values ? { custom_values: cleanCustomValues(customFields, "job", form.custom, job?.custom_values) } : {}),
      };
      const saved = job ? await base44.entities.Trip.update(job.id, data) : await base44.entities.Trip.create({ ...data, status: "scheduled" });
      // Your own change doesn't pop up for you (Admin notices).
      noteOwnChange(saved?.id || job?.id);
      // Repeats: copies on the chosen days, made after the job itself is safe.
      let repeated = "";
      if (canRepeat && repeat.on) {
        const { copies } = repeatCopies(data, repeatDays(firstDay, repeat.weekdays, repeat.until).days, trips);
        if (copies.length) {
          try {
            const made = await base44.entities.Trip.bulkCreate(copies.map((c) => ({ ...c, status: "scheduled" })));
            (Array.isArray(made) ? made : []).forEach((m) => noteOwnChange(m?.id));
            repeated = ` Also ${copies.length === 1 ? "1 more job" : `${copies.length} more jobs`} on the days you chose.`;
          } catch (e) {
            toast({ title: "The job is saved, but its repeats weren't", description: errorData(e).error || "Open the job and turn Repeat on again.", variant: "destructive" });
          }
        }
      }
      if (!draft) toast({ title: job ? "Job updated" : "Job created", description: (vehicle ? `${vehicle.name}'s tablet shows it within a minute.` : "Give it a bus when you're ready.") + repeated });
      // A job made from a website request: the caller confirms it and tells the
      // customer (it reports its own problems; the job is saved either way).
      if (draft) await onSaved?.(saved); else onSaved?.(saved);
      onOpenChange(false);
    } catch (e) {
      toast({ title: "Couldn't save the job", description: errorData(e).error || "Check the connection and try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const cancelJob = async () => {
    setSaving(true);
    try {
      noteOwnChange(job.id);
      await base44.entities.Trip.update(job.id, { status: "cancelled", cancelled_at: new Date().toISOString() });
    } catch (e) {
      toast({ title: "Couldn't cancel the job", description: errorData(e).error || "Check the connection and try again.", variant: "destructive" });
      setSaving(false);
      return;
    }
    // The job is cancelled whatever happens to the email.
    const offTablet = job.vehicle_name ? `It comes off ${job.vehicle_name}'s tablet.` : "";
    let emailNote = "";
    if (cancelEmail) {
      try {
        const r = (await base44.functions.invoke("bookingRequest", { action: "cancel_notice", trip_id: job.id, reason: cancelReason.trim() })).data || {};
        emailNote = r.emailed ? `We emailed ${r.to}.` : r.why === "no_email" ? "No customer email on this job, so nobody was emailed." : "The customer email couldn't be sent.";
      } catch (e) {
        emailNote = `The customer email couldn't be sent: ${errorData(e).error || "check the connection"}.`;
      }
    }
    toast({ title: "Job cancelled", description: [offTablet, emailNote].filter(Boolean).join(" ") || undefined });
    setSaving(false);
    onSaved?.();
    onOpenChange(false);
  };

  const moveStop = (i, by) => set({ stops: (() => { const s = [...form.stops]; const [x] = s.splice(i, 1); s.splice(i + by, 0, x); return s; })() });
  const near = form.pickup?.lat != null ? { lat: form.pickup.lat, lng: form.pickup.lng } : undefined;
  const num = (key, label, max) => (
    <div className="space-y-1.5">
      <Label htmlFor={`job-${key}`}>{label}</Label>
      <Input id={`job-${key}`} type="number" inputMode="numeric" min={0} max={max} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {job ? "Edit job" : draft ? "Make a job from this request" : preset?.title || "New job"}
            {job && <StatusChip status={job.status}>{STATUS_LABEL[job.status] || job.status}</StatusChip>}
          </DialogTitle>
          <DialogDescription>
            {locked ? "This job is finished; it can't be changed." : draft ? "Check the details, choose the bus and the price. Saving confirms the ride and emails the customer." : !job && preset?.note ? preset.note : "The bus's tablet shows the job and any change within a minute."}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={locked || saving} className="min-w-0 space-y-4">
          <Segmented label="Kind of job" value={form.job_type} onChange={setType} size="sm"
            options={JOB_TYPES.map((t) => ({ value: t.id, label: t.label, icon: JOB_ICONS[t.id] }))} />

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="job-client">Client</Label>
              <div className="flex gap-2">
                <Select value={form.client_id || NONE} onValueChange={setClient}>
                  <SelectTrigger id="job-client"><SelectValue placeholder="Choose a client" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>No client</SelectItem>
                    {allClients.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Button type="button" variant="outline" size="icon" className="shrink-0" onClick={() => setClientOpen(true)} aria-label="Add a client" title="Add a client">
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="relative">
                <Label htmlFor="job-bus">Bus and driver</Label>
                {/* How many buses are free from pickup to finish; each bus says in the list. */}
                {availability && vehicles.length > 0 && !locked && (
                  <span className={cn("absolute right-0 top-1/2 -translate-y-1/2 text-caption", freeCount === 0 ? "text-warning" : "text-muted-foreground")} title={`From ${clock(slot.start)} to ${clock(slot.end)}`}>
                    {freeCount === vehicles.length ? (vehicles.length === 1 ? "Free then" : "All free then") : freeCount === 0 ? "None free then" : `${freeCount} of ${vehicles.length} free then`}
                  </span>
                )}
              </div>
              <Select value={form.vehicle_id || NONE} onValueChange={(v) => set({ vehicle_id: v === NONE ? "" : v })}>
                <SelectTrigger id="job-bus"><SelectValue placeholder="Choose a bus" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Not given to a bus yet</SelectItem>
                  {vehicles.map((v) => <SelectItem key={v.id} value={v.id} hint={busHint(v)}>{v.name} · {v.driver_name || "no driver"}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="job-start">Pickup time</Label>
              <Input id="job-start" type="datetime-local" value={form.start} onChange={(e) => setStart(e.target.value)} aria-describedby={flightPickup ? "job-start-help" : undefined} />
              {flightPickup && !locked && (form.start === flightPickup
                ? <p id="job-start-help" className="text-caption text-muted-foreground">Set from the flight: {flightPickupNote(form.job_type)}.</p>
                : <p id="job-start-help" className="text-caption text-muted-foreground">
                    <button type="button" className="font-semibold text-primary" onClick={followFlight}>Use {clock(Date.parse(fromLocalInput(flightPickup)))}</button>, {flightPickupNote(form.job_type)}.
                  </p>)}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="job-end">{tour ? "Back by" : "Finished by"}</Label>
              <Input id="job-end" type="datetime-local" value={form.end} onChange={(e) => set({ end: e.target.value, endTouched: true })} />
            </div>
          </div>

          {isAirportJob(form.job_type) && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="job-flight">Flight number</Label>
                <Input id="job-flight" value={form.flight_number} onChange={(e) => set({ flight_number: e.target.value })} placeholder="e.g. AA 1234" maxLength={20} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-flight-time">{form.job_type === "airport_pickup" ? "Lands at" : "Departs at"}</Label>
                <Input id="job-flight-time" type="datetime-local" value={form.flight_time} onChange={(e) => setFlightTime(e.target.value)} />
              </div>
            </div>
          )}

          {clashes.length > 0 && (
            <div role="status" className="flex gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-body-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              <div>
                <p className="font-semibold">{vehicle?.name || "This bus"} already has {clashes.length === 1 ? "a job" : `${clashes.length} jobs`} at this time</p>
                {clashes.slice(0, 3).map((c) => (
                  <p key={c.id} className="text-muted-foreground">{timeOf(c.scheduled_time)}: {c.pickup_name} to {c.dropoff_name}</p>
                ))}
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <PlaceField id="job-pickup" label={tour ? "Pick guests up at" : "Pickup"} value={form.pickup} onChange={(pickup) => set({ pickup })} places={places} onPlaceSaved={onPlaceSaved} proximity={near} />
            <div className="space-y-1">
              <PlaceField id="job-dropoff" label={tour ? "Bring guests back to" : "Drop-off"} value={form.dropoff} onChange={(dropoff) => set({ dropoff })} places={places} onPlaceSaved={onPlaceSaved} proximity={near} />
              {!form.dropoff && form.pickup && (
                <button type="button" className="text-caption font-semibold text-primary" onClick={() => set({ dropoff: { ...form.pickup } })}>Same as pickup</button>
              )}
            </div>
          </div>

          {tour && (
            <div className="space-y-2 rounded-xl border border-border p-3">
              <p className="text-body-sm font-semibold">Tour stops, in order</p>
              {form.stops.length === 0 && <p className="text-caption text-muted-foreground">Add the places the tour visits.</p>}
              <ol className="space-y-1.5">
                {form.stops.map((s, i) => (
                  <li key={`${s.name}-${i}`} className="flex items-center gap-2 rounded-lg bg-secondary/50 px-2 py-1.5">
                    <span className="w-5 text-center text-caption font-semibold tabular-nums text-muted-foreground">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-body-sm">{s.name}{s.reached_at ? " · reached" : ""}</span>
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7" disabled={i === 0} onClick={() => moveStop(i, -1)} aria-label={`Move ${s.name} up`}><ArrowUp className="h-3.5 w-3.5" /></Button>
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7" disabled={i === form.stops.length - 1} onClick={() => moveStop(i, 1)} aria-label={`Move ${s.name} down`}><ArrowDown className="h-3.5 w-3.5" /></Button>
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-danger" onClick={() => set({ stops: form.stops.filter((_, j) => j !== i) })} aria-label={`Remove ${s.name}`}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </li>
                ))}
              </ol>
              {form.stops.length < 30 && (
                <PlaceField key={form.stops.length} id="job-stop" label="Add a stop" value={null} onChange={(p) => p && set({ stops: [...form.stops, p] })} places={places} routes={[]} proximity={near} />
              )}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="job-guest">Lead guest</Label>
              <Input id="job-guest" value={form.passenger_name} onChange={(e) => set({ passenger_name: e.target.value })} placeholder="e.g. Mr and Mrs Smith" maxLength={80} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="job-phone">Guest phone</Label>
              <Input id="job-phone" type="tel" value={form.passenger_phone} onChange={(e) => set({ passenger_phone: e.target.value })} maxLength={40} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {num("guests", "Guests", 500)}
            {num("luggage", "Bags", 500)}
            <div className="space-y-1.5">
              <Label htmlFor="job-price">Price</Label>
              <Input id="job-price" type="number" inputMode="decimal" min={0} step="0.01" value={form.price} onChange={(e) => set({ price: e.target.value, priceFromList: false })} aria-describedby={form.priceFromList ? "job-price-from" : undefined} />
              {form.priceFromList && <p id="job-price-from" className="text-xs text-muted-foreground">From the client's price list</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="job-currency">Currency</Label>
              <Select value={form.currency} onValueChange={(currency) => set({ currency })}>
                <SelectTrigger id="job-currency"><SelectValue /></SelectTrigger>
                <SelectContent>{CURRENCIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          {tooMany && (
            <p role="status" className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-body-sm">
              <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              {vehicle.name} has {vehicle.capacity} seats; this job has {guests} guests.
            </p>
          )}
          {companyId && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-border p-3">
              <div className="min-w-0">
                <Label htmlFor="job-shared" className="font-semibold">Show to {companyName || "the bus company"}</Label>
                <p id="job-shared-help" className="text-caption text-muted-foreground">They see this job in their portal, and the bus on their map while it's on the way. It goes from their map when the job ends.</p>
              </div>
              <Switch id="job-shared" aria-describedby="job-shared-help" checked={form.shared} onCheckedChange={(shared) => set({ shared })} />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="job-notes">Notes for the driver</Label>
            <Textarea id="job-notes" value={form.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="e.g. Hold a sign with the guest's name; child seat needed" maxLength={2000} rows={2} />
          </div>
          <CustomFieldInputs fields={customFields} place="job" values={form.custom || {}} onChange={(custom) => set({ custom })} idPrefix="job-cf" />
          {canRepeat && (
            <RepeatSection value={repeat} onChange={setRepeat} firstDay={firstDay} base={repeatBase} trips={trips} busName={vehicle?.name} />
          )}
        </fieldset>

        {job && onStartNew && (
          <div className="flex flex-wrap gap-2">
            {hasReturnTrip(job) && (
              <Button type="button" variant="outline" className="flex-1" disabled={saving}
                onClick={() => startNew(returnTripForm, "Return trip", "The way back: the two places swapped, the same guests, bus and price. Choose the time.")}>
                <ArrowLeftRight className="h-4 w-4" /> Make the return trip
              </Button>
            )}
            <Button type="button" variant="outline" className="flex-1" disabled={saving}
              onClick={() => startNew(copyForm, "Copy of a job", "The same job on the next day. Change the day or anything else, then create it.")}>
              <Copy className="h-4 w-4" /> Copy to another day
            </Button>
          </div>
        )}

        {job && !locked && <TrackingLinks job={job} />}

        {!locked && (
          <div className="space-y-2">
            {problems.length > 0 && <p className="text-caption text-muted-foreground">Still needed: {problems.join(", ")}.</p>}
            <Button className="w-full" onClick={save} disabled={saving || problems.length > 0}>
              {saving ? "Saving…" : job ? "Save changes" : "Create job"}
            </Button>
            {job && (confirmCancel ? (
              <div className="space-y-2 rounded-xl border border-border p-3">
                <label className="flex items-center justify-between gap-3 text-body-sm font-semibold" htmlFor="job-cancel-email">
                  Email the customer that it's cancelled
                  <Switch id="job-cancel-email" checked={cancelEmail} onCheckedChange={setCancelEmail} />
                </label>
                {cancelEmail && (
                  <div className="space-y-1">
                    <Label htmlFor="job-cancel-reason">Reason for the customer (optional)</Label>
                    <Textarea id="job-cancel-reason" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} maxLength={300} rows={2} placeholder="e.g. The flight was cancelled" />
                    <p className="text-caption text-muted-foreground">Goes to whoever asked for the ride: the website or company request, or the job's client.</p>
                  </div>
                )}
                <div className="flex gap-2">
                  <Button variant="destructive" className="flex-1" onClick={cancelJob} disabled={saving}>Yes, cancel this job</Button>
                  <Button variant="outline" className="flex-1" onClick={() => setConfirmCancel(false)} disabled={saving}>Keep it</Button>
                </div>
              </div>
            ) : (
              <Button variant="ghost" className="w-full text-danger hover:text-danger" onClick={() => setConfirmCancel(true)} disabled={saving}>
                <XCircle className="h-4 w-4" /> Cancel job
              </Button>
            ))}
          </div>
        )}
        <ClientDialog open={clientOpen} onOpenChange={setClientOpen} onSaved={(c) => { setNewClients((prev) => [...prev, c]); setClient(c.id); onClientSaved?.(c); }} />
      </DialogContent>
    </Dialog>
  );
}
