import React, { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Segmented } from "@/components/admin/kit";
import { LAYOUT_NAMES } from "@/lib/officeDisplay";
import { cn } from "@/lib/utils";

// Add or change an office display: what it shows and who it shows it for.
// The server checks all of this again (officeDisplay → save).

export const LAYOUT_HELP = {
  fleet: "Map of the buses, which are live, jobs under way and anything that needs attention.",
  cameras: "Map beside up to four bus back cameras. Cameras run only when you start them, and stop when you stop them.",
  dispatch: "Today's jobs: past their time and not started, under way, next up, and exceptions.",
  maintenance: "Open faults, service due, failed inspections and buses out of service.",
  calendar: "Every job today in time order, with the bus and driver.",
  bookings: "Booking requests that still need an answer.",
  notes: "Your notes from the iPad, in large text.",
  todo: "Your to-do list from the iPad, with ticked items crossed out.",
  drivers: "Each bus with its driver and what they are doing.",
  clock: "A big clock and the next three pickups.",
  report: "The day so far: jobs done, late, drivers on shift, exceptions.",
  flights: "Airport jobs with a flight number today, by landing or departure time.",
  staff: "Who works today, shift by shift, with times and buses. Names only if guest names are on.",
  pickups: "Today's pickups, next first, with a countdown: jobs and staff shift pickups, bus and driver.",
  briefing: "The day at a glance: jobs, guests, drivers in, what needs attention, birthdays and notices.",
  checkins: "Which drivers have started their shift today, who isn't in yet for a job soon, and buses with no driver.",
  week: "The next 7 days: jobs per day, the first few, birthdays and holidays, and services and documents due.",
  scoreboard: "This month: jobs done, guests carried, how many pickups were on time, busiest buses and drivers.",
  notices: "Birthdays, notices and public holidays today and in the next 30 days (add them under Dates on the iPad).",
  expiry: "Driver licences and documents expiring in the next 30 days, and bus services due.",
  stock: "Workshop parts at or under their minimum (set a minimum on the part in the workshop): empty ones first, with where each is kept and the supplier. Prices are never shown.",
  timeoff: "Approved day-off and swap requests: who is off today and who is off in the next 7 days. Names follow Driver names; reasons are never shown.",
  fuel: "Fuel per bus over 30 days from fuel logged on the wall iPad: litres, cost, km and litres per 100 km.",
};
const DAYS = [["1", "Mon"], ["2", "Tue"], ["3", "Wed"], ["4", "Thu"], ["5", "Fri"], ["6", "Sat"], ["0", "Sun"]];
const BLANK = {
  name: "", kind: "window", layout: "fleet", company_ids: [], vehicle_ids: [], rotate: false, rotate_layouts: ["fleet", "dispatch"], rotate_seconds: 60,
  theme: "dark", text_size: "large", density: "comfortable", show_driver_names: true, show_client_names: true, show_guest_names: false, show_alerts: true, show_weather: true, auto_schedule: [], auto_on: true, camera_device_ids: [],
  office_hours: { on: false, days: [1, 2, 3, 4, 5, 6], start: "06:00", end: "19:00" },
  briefing_minutes: 0, speak: false,
};
const toggle = (list, id, max = Infinity) => (list.includes(id) ? list.filter((x) => x !== id) : list.length >= max ? list : [...list, id]);

function Field({ label, hint, children }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-body-sm font-semibold">{label}</legend>
      {hint && <p className="text-caption text-muted-foreground">{hint}</p>}
      {children}
    </fieldset>
  );
}
function Check({ checked, onChange, children, disabled }) {
  return (
    <label className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3 text-body-sm", checked ? "border-primary bg-primary/5" : "border-border", disabled && "cursor-not-allowed opacity-50")}>
      <input type="checkbox" className="h-4 w-4 accent-[hsl(var(--primary))]" checked={checked} disabled={disabled} onChange={onChange} />
      <span className="min-w-0 flex-1">{children}</span>
    </label>
  );
}
function Choice({ checked, onChange, title, children, name }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-3 rounded-xl border p-3", checked ? "border-primary bg-primary/5" : "border-border")}>
      <input type="radio" name={name} className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]" checked={checked} onChange={onChange} />
      <span className="min-w-0">
        <span className="block text-body-sm font-semibold">{title}</span>
        <span className="block text-caption text-muted-foreground">{children}</span>
      </span>
    </label>
  );
}
function Toggle({ checked, onChange, title, children }) {
  return (
    <label className="flex items-start justify-between gap-4 rounded-xl border border-border p-3">
      <span className="min-w-0">
        <span className="block text-body-sm font-semibold">{title}</span>
        {children && <span className="block text-caption text-muted-foreground">{children}</span>}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={title} />
    </label>
  );
}

