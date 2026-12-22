import React, { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";
import { EmptyState, Panel, StatusChip } from "@/components/admin/kit";
import BusLoader from "@/components/BusLoader";
import { confirmAction } from "@/components/ConfirmHost";

const CATEGORIES = ["hosting", "database", "email", "phone", "store", "domain", "ai", "other"];
const CYCLES = [["monthly", "Monthly"], ["yearly", "Yearly"], ["one_off", "One payment"], ["usage", "By usage"]];
const BLANK = { id: "", name: "", category: "hosting", amount: "", currency: "USD", cycle: "monthly", next_due: "", auto_pay: false, remind_days: 7, payment_url: "", notes: "" };
const TONE = { overdue: "danger", due_soon: "warning", later: "success", paused: "neutral" };
const when = (s) => (s.state === "paused" ? "Paused" : s.state === "overdue" ? `${-s.days} day${s.days === -1 ? "" : "s"} overdue` : s.days === 0 ? "Due today" : s.days === 1 ? "Due tomorrow" : `Due in ${s.days} days`);
const money = (b) => (b.amount == null || b.amount === "" ? "Varies" : `${b.currency || "USD"} ${Number(b.amount).toFixed(2)}`);
const call = async (operation, extra = {}) => {
  const r = await base44.functions.invoke("platformSettings", { operation, ...extra });
  if (r.data?.error) throw new Error(r.data.error);
  return r.data;
};
const select = "h-10 w-full rounded-md border border-input bg-background px-3 text-body-sm";

// Services the owner pays for, and when each payment is due. Only a note of what and when: never card numbers or logins.
export default function PlatformBills() {
  const { toast } = useToast();
  const [data, setData] = useState(null), [form, setForm] = useState(null), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const load = useCallback(async () => { setFailed(false); try { setData(await call("list")); } catch { setFailed(true); } }, []);
  useEffect(() => { void load(); }, [load]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const act = async (fn, done) => {
    setBusy(true);
    try { await fn(); if (done) toast({ title: done }); await load(); return true; }
    catch (e) { toast({ title: "Not saved", description: e.message, variant: "destructive" }); return false; }
    finally { setBusy(false); }
  };
  const save = async (e) => { e.preventDefault(); if (await act(() => call("save_bill", { ...form, amount: form.amount === "" ? "" : Number(form.amount) }), "Saved")) setForm(null); };

  if (failed) return <EmptyState icon={Pencil} title="Couldn't load bills" action={<Button onClick={load}>Try again</Button>}>Check the connection and try again.</EmptyState>;
  if (!data) return <BusLoader className="py-12" />;
  const bills = data.bills || [];
  const dueSoon = bills.filter((b) => ["overdue", "due_soon"].includes(b.status.state));

  return (
    <div className="space-y-4">
      <p className="text-body-sm text-muted-foreground">The services you pay for and when each payment is due. This only keeps a note of what and when: never enter card numbers or passwords.</p>
      {dueSoon.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3 text-body-sm" role="status">
          <StatusChip tone={dueSoon.some((b) => b.status.state === "overdue") ? "danger" : "warning"}>{dueSoon.length} to pay soon</StatusChip>
          {dueSoon.map((b) => <span key={b.id}><strong>{b.name}</strong> · {when(b.status)}</span>)}
        </div>
      )}
      <div><Button onClick={() => setForm({ ...BLANK })}><Plus className="h-4 w-4" /> Add a service</Button></div>
      {form && (
        <Panel title={form.id ? "Change service" : "Add a service"}>
          <form onSubmit={save} className="grid gap-3 p-4 sm:grid-cols-2">
            <div className="space-y-1"><Label htmlFor="pb-name">Service</Label><Input id="pb-name" value={form.name} onChange={set("name")} placeholder="Supabase" required /></div>
            <div className="space-y-1"><Label htmlFor="pb-cat">Kind</Label><select id="pb-cat" className={select} value={form.category} onChange={set("category")}>{CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
            <div className="space-y-1"><Label htmlFor="pb-amt">Amount each time (leave blank if it varies)</Label><Input id="pb-amt" type="number" min="0" step="0.01" value={form.amount ?? ""} onChange={set("amount")} /></div>
            <div className="space-y-1"><Label htmlFor="pb-cur">Currency</Label><Input id="pb-cur" value={form.currency} maxLength={3} onChange={set("currency")} /></div>
            <div className="space-y-1"><Label htmlFor="pb-cycle">How often</Label><select id="pb-cycle" className={select} value={form.cycle} onChange={set("cycle")}>{CYCLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <div className="space-y-1"><Label htmlFor="pb-due">Next payment date</Label><Input id="pb-due" type="date" value={form.next_due} onChange={set("next_due")} required /></div>
            <div className="space-y-1"><Label htmlFor="pb-rem">Remind me this many days before</Label><Input id="pb-rem" type="number" min="0" max="90" value={form.remind_days ?? 7} onChange={set("remind_days")} /></div>
            <div className="space-y-1"><Label htmlFor="pb-url">Billing page link (https)</Label><Input id="pb-url" type="url" value={form.payment_url || ""} onChange={set("payment_url")} placeholder="https://" /></div>
            <label className="flex items-center gap-2 text-body-sm sm:col-span-2"><input type="checkbox" checked={!!form.auto_pay} onChange={set("auto_pay")} /> Charged automatically by the provider</label>
            <div className="space-y-1 sm:col-span-2"><Label htmlFor="pb-notes">Notes</Label><Input id="pb-notes" value={form.notes || ""} onChange={set("notes")} maxLength={300} /></div>
            <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={busy}>Save</Button><Button type="button" variant="outline" onClick={() => setForm(null)}>Cancel</Button></div>
          </form>
        </Panel>
      )}
      {bills.length === 0 ? <EmptyState icon={Plus} title="No services yet">Add Supabase, Cloudflare, DigitalOcean, Twilio and the rest, with their due dates, so nothing lapses by surprise.</EmptyState> : (
        <Panel title="Services">
          <ul className="divide-y divide-border">
            {bills.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-body-sm">
                <div className="min-w-0 flex-1"><p className="truncate font-semibold">{b.name}</p><p className="text-caption text-muted-foreground">{b.category} · {money(b)} · {CYCLES.find(([v]) => v === b.cycle)?.[1] || b.cycle}{b.auto_pay ? " · automatic" : ""} · {b.next_due}</p></div>
                <StatusChip tone={TONE[b.status.state]}>{when(b.status)}</StatusChip>
                {b.payment_url && <a href={b.payment_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline" aria-label={`Open ${b.name} billing page`}><ExternalLink className="h-4 w-4" aria-hidden="true" />Billing</a>}
                {!b.paused && <Button size="sm" variant="outline" disabled={busy} onClick={() => act(() => call("mark_paid", { id: b.id }), `${b.name} marked paid`)}><Check className="h-4 w-4" /> Paid</Button>}
                <Button size="sm" variant="ghost" aria-label={`Change ${b.name}`} onClick={() => setForm({ ...BLANK, ...b })}><Pencil className="h-4 w-4" /></Button>
                <Button size="sm" variant="ghost" aria-label={`Remove ${b.name}`} disabled={busy} onClick={async () => { if (await confirmAction({ title: `Remove ${b.name}?`, description: "It stops being tracked here. Nothing changes with the provider.", confirmLabel: "Remove" })) void act(() => call("delete_bill", { id: b.id }), "Removed"); }}><Trash2 className="h-4 w-4" /></Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
