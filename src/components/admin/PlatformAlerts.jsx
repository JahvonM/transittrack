import React, { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";
import { EmptyState, Panel, StatusChip } from "@/components/admin/kit";
import BusLoader from "@/components/BusLoader";
import { confirmAction } from "@/components/ConfirmHost";

const EVENTS = [["tablets_quiet", "Tablets stop reporting"], ["errors_spike", "Errors spike"], ["service_down", "A service is down"], ["bill_due", "A bill is due"], ["data_limit", "A bus nears its data limit"], ["custom", "Something else"]];
const SEVERITIES = [["low", "Low: dashboard only"], ["medium", "Medium: message"], ["high", "High: ring me"]];
const CHANNELS = [["dashboard", "Dashboard"], ["email", "Email"], ["sms", "Text"], ["call", "Phone call"]];
const RULE = { row_type: "rule", name: "", enabled: true, event_key: "tablets_quiet", severity: "medium", channels: ["dashboard"], threshold: "", quiet_start: "", quiet_end: "" };
const CONTACT = { row_type: "contact", name: "", enabled: true, email: "", phone: "", notify_for: "high" };
const TONE = { low: "neutral", medium: "warning", high: "danger" };
const select = "h-10 w-full rounded-md border border-input bg-background px-3 text-body-sm";
const call = async (operation, extra = {}) => {
  const r = await base44.functions.invoke("platformSettings", { operation, ...extra });
  if (r.data?.error) throw new Error(r.data.error);
  return r.data;
};

// How the owner wants to hear about problems. This saves the choices. Texts and phone calls start once a
// phone service is connected; until then, the dashboard and email are what work.
export default function PlatformAlerts() {
  const { toast } = useToast();
  const [data, setData] = useState(null), [form, setForm] = useState(null), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const load = useCallback(async () => { setFailed(false); try { setData(await call("list")); } catch { setFailed(true); } }, []);
  useEffect(() => { void load(); }, [load]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const toggleChannel = (c) => setForm((f) => ({ ...f, channels: f.channels.includes(c) ? f.channels.filter((x) => x !== c) : [...f.channels, c] }));
  const act = async (fn, done) => {
    setBusy(true);
    try { await fn(); if (done) toast({ title: done }); await load(); return true; }
    catch (e) { toast({ title: "Not saved", description: e.message, variant: "destructive" }); return false; }
    finally { setBusy(false); }
  };
  const save = async (e) => { e.preventDefault(); if (await act(() => call("save_alert", { ...form, threshold: form.threshold === "" ? "" : Number(form.threshold) }), "Saved")) setForm(null); };
  const remove = async (row) => { if (await confirmAction({ title: `Remove ${row.name}?`, confirmLabel: "Remove" })) void act(() => call("delete_alert", { id: row.id }), "Removed"); };

  if (failed) return <EmptyState icon={Pencil} title="Couldn't load alert settings" action={<Button onClick={load}>Try again</Button>}>Check the connection and try again.</EmptyState>;
  if (!data) return <BusLoader className="py-12" />;
  const isRule = form?.row_type === "rule";

  return (
    <div className="space-y-4">
      <p className="text-body-sm text-muted-foreground">Choose what counts as a problem, how serious it is, and who is told. Texts and phone calls start once a phone service is connected; for now these choices are saved and the dashboard and email work.</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setForm({ ...RULE })}><Plus className="h-4 w-4" /> Add a rule</Button>
        <Button variant="outline" onClick={() => setForm({ ...CONTACT })}><Plus className="h-4 w-4" /> Add a contact</Button>
      </div>
      {form && (
        <Panel title={`${form.id ? "Change" : "Add"} ${isRule ? "rule" : "contact"}`}>
          <form onSubmit={save} className="grid gap-3 p-4 sm:grid-cols-2">
            <div className="space-y-1"><Label htmlFor="pa-name">Name</Label><Input id="pa-name" value={form.name} onChange={set("name")} required /></div>
            {isRule ? (<>
              <div className="space-y-1"><Label htmlFor="pa-ev">Watches</Label><select id="pa-ev" className={select} value={form.event_key} onChange={set("event_key")}>{EVENTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
              <div className="space-y-1"><Label htmlFor="pa-sev">How serious</Label><select id="pa-sev" className={select} value={form.severity} onChange={set("severity")}>{SEVERITIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
              <div className="space-y-1"><Label htmlFor="pa-th">Trips at (number: minutes, errors, days or %)</Label><Input id="pa-th" type="number" min="0" value={form.threshold ?? ""} onChange={set("threshold")} /></div>
              <fieldset className="sm:col-span-2"><legend className="mb-1 text-body-sm font-medium">Tell me by</legend><div className="flex flex-wrap gap-3">{CHANNELS.map(([v, l]) => <label key={v} className="flex items-center gap-2 text-body-sm"><input type="checkbox" checked={form.channels.includes(v)} onChange={() => toggleChannel(v)} />{l}</label>)}</div></fieldset>
              <div className="space-y-1"><Label htmlFor="pa-qs">Quiet hours start (22:00)</Label><Input id="pa-qs" value={form.quiet_start || ""} onChange={set("quiet_start")} placeholder="22:00" /></div>
              <div className="space-y-1"><Label htmlFor="pa-qe">Quiet hours end (06:30)</Label><Input id="pa-qe" value={form.quiet_end || ""} onChange={set("quiet_end")} placeholder="06:30" /></div>
              <p className="text-caption text-muted-foreground sm:col-span-2">During quiet hours only high problems get through.</p>
            </>) : (<>
              <div className="space-y-1"><Label htmlFor="pa-em">Email</Label><Input id="pa-em" type="email" value={form.email || ""} onChange={set("email")} /></div>
              <div className="space-y-1"><Label htmlFor="pa-ph">Phone (start with + and the country code)</Label><Input id="pa-ph" type="tel" value={form.phone || ""} onChange={set("phone")} placeholder="+14735550100" /></div>
              <div className="space-y-1"><Label htmlFor="pa-nf">Tell them about</Label><select id="pa-nf" className={select} value={form.notify_for} onChange={set("notify_for")}>{SEVERITIES.map(([v, l]) => <option key={v} value={v}>{v === "low" ? "Everything" : v === "medium" ? "Medium and high" : "High only"}</option>)}</select></div>
            </>)}
            <label className="flex items-center gap-2 text-body-sm sm:col-span-2"><input type="checkbox" checked={form.enabled !== false} onChange={set("enabled")} /> On</label>
            <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={busy}>Save</Button><Button type="button" variant="outline" onClick={() => setForm(null)}>Cancel</Button></div>
          </form>
        </Panel>
      )}
      <Panel title="Rules" description="What counts as a problem.">
        {data.rules.length === 0 ? <p className="p-4 text-body-sm text-muted-foreground">No rules yet.</p> : (
          <ul className="divide-y divide-border">{data.rules.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-body-sm">
              <div className="min-w-0 flex-1"><p className="truncate font-semibold">{r.name}{r.enabled === false ? " (off)" : ""}</p><p className="text-caption text-muted-foreground">{EVENTS.find(([v]) => v === r.event_key)?.[1] || r.event_key}{r.threshold != null && r.threshold !== "" ? ` · at ${r.threshold}` : ""} · by {(r.channels || []).join(", ") || "dashboard"}{r.quiet_start ? ` · quiet ${r.quiet_start}–${r.quiet_end}` : ""}</p></div>
              <StatusChip tone={TONE[r.severity]}>{r.severity}</StatusChip>
              <Button size="sm" variant="ghost" aria-label={`Change ${r.name}`} onClick={() => setForm({ ...RULE, ...r, channels: r.channels || [] })}><Pencil className="h-4 w-4" /></Button>
              <Button size="sm" variant="ghost" aria-label={`Remove ${r.name}`} disabled={busy} onClick={() => remove(r)}><Trash2 className="h-4 w-4" /></Button>
            </li>))}</ul>
        )}
      </Panel>
      <Panel title="Contacts" description="Who is told.">
        {data.contacts.length === 0 ? <p className="p-4 text-body-sm text-muted-foreground">No contacts yet. Add yourself, with your email and your phone.</p> : (
          <ul className="divide-y divide-border">{data.contacts.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-body-sm">
              <div className="min-w-0 flex-1"><p className="truncate font-semibold">{c.name}{c.enabled === false ? " (off)" : ""}</p><p className="truncate text-caption text-muted-foreground">{[c.email, c.phone].filter(Boolean).join(" · ")} · {c.notify_for === "low" ? "everything" : c.notify_for === "medium" ? "medium and high" : "high only"}</p></div>
              <Button size="sm" variant="ghost" aria-label={`Change ${c.name}`} onClick={() => setForm({ ...CONTACT, ...c })}><Pencil className="h-4 w-4" /></Button>
              <Button size="sm" variant="ghost" aria-label={`Remove ${c.name}`} disabled={busy} onClick={() => remove(c)}><Trash2 className="h-4 w-4" /></Button>
            </li>))}</ul>
        )}
      </Panel>
    </div>
  );
}
