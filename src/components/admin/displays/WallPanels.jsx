import React, { useState } from "react";
import { Bus, CheckCircle2, ChevronDown, Fuel, Mic, MicOff, Minus, Package, Phone, Plus, Send, TriangleAlert, Undo2, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { haptics } from "@/lib/haptics";
import { clock, untilText } from "@/lib/officeDisplay";
import { formatAge } from "@/components/system/status";
import { speechSupported } from "@/lib/officeNotes";

// The wall iPad's working panels beside the remote: today's jobs (assign a
// bus or driver, mark done), the buses (tap for details and the driver's
// phone), a message to the drivers' tablets, and fuel. Late buses sit across
// the top with a Call button. Every change goes through the wall remote's own
// credential, for its screen's companies only (officeDisplay).

const BTN = "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 text-sm font-semibold hover:bg-accent disabled:opacity-50 active:scale-[0.98]";
const PRIMARY = "inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-primary px-4 text-base font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50";
const FIELD = "min-h-[48px] w-full rounded-xl border border-input bg-background px-3 text-base";
const tel = (phone) => `tel:${String(phone).replace(/[^\d+]/g, "")}`;

export function LateBanner({ late }) {
  if (!late?.length) return null;
  return (
    <section aria-label="Late buses" className="rounded-2xl border-2 border-danger bg-danger/10 p-3">
      <ul className="space-y-2">
        {late.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex min-w-0 items-center gap-2 font-semibold text-danger">
              <TriangleAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="min-w-0">{l.bus || "A bus"} is {l.minutes_late} min late for {l.title}{l.from ? ` at ${l.from}` : ""}{l.driver ? ` · ${l.driver}` : ""}</span>
            </p>
            {l.driver_phone
              ? <a href={tel(l.driver_phone)} className={cn(BTN, "border-danger text-danger")}><Phone className="h-4 w-4" aria-hidden="true" />Call {l.driver ? l.driver.split(" ")[0] : "the driver"}</a>
              : <span className="text-body-sm text-muted-foreground">No phone number saved</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function JobsPanel({ jobs, bookings, assign, busy, onAssign, onDone }) {
  const [open, setOpen] = useState("");
  return (
    <div>
      {!jobs.length ? <p className="py-3 text-body-sm text-muted-foreground">No more jobs today.</p> : (
        <ul className="divide-y divide-border">
          {jobs.map((j) => (
            <li key={j.id} className="py-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold"><span className="tabular-nums">{clock(j.at)}</span> · {j.title}{j.late && <span className="ml-2 text-body-sm font-semibold text-warning">Late</span>}</p>
                  <p className="truncate text-body-sm text-muted-foreground">{[j.from && j.to ? `${j.from} → ${j.to}` : j.from || j.to, j.bus || "No bus", j.driver || "No driver", j.guests ? `${j.guests} guests` : ""].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button type="button" className={BTN} aria-expanded={open === j.id} onClick={() => setOpen(open === j.id ? "" : j.id)}>Assign<ChevronDown className="h-4 w-4" aria-hidden="true" /></button>
                  <button type="button" className={BTN} disabled={busy} onClick={() => { haptics.tap?.(); onDone(j); }}><CheckCircle2 className="h-4 w-4" aria-hidden="true" />Done</button>
                </div>
              </div>
              {open === j.id && <AssignForm job={j} assign={assign} busy={busy} onAssign={async (x) => { if (await onAssign(j, x)) setOpen(""); }} />}
            </li>
          ))}
        </ul>
      )}
      {bookings?.length > 0 && (
        <div className="mt-4 rounded-xl border border-border p-3">
          <p className="font-semibold">{bookings.length} booking request{bookings.length === 1 ? "" : "s"} waiting</p>
          <ul className="mt-1 space-y-1 text-body-sm">
            {bookings.map((b) => <li key={b.id}>{b.requested_time ? clock(b.requested_time) : ""} {b.kind}{b.pickup_name ? ` from ${b.pickup_name}` : ""}{b.guests ? ` · ${b.guests} guests` : ""}{b.company_name ? ` · ${b.company_name}` : ""}</li>)}
          </ul>
          <p className="mt-2 text-caption text-muted-foreground">Accept or decline them in Admin → Bookings: that sets the price and emails the customer.</p>
        </div>
      )}
    </div>
  );
}

function AssignForm({ job, assign, busy, onAssign }) {
  const [bus, setBus] = useState(job.vehicle_id || "");
  const [driver, setDriver] = useState("");
  return (
    <div className="mt-2 grid gap-2 rounded-xl bg-muted/50 p-3 sm:grid-cols-[1fr_1fr_auto]">
      <label className="text-body-sm font-semibold">Bus
        <select className={FIELD} value={bus} onChange={(e) => setBus(e.target.value)}>
          <option value="">No bus</option>
          {assign.buses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </label>
      <label className="text-body-sm font-semibold">Driver
        <select className={FIELD} value={driver} onChange={(e) => setDriver(e.target.value)}>
          <option value="">Keep {job.driver || "no driver"}</option>
          {assign.drivers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      <button type="button" className={cn(PRIMARY, "self-end")} disabled={busy}
        onClick={() => onAssign({ vehicle_id: bus, ...(driver ? { driver_id: driver } : {}) })}>Save</button>
    </div>
  );
}

export function BusesPanel({ buses, now }) {
  const [open, setOpen] = useState("");
  if (!buses.length) return <p className="py-3 text-body-sm text-muted-foreground">No buses.</p>;
  return (
    <ul className="divide-y divide-border">
      {buses.map((b) => {
        const seen = b.last_location_update ? now - Date.parse(b.last_location_update) : null;
        const moving = b.speed != null && b.speed > 1;
        return (
          <li key={b.id}>
            <button type="button" aria-expanded={open === b.id} onClick={() => setOpen(open === b.id ? "" : b.id)} className="flex min-h-[56px] w-full items-center justify-between gap-3 py-2 text-left">
              <span className="min-w-0">
                <span className="flex items-center gap-2 font-semibold"><Bus className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{b.name}{b.plate_number ? <span className="text-body-sm font-normal text-muted-foreground">{b.plate_number}</span> : null}</span>
                <span className="block truncate text-body-sm text-muted-foreground">
                  {!b.in_service ? "Out of service" : b.current_job ? `${b.current_job.status === "arrived" ? "At pickup" : "On the way"}: ${b.current_job.title}` : b.next_job ? `Next: ${clock(b.next_job.at)} ${b.next_job.title}` : b.shift_started_at ? "Free" : "Not started"}
                </span>
              </span>
              <span className={cn("shrink-0 text-body-sm font-semibold", moving ? "text-success" : "text-muted-foreground")}>{moving ? `${Math.round(b.speed * 3.6)} km/h` : seen !== null ? formatAge(seen) : ""}</span>
            </button>
            {open === b.id && (
              <div className="mb-2 space-y-1 rounded-xl bg-muted/50 p-3 text-body-sm">
                <p className="flex items-center gap-2"><UserRound className="h-4 w-4" aria-hidden="true" />{b.driver_name || "No driver on shift"}{b.shift_started_at ? ` · in since ${clock(b.shift_started_at)}` : ""}</p>
                {b.current_job?.to && <p>Going to {b.current_job.to}</p>}
                {b.next_job && <p>Next job {clock(b.next_job.at)} ({untilText(b.next_job.at, now).toLowerCase()}): {b.next_job.title}{b.next_job.from ? ` from ${b.next_job.from}` : ""}</p>}
                <p>Last position {seen !== null ? formatAge(seen) : "unknown"}{b.tracking_active ? "" : " · tracking off"}</p>
                {b.driver_phone && <a href={tel(b.driver_phone)} className={cn(BTN, "mt-1")}><Phone className="h-4 w-4" aria-hidden="true" />Call {b.driver_name ? b.driver_name.split(" ")[0] : "the driver"}</a>}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function MessageDriversPanel({ buses, busy, onSend }) {
  const [text, setText] = useState("");
  const [to, setTo] = useState("");
  const [listening, setListening] = useState(false);
  const listen = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    const r = new SR();
    r.lang = navigator.language || "en-US";
    r.onresult = (ev) => setText(String(ev.results?.[0]?.[0]?.transcript || "").slice(0, 300));
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    setListening(true);
    try { r.start(); } catch { setListening(false); }
  };
  return (
    <form aria-label="Message the drivers" onSubmit={async (e) => { e.preventDefault(); if (!text.trim()) return; haptics.tap?.(); if (await onSend({ text: text.trim(), ...(to ? { vehicle_id: to } : {}) })) setText(""); }}>
      <label className="block text-body-sm font-semibold">To
        <select className={FIELD} value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">Every bus in service</option>
          {buses.filter((b) => b.in_service).map((b) => <option key={b.id} value={b.id}>{b.name}{b.driver_name ? ` (${b.driver_name})` : ""}</option>)}
        </select>
      </label>
      <label htmlFor="drivers-message" className="mt-3 block text-body-sm font-semibold">Message</label>
      <div className="flex gap-2">
        <textarea id="drivers-message" value={text} onChange={(e) => setText(e.target.value.slice(0, 300))} rows={3} maxLength={300}
          placeholder="Road closed at Grand Anse, use the back road" className="w-full resize-none rounded-xl border border-input bg-background px-3 py-2 text-base" />
        {speechSupported() && (
          <button type="button" onClick={listen} aria-pressed={listening} aria-label={listening ? "Listening" : "Say the message"} className={cn(BTN, "w-12 shrink-0 px-0", listening && "border-primary bg-primary text-primary-foreground")}>
            {listening ? <MicOff className="h-5 w-5" aria-hidden="true" /> : <Mic className="h-5 w-5" aria-hidden="true" />}
          </button>
        )}
      </div>
      <p className="mt-1 text-caption text-muted-foreground">It pops up in the bus's dispatch chat on the driver's tablet.</p>
      <button type="submit" disabled={busy || !text.trim()} className={cn(PRIMARY, "mt-3 w-full")}><Send className="h-5 w-5" aria-hidden="true" />Send to {to ? buses.find((b) => b.id === to)?.name || "the bus" : "every bus"}</button>
    </form>
  );
}

export function FuelPanel({ buses, recent, busy, onAdd }) {
  const [bus, setBus] = useState("");
  const [litres, setLitres] = useState("");
  const [cost, setCost] = useState("");
  const [odo, setOdo] = useState("");
  return (
    <div>
      <form aria-label="Log fuel" className="grid gap-2 sm:grid-cols-2" onSubmit={async (e) => {
        e.preventDefault();
        haptics.tap?.();
        if (await onAdd({ vehicle_id: bus, litres, cost, odometer: odo })) { setLitres(""); setCost(""); setOdo(""); }
      }}>
        <label className="text-body-sm font-semibold sm:col-span-2">Bus
          <select className={FIELD} value={bus} onChange={(e) => setBus(e.target.value)} required>
            <option value="">Choose the bus</option>
            {buses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label className="text-body-sm font-semibold">Litres<input className={FIELD} inputMode="decimal" value={litres} onChange={(e) => setLitres(e.target.value)} placeholder="45" required /></label>
        <label className="text-body-sm font-semibold">Cost (XCD)<input className={FIELD} inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="330" /></label>
        <label className="text-body-sm font-semibold sm:col-span-2">Odometer (km)<input className={FIELD} inputMode="numeric" value={odo} onChange={(e) => setOdo(e.target.value)} placeholder="Reading on the dashboard" /></label>
        <button type="submit" disabled={busy || !bus || !litres} className={cn(PRIMARY, "sm:col-span-2")}><Fuel className="h-5 w-5" aria-hidden="true" />Log fuel</button>
      </form>
      {recent?.length > 0 && (
        <ul className="mt-4 divide-y divide-border text-body-sm">
          {recent.map((f) => <li key={f.id} className="flex justify-between gap-3 py-1.5"><span>{f.bus}</span><span className="tabular-nums text-muted-foreground">{f.litres} L{f.cost != null ? ` · $${f.cost}` : ""} · {new Date(f.filled_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span></li>)}
        </ul>
      )}
    </div>
  );
}

// Parts used from the shelf: find the part, say how many and which bus it went
// on, and it comes off the stock. A mistake is undone from the list below.
export function PartsPanel({ parts, buses, recent, busy, onUse, onUndo }) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState(null);
  const [qty, setQty] = useState(1);
  const [bus, setBus] = useState("");
  const [note, setNote] = useState("");
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (words.length ? parts.filter((p) => words.every((w) => `${p.name} ${p.bin}`.toLowerCase().includes(w))) : parts).slice(0, 8);
  const part = picked ? parts.find((p) => p.id === picked) : null;
  const pick = (p) => { haptics.tap?.(); setPicked(p.id); setQty(1); };
  return (
    <div>
      <label className="text-body-sm font-semibold">Find the part
        <input className={FIELD} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Brake pads, oil filter…" aria-label="Find the part" />
      </label>
      <ul aria-label="Parts" className="mt-3 grid gap-2 sm:grid-cols-2">
        {shown.map((p) => (
          <li key={p.id}>
            <button type="button" aria-pressed={picked === p.id} onClick={() => pick(p)}
              className={cn("flex min-h-[56px] w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left", picked === p.id ? "border-primary bg-primary/10" : "border-border bg-background hover:bg-accent")}>
              <span className="min-w-0"><span className="block truncate font-semibold">{p.name}</span>{p.bin && <span className="block truncate text-body-sm text-muted-foreground">{p.bin}</span>}</span>
              <span className={cn("shrink-0 tabular-nums font-semibold", p.qty <= 0 && "text-destructive", p.min != null && p.qty > 0 && p.qty <= p.min && "text-warning")}>{p.qty} left</span>
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="text-body-sm text-muted-foreground">{parts.length ? "No part matches." : "No parts yet. Add them in the workshop."}</li>}
      </ul>
      {part && (
        <form aria-label="Mark as used" className="mt-4 grid gap-3 rounded-2xl border border-primary/40 bg-primary/5 p-3 sm:grid-cols-2" onSubmit={async (e) => {
          e.preventDefault();
          haptics.tap?.();
          if (await onUse({ part_id: part.id, qty, vehicle_id: bus, note })) { setPicked(null); setQty(1); setNote(""); }
        }}>
          <p className="flex items-center gap-2 font-bold sm:col-span-2"><Package className="h-5 w-5" aria-hidden="true" />{part.name}<span className="font-normal text-muted-foreground">· {part.qty} on the shelf</span></p>
          <div role="group" aria-label="How many" className="flex items-center gap-2">
            <button type="button" aria-label="One fewer" disabled={qty <= 1} onClick={() => setQty((n) => Math.max(1, n - 1))} className={BTN}><Minus className="h-5 w-5" aria-hidden="true" /></button>
            <output aria-label="Quantity used" className="min-w-[3rem] text-center text-2xl font-bold tabular-nums">{qty}</output>
            <button type="button" aria-label="One more" disabled={qty >= part.qty} onClick={() => setQty((n) => Math.min(part.qty, n + 1))} className={BTN}><Plus className="h-5 w-5" aria-hidden="true" /></button>
          </div>
          <label className="text-body-sm font-semibold">Used on which bus
            <select className={FIELD} value={bus} onChange={(e) => setBus(e.target.value)}>
              <option value="">Not on a bus</option>
              {buses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          <label className="text-body-sm font-semibold sm:col-span-2">What for (optional)
            <input className={FIELD} value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="Front brakes, oil change…" />
          </label>
          <button type="submit" disabled={busy || part.qty < 1} className={cn(PRIMARY, "sm:col-span-2")}><CheckCircle2 className="h-5 w-5" aria-hidden="true" />Mark as used</button>
        </form>
      )}
      {recent?.length > 0 && (
        <div className="mt-4">
          <p className="mb-1 text-body-sm font-semibold">Used recently</p>
          <ul className="divide-y divide-border text-body-sm">
            {recent.map((u) => (
              <li key={u.id} className="flex items-center justify-between gap-3 py-1.5">
                <span className="min-w-0 truncate">{u.qty} × {u.part}{u.bus ? ` on ${u.bus}` : ""}{u.note ? ` · ${u.note}` : ""}<span className="text-muted-foreground"> · {formatAge(u.at)}</span></span>
                <button type="button" disabled={busy} onClick={() => { haptics.tap?.(); onUndo(u); }} className={BTN} aria-label={`Undo ${u.qty} ${u.part}`}><Undo2 className="h-4 w-4" aria-hidden="true" />Undo</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
