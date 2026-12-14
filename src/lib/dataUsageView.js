// What the Data usage dashboard shows, worked out from the vehicleData summary.
export const GB = 1e9;
export function formatBytes(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return "0 MB";
  if (v >= GB) return `${(v / GB).toFixed(v >= 10 * GB ? 1 : 2)} GB`;
  if (v >= 1e6) return `${Math.round(v / 1e6)} MB`;
  return `${Math.max(1, Math.round(v / 1e3))} KB`;
}
export const RESTRICTION_LABEL = { normal: "Normal", reduced: "Quality reduced", on_demand_only: "On-demand only", suspended: "Suspended", blocked: "Blocked" };
export const RESTRICTION_TONE = { normal: "success", reduced: "warning", on_demand_only: "warning", suspended: "danger", blocked: "danger" };
const empty = () => ({ buses: 0, allowance: 0, camera: 0, audio: 0, app: 0, total: 0, carrier: 0, restricted: 0 });
function add(t, v) {
  t.buses += 1; t.allowance += (v.allowance_gb || 0) * GB;
  t.camera += v.used.camera; t.audio += v.used.audio; t.app += v.used.app; t.total += v.used.total; t.carrier += v.used.carrier;
  if (v.restriction !== "normal") t.restricted += 1;
  return t;
}
export const fleetTotals = (vehicles) => vehicles.reduce(add, empty());
export function companyTotals(vehicles) {
  const by = new Map();
  for (const v of vehicles) {
    const key = v.company_id || "";
    if (!by.has(key)) by.set(key, { company_id: key, name: v.company_name || "No company", ...empty() });
    add(by.get(key), v);
  }
  return [...by.values()].sort((a, b) => b.total - a.total);
}
/** Highest use first, so the buses nearest their limit are at the top. */
export const byUse = (vehicles) => [...vehicles].sort((a, b) => b.used_pct - a.used_pct || a.name.localeCompare(b.name));
export const pctWidth = (pct) => `${Math.max(0, Math.min(100, Number(pct) || 0))}%`;
/** Plan form values to send, from what the admin typed (fields arrive as strings). */
export function planPayload(f) {
  const n = (v) => (v === "" || v == null ? NaN : Number(v));
  return { operation: "set_plan", scope: f.scope, company_id: f.scope === "company" ? f.company_id : "", vehicle_id: f.scope === "vehicle" ? f.vehicle_id : "",
    allowance_gb: n(f.allowance_gb), reduce_pct: n(f.reduce_pct), restrict_pct: n(f.restrict_pct), suspend_pct: n(f.suspend_pct), block_pct: n(f.block_pct),
    billing_day: n(f.billing_day), camera_profile: f.camera_profile || "" };
}