export default function OfficeDisplayEditor({ open, display, options, onClose, onSave, busy }) {
  const [form, setForm] = useState(BLANK);
  const [someBuses, setSomeBuses] = useState(false);
  const [error, setError] = useState("");
  const creating = !display;
  useEffect(() => {
    if (!open) return;
    const start = display ? { ...BLANK, ...display } : { ...BLANK, company_ids: options.companies.length === 1 ? [options.companies[0].id] : [] };
    setForm(start);
    setSomeBuses((start.vehicle_ids || []).length > 0);
    setError("");
  }, [open, display?.id]);  
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const buses = useMemo(() => options.vehicles.filter((v) => form.company_ids.includes(v.company_id)), [options.vehicles, form.company_ids]);
  const cameras = useMemo(() => options.cameras.filter((k) => form.company_ids.includes(k.company_id) && (!someBuses || form.vehicle_ids.includes(k.vehicle_id))), [options.cameras, form.company_ids, form.vehicle_ids, someBuses]);
  const max = options.limits?.max_cameras || 4;

  const save = async () => {
    setError("");
    if (!form.name.trim()) return setError("Give the display a name, such as Office TV.");
    if (!form.company_ids.length) return setError("Choose at least one company to show.");
    if (someBuses && !form.vehicle_ids.length) return setError("Choose the buses to show, or show all buses.");
    if (form.rotate && form.layout !== "cameras" && form.rotate_layouts.length < 2) return setError("Choose at least two layouts to rotate between.");
    const hours = form.office_hours || BLANK.office_hours;
    if (hours.on && !hours.days.length) return setError("Choose the days the office is open, or turn office hours off.");
    if (hours.on && hours.start === hours.end) return setError("Office hours need different start and end times.");
    const payload = {
      ...form,
      vehicle_ids: someBuses ? form.vehicle_ids.filter((id) => buses.some((b) => b.id === id)) : [],
      camera_device_ids: form.layout === "cameras" ? form.camera_device_ids.filter((id) => cameras.some((k) => k.id === id)) : form.camera_device_ids,
      rotate: form.layout !== "cameras" && form.rotate,
    };
    const result = await onSave(payload);
    if (result?.error) setError(result.error);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{creating ? "Add an office display" : `Change ${display.name}`}</DialogTitle>
          <DialogDescription>A display shows a read-only view. It never uses your sign-in and gets only what you allow here.</DialogDescription>
        </DialogHeader>
        <div className="space-y-6">
          <Field label="Name">
            <Input value={form.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} placeholder="Office TV" aria-label="Display name" />
          </Field>
          {creating && (
            <Field label="Where it shows">
              <div className="grid gap-2 sm:grid-cols-2">
                <Choice name="kind" checked={form.kind === "window"} onChange={() => set({ kind: "window" })} title="A monitor or TV on this computer">Opens in its own window from McSween Transport Desktop for Windows.</Choice>
                <Choice name="kind" checked={form.kind === "paired"} onChange={() => set({ kind: "paired" })} title="Another computer or a TV browser">The screen shows a code; you enter it here to pair it.</Choice>
              </div>
            </Field>
          )}
          <Field label="Layout">
            <div className="grid gap-2 sm:grid-cols-2">
              {Object.keys(LAYOUT_NAMES).map((l) => (
                <Choice key={l} name="layout" checked={form.layout === l} onChange={() => set({ layout: l })} title={LAYOUT_NAMES[l]}>{LAYOUT_HELP[l]}</Choice>
              ))}
            </div>
          </Field>
          <Field label="Timetable" hint="Optional. From each time, the screen switches by itself (the office's clock). Picking something on the iPad remote pauses it until you tap Auto.">
            <div className="space-y-2">
              {(form.auto_schedule || []).map((row, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <input type="time" aria-label={`Timetable row ${i + 1} time`} value={row.from} onChange={(e) => set({ auto_schedule: form.auto_schedule.map((r, j) => (j === i ? { ...r, from: e.target.value } : r)) })} className="min-h-[44px] rounded-lg border border-border bg-background px-3" />
                  <select aria-label={`Timetable row ${i + 1} screen`} value={row.layout} onChange={(e) => set({ auto_schedule: form.auto_schedule.map((r, j) => (j === i ? { ...r, layout: e.target.value } : r)) })} className="min-h-[44px] rounded-lg border border-border bg-background px-3">
                    {Object.keys(LAYOUT_NAMES).filter((l) => l !== "cameras").map((l) => <option key={l} value={l}>{LAYOUT_NAMES[l]}</option>)}
                  </select>
                  <button type="button" onClick={() => set({ auto_schedule: form.auto_schedule.filter((_, j) => j !== i) })} className="min-h-[44px] rounded-lg border border-border px-3 text-sm font-semibold hover:bg-accent">Remove</button>
                </div>
              ))}
              {(form.auto_schedule || []).length < 8 && (
                <button type="button" onClick={() => set({ auto_schedule: [...(form.auto_schedule || []), { from: "08:00", layout: "calendar" }] })} className="min-h-[44px] rounded-lg border border-dashed border-border px-4 text-sm font-semibold hover:bg-accent">Add a time</button>
              )}
            </div>
          </Field>
          <Field label="Office hours" hint="Optional. Outside these hours the screen shows nothing and comes back by itself (the office's clock). Turn screen on from the iPad keeps it on until the hours next start.">
            <Toggle checked={!!form.office_hours?.on} onChange={(v) => set({ office_hours: { ...(form.office_hours || BLANK.office_hours), on: v } })} title="Turn off outside office hours">The TV rests at night and on days the office is closed.</Toggle>
            {form.office_hours?.on && (
              <div className="space-y-3">
                <div role="group" aria-label="Open days" className="flex flex-wrap gap-2">
                  {DAYS.map(([n, label]) => {
                    const day = Number(n), on = form.office_hours.days.includes(day);
                    return (
                      <button key={n} type="button" aria-pressed={on} onClick={() => set({ office_hours: { ...form.office_hours, days: on ? form.office_hours.days.filter((x) => x !== day) : [...form.office_hours.days, day] } })}
                        className={cn("min-h-[44px] min-w-[3.5rem] rounded-full border px-3 text-sm font-semibold", on ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent")}>{label}</button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-body-sm">
                  <label className="flex items-center gap-2">On at <input type="time" aria-label="Office hours start" value={form.office_hours.start} onChange={(e) => set({ office_hours: { ...form.office_hours, start: e.target.value } })} className="min-h-[44px] rounded-lg border border-border bg-background px-3" /></label>
                  <label className="flex items-center gap-2">off at <input type="time" aria-label="Office hours end" value={form.office_hours.end} onChange={(e) => set({ office_hours: { ...form.office_hours, end: e.target.value } })} className="min-h-[44px] rounded-lg border border-border bg-background px-3" /></label>
                </div>
              </div>
            )}
          </Field>
          <Field label="Morning briefing" hint="When the office opens (the office hours' start time), the screen shows the day at a glance, then goes back to its usual screens.">
            <div role="group" aria-label="Morning briefing" className="flex flex-wrap gap-2">
              {[[0, "Off"], [15, "15 min"], [30, "30 min"], [60, "1 hour"]].map(([m, label]) => (
                <button key={m} type="button" aria-pressed={(form.briefing_minutes || 0) === m} onClick={() => set({ briefing_minutes: m })}
                  className={cn("min-h-[44px] rounded-full border px-4 text-sm font-semibold", (form.briefing_minutes || 0) === m ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent")}>{label}</button>
              ))}
            </div>
            {(form.briefing_minutes || 0) > 0 && <p className="mt-2 text-caption text-muted-foreground">From {(form.office_hours || BLANK.office_hours).start}{form.office_hours?.on ? " on open days" : " every day"}.</p>}
          </Field>
          <Field label="Companies">
            {options.companies.length ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {options.companies.map((c) => <Check key={c.id} checked={form.company_ids.includes(c.id)} onChange={() => set({ company_ids: toggle(form.company_ids, c.id) })}>{c.name}</Check>)}
              </div>
            ) : <p className="text-body-sm text-muted-foreground">No companies yet.</p>}
          </Field>
          <Field label="Buses">
            <Segmented size="sm" label="Buses" value={someBuses ? "some" : "all"} onChange={(v) => setSomeBuses(v === "some")} options={[{ value: "all", label: "All their buses" }, { value: "some", label: "Only some buses" }]} />
            {someBuses && (
              buses.length ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {buses.map((b) => <Check key={b.id} checked={form.vehicle_ids.includes(b.id)} onChange={() => set({ vehicle_ids: toggle(form.vehicle_ids, b.id) })}>{b.name}{b.plate_number ? ` · ${b.plate_number}` : ""}</Check>)}
                </div>
              ) : <p className="text-body-sm text-muted-foreground">Choose a company first.</p>
            )}
          </Field>
          {form.layout === "cameras" && (
            <Field label={`Cameras (up to ${max})`} hint="Back cameras on driver tablets with the direct-viewing kiosk update. Choosing them here starts nothing: you start viewing from the display's card, muted and never recorded.">
              {cameras.length ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {cameras.map((k) => (
                    <Check key={k.id} checked={form.camera_device_ids.includes(k.id)} disabled={!form.camera_device_ids.includes(k.id) && form.camera_device_ids.length >= max} onChange={() => set({ camera_device_ids: toggle(form.camera_device_ids, k.id, max) })}>
                      {k.vehicle_name} · {k.label}
                    </Check>
                  ))}
                </div>
              ) : <p className="text-body-sm text-muted-foreground">No driver tablets with direct viewing for these buses yet.</p>}
            </Field>
          )}
          {form.layout !== "cameras" && (
            <Field label="Rotation">
              <Toggle checked={form.rotate} onChange={(v) => set({ rotate: v })} title="Switch between layouts">The screen shows each chosen layout in turn. Cameras never rotate in. On the screen, Space pauses.</Toggle>
              {form.rotate && (
                <>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {Object.keys(LAYOUT_NAMES).filter((l) => l !== "cameras").map((l) => <Check key={l} checked={form.rotate_layouts.includes(l)} onChange={() => set({ rotate_layouts: toggle(form.rotate_layouts, l) })}>{LAYOUT_NAMES[l]}</Check>)}
                  </div>
                  <Segmented size="sm" label="Time on each layout" value={String(form.rotate_seconds)} onChange={(v) => set({ rotate_seconds: Number(v) })}
                    options={[{ value: "30", label: "30 seconds" }, { value: "60", label: "1 minute" }, { value: "120", label: "2 minutes" }, { value: "300", label: "5 minutes" }]} />
                </>
              )}
            </Field>
          )}
          <Field label="Appearance">
            <div className="flex flex-wrap gap-3">
              <Segmented size="sm" label="Theme" value={form.theme} onChange={(v) => set({ theme: v })} options={[{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }]} />
              <Segmented size="sm" label="Text size" value={form.text_size} onChange={(v) => set({ text_size: v })} options={[{ value: "normal", label: "Normal text" }, { value: "large", label: "Large" }, { value: "xlarge", label: "Extra large" }]} />
              <Segmented size="sm" label="Density" value={form.density} onChange={(v) => set({ density: v })} options={[{ value: "comfortable", label: "Comfortable" }, { value: "compact", label: "Compact" }]} />
            </div>
          </Field>
          <Field label="Names on screen" hint="Phone numbers, home addresses, signatures, cards and codes are never sent to a display.">
            <div className="space-y-2">
              <Toggle checked={form.show_driver_names} onChange={(v) => set({ show_driver_names: v })} title="Driver names" />
              <Toggle checked={form.show_client_names} onChange={(v) => set({ show_client_names: v })} title="Client names">Hotels and companies a job is for.</Toggle>
              <Toggle checked={form.show_alerts} onChange={(v) => set({ show_alerts: v })} title="Alerts banner">Late buses (they flash across the screen), buses out of service, services overdue and booking requests waiting, across the top.</Toggle>
              <Toggle checked={!!form.speak} onChange={(v) => set({ speak: v })} title="Read alerts aloud">The TV says new messages, welcomes and late buses out loud. Needs the TV's sound on.</Toggle>
              <Toggle checked={form.show_weather} onChange={(v) => set({ show_weather: v })} title="Weather strip">Temperature, chance of rain and wind for St. George's, across the top.</Toggle>
              <Toggle checked={form.show_guest_names} onChange={(v) => set({ show_guest_names: v })} title="Guest and passenger names">Off unless the screen is somewhere only staff can see it.</Toggle>
            </div>
          </Field>
          {error && <p role="alert" className="text-body-sm font-semibold text-destructive">{error}</p>}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy ? "Saving…" : creating ? "Add display" : "Save changes"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
