import React, { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, Wifi } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { EmptyState, StatusChip } from "@/components/admin/kit";
import { byUse, companyTotals, fleetTotals, formatBytes, pctWidth, planPayload, RESTRICTION_LABEL, RESTRICTION_TONE, GB } from "@/lib/dataUsageView";
import { PROFILES } from "../../../../base44/shared/cameraProfiles.ts";

// Admin → Live fleet → Cameras → Data usage: how much mobile data each bus has used this billing cycle,
// what that has switched off, and where to change the allowance. "Used" is what the app counted on the
// tablet, or estimated from how long cameras ran. It is not the carrier's figure, which is typed in and
// shown on its own.
async function call(operation, extra = {}) {
  const r = await base44.functions.invoke("vehicleData", { operation, ...extra });
  if (r.data?.error) throw new Error(r.data.error);
  return r.data;
}
const field = "h-10 rounded-xl border border-border bg-background px-3 text-body-sm";
const blank = { scope: "vehicle", company_id: "", vehicle_id: "", allowance_gb: "20", reduce_pct: "70", restrict_pct: "80", suspend_pct: "90", block_pct: "100", billing_day: "1", camera_profile: "" };

function PlanForm({ vehicles, plans, form, setForm, onSaved, onError }) {
  const companies = useMemo(() => [...new Map(vehicles.filter((v) => v.company_id).map((v) => [v.company_id, v.company_name || "Company"])).entries()], [vehicles]);
  const existing = plans.find((p) => p.scope === form.scope && (p.company_id || "") === (form.scope === "company" ? form.company_id : "") && (p.vehicle_id || "") === (form.scope === "vehicle" ? form.vehicle_id : ""));
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const load = (p) => setForm({ scope: p.scope, company_id: p.company_id || "", vehicle_id: p.vehicle_id || "", allowance_gb: String(p.allowance_gb), reduce_pct: String(p.reduce_pct), restrict_pct: String(p.restrict_pct), suspend_pct: String(p.suspend_pct), block_pct: String(p.block_pct), billing_day: String(p.billing_day || 1), camera_profile: p.camera_profile || "" });
  const save = async (e) => { e.preventDefault(); try { await call("set_plan", planPayload(form)); onSaved(); } catch (err) { onError(err.message); } };
  const clear = async () => { try { await call("clear_plan", { id: existing.id }); onSaved(); } catch (err) { onError(err.message); } };
  return (
    <form onSubmit={save} className="space-y-3 rounded-2xl border border-border bg-card p-4" aria-label="Data allowance">
      <h3 className="font-bold">Data allowance</h3>
      <p className="text-body-sm text-muted-foreground">Applies to one bus, one company or the whole fleet. The most specific one wins. Camera quality drops and then stops as a bus uses its allowance; GPS, sign-in and messages never do.</p>
      <div className="flex flex-wrap gap-2">
        <label className="grid gap-1 text-caption font-semibold">Applies to
          <select className={field} value={form.scope} onChange={set("scope")}><option value="vehicle">One bus</option><option value="company">A company</option><option value="fleet">Whole fleet</option></select>
        </label>
        {form.scope === "vehicle" && <label className="grid gap-1 text-caption font-semibold">Bus
          <select className={field} value={form.vehicle_id} onChange={set("vehicle_id")} required><option value="">Choose a bus</option>{vehicles.map((v) => <option key={v.vehicle_id} value={v.vehicle_id}>{v.name}</option>)}</select></label>}
        {form.scope === "company" && <label className="grid gap-1 text-caption font-semibold">Company
          <select className={field} value={form.company_id} onChange={set("company_id")} required><option value="">Choose a company</option>{companies.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>}
        <label className="grid gap-1 text-caption font-semibold">Allowance (GB / month)<input className={`${field} w-32`} inputMode="decimal" value={form.allowance_gb} onChange={set("allowance_gb")} required /></label>
        <label className="grid gap-1 text-caption font-semibold">Billing day (1-28)<input className={`${field} w-24`} inputMode="numeric" value={form.billing_day} onChange={set("billing_day")} required /></label>
        <label className="grid gap-1 text-caption font-semibold">Camera quality
          <select className={field} value={form.camera_profile} onChange={set("camera_profile")}><option value="">Fleet default (Ultra Eco)</option>{PROFILES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
      </div>
      <div className="flex flex-wrap gap-2">
        {[["reduce_pct", "Reduce quality at %"], ["restrict_pct", "On-demand only at %"], ["suspend_pct", "Suspend at %"], ["block_pct", "Block at %"]].map(([k, l]) => (
          <label key={k} className="grid gap-1 text-caption font-semibold">{l}<input className={`${field} w-28`} inputMode="numeric" value={form[k]} onChange={set(k)} required /></label>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="inline-flex h-10 items-center rounded-xl bg-primary px-4 text-body-sm font-semibold text-primary-foreground">{existing ? "Update allowance" : "Save allowance"}</button>
        {existing && <button type="button" onClick={clear} className="inline-flex h-10 items-center rounded-xl border border-border px-4 text-body-sm font-semibold hover:bg-accent">Remove this allowance</button>}
        {plans.length > 0 && <label className="flex items-center gap-2 text-caption font-semibold">Edit existing
          <select className={field} value="" onChange={(e) => { const p = plans.find((x) => x.id === e.target.value); if (p) load(p); }}>
            <option value="">Choose…</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.scope === "fleet" ? "Whole fleet" : p.scope === "company" ? `Company · ${vehicles.find((v) => v.company_id === p.company_id)?.company_name || p.company_id}` : `Bus · ${vehicles.find((v) => v.vehicle_id === p.vehicle_id)?.name || p.vehicle_id}`} · {p.allowance_gb} GB</option>)}
          </select></label>}
      </div>
    </form>
  );
}

export default function DataUsagePanel() {
  const [data, setData] = useState(null), [error, setError] = useState(""), [busy, setBusy] = useState(false), [form, setForm] = useState(blank);
  const [carrier, setCarrier] = useState({});
  const load = useCallback(async () => { setBusy(true); setError(""); try { setData(await call("summary")); } catch (e) { setError(e.message || "Could not load data usage."); } finally { setBusy(false); } }, []);
  useEffect(() => { void load(); }, [load]);
  const vehicles = data?.vehicles || [];
  const totals = useMemo(() => fleetTotals(vehicles), [vehicles]);
  const companies = useMemo(() => companyTotals(vehicles), [vehicles]);
  const rows = useMemo(() => byUse(vehicles), [vehicles]);
  const saveCarrier = async (id) => { try { await call("set_carrier", { vehicle_id: id, bytes: Number(carrier[id]) * GB }); setCarrier((c) => ({ ...c, [id]: "" })); await load(); } catch (e) { setError(e.message); } };
  return (
    <section className="space-y-4" aria-label="Data usage">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-body-sm text-muted-foreground">{data?.note || "Mobile data used by each bus this billing cycle."}</p>
        <button type="button" onClick={load} disabled={busy} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border px-3 text-body-sm font-semibold hover:bg-accent disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} aria-hidden="true" />Refresh</button>
      </div>
      {error && <p role="alert" className="text-body-sm text-destructive">{error}</p>}
      {!data && !error && <p role="status" className="text-body-sm text-muted-foreground">Loading data usage…</p>}
      {data && vehicles.length === 0 && <EmptyState icon={Wifi} title="No buses yet" />}
      {data && vehicles.length > 0 && <>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Fleet totals">
          {[["Used this cycle", formatBytes(totals.total)], ["Allowance", formatBytes(totals.allowance)], ["Camera", formatBytes(totals.camera)], ["Buses restricted", String(totals.restricted)]].map(([l, v]) => (
            <div key={l} className="rounded-2xl border border-border bg-card p-3"><p className="text-caption text-muted-foreground">{l}</p><p className="text-title-sm font-bold">{v}</p></div>
          ))}
        </div>
        <p className="text-caption text-muted-foreground">Audio {formatBytes(totals.audio)} · other app traffic {formatBytes(totals.app)} · carrier-reported {totals.carrier > 0 ? formatBytes(totals.carrier) : "not entered"}. DigitalOcean bandwidth is not connected: it needs a read-only API token.</p>
        {companies.length > 1 && <div className="overflow-x-auto rounded-2xl border border-border bg-card"><table className="w-full text-body-sm"><caption className="sr-only">Data used by company</caption>
          <thead><tr className="text-left text-caption text-muted-foreground"><th className="p-3">Company</th><th className="p-3">Buses</th><th className="p-3">Used</th><th className="p-3">Allowance</th><th className="p-3">Restricted</th></tr></thead>
          <tbody>{companies.map((c) => <tr key={c.company_id} className="border-t border-border"><td className="p-3 font-semibold">{c.name}</td><td className="p-3">{c.buses}</td><td className="p-3">{formatBytes(c.total)}</td><td className="p-3">{formatBytes(c.allowance)}</td><td className="p-3">{c.restricted}</td></tr>)}</tbody></table></div>}
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card" aria-label="Data used by each bus">
          {rows.map((v) => (
            <li key={v.vehicle_id} className="space-y-1.5 p-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-bold">{v.name}</span>
                {v.company_name && <span className="text-caption text-muted-foreground">{v.company_name}</span>}
                <StatusChip tone={RESTRICTION_TONE[v.restriction]}>{RESTRICTION_LABEL[v.restriction]}</StatusChip>
                <span className="ml-auto text-body-sm">{formatBytes(v.used.total)} of {v.allowance_gb} GB · {v.used_pct}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-secondary" role="img" aria-label={`${v.used_pct}% of allowance used`}><div className={`h-full ${v.restriction === "normal" ? "bg-success" : v.restriction === "reduced" || v.restriction === "on_demand_only" ? "bg-warning" : "bg-danger"}`} style={{ width: pctWidth(v.used_pct) }} /></div>
              <p className="text-caption text-muted-foreground">
                Camera {formatBytes(v.used.camera)}{v.used.cameraEstimated > 0 ? (v.used.cameraMeasured > 0 ? " (partly estimated)" : " (estimated)") : ""} · audio {formatBytes(v.used.audio)} · other {formatBytes(v.used.app)}
                {v.today ? ` · today ${formatBytes(v.today.total)}` : ""}{v.projected ? ` · on course for about ${formatBytes(v.projected)} by the end of the cycle (estimate)` : ""}
                {` · cycle from ${v.period_start} · allowance set for ${v.plan_scope === "default" ? "the default" : v.plan_scope}`}
                {v.used.carrier > 0 ? ` · carrier says ${formatBytes(v.used.carrier)}` : ""}
              </p>
              {v.message && <p className="text-caption font-semibold text-warning">{v.message}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor={`carrier-${v.vehicle_id}`}>Carrier figure for {v.name} in GB</label>
                <input id={`carrier-${v.vehicle_id}`} className={`${field} h-9 w-40`} placeholder="Carrier says (GB)" inputMode="decimal" value={carrier[v.vehicle_id] || ""} onChange={(e) => setCarrier((c) => ({ ...c, [v.vehicle_id]: e.target.value }))} />
                <button type="button" disabled={!carrier[v.vehicle_id]} onClick={() => saveCarrier(v.vehicle_id)} className="inline-flex h-9 items-center rounded-lg border border-border px-3 text-caption font-semibold hover:bg-accent disabled:opacity-50">Save carrier figure</button>
                <button type="button" onClick={() => setForm({ ...blank, scope: "vehicle", vehicle_id: v.vehicle_id, allowance_gb: String(v.allowance_gb), reduce_pct: String(v.policy.reducePct), restrict_pct: String(v.policy.restrictPct), suspend_pct: String(v.policy.suspendPct), block_pct: String(v.policy.blockPct), billing_day: String(v.billing_day) })} className="inline-flex h-9 items-center rounded-lg px-3 text-caption font-semibold hover:bg-accent">Change this bus's allowance</button>
              </div>
            </li>
          ))}
        </ul>
        <PlanForm vehicles={vehicles} plans={data.plans || []} form={form} setForm={setForm} onSaved={() => { setError(""); void load(); }} onError={setError} />
      </>}
    </section>
  );
}
