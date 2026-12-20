// The Platform page's numbers, shared by the Admin page and the read-only platformStatus function the scheduled checks call.
// Worked out from tablet and error records; nothing here asks a service for anything.
const FRESH_MS = 10 * 60 * 1000;
const day = 24 * 3600e3;
export function tabletSummary(devices: any[], now = Date.now()) {
 const tablets = (devices || []).filter((d) => d && d.status !== "retired");
 const out: any = { total: tablets.length, online: 0, stale: 0, silent: 0, unpaired: 0, versions: {} as Record<string, number>, updateAvailable: 0, offline: [] as any[] };
 for (const d of tablets) {
  if (d.paired === false) { out.unpaired++; continue; }
  const at = Date.parse(d.helper_health?.reported_at);
  const v = d.helper_health?.native_app_version, code = d.helper_health?.native_app_code;
  const label = v ? `${v}${code ? ` (build ${code})` : ""}` : "Unknown";
  out.versions[label] = (out.versions[label] || 0) + 1;
  if (d.helper_health?.native_update_available === true) out.updateAvailable++;
  if (!Number.isFinite(at)) { out.silent++; out.offline.push({ id: d.id, name: d.name || d.id, at: null }); }
  else if (now - at <= FRESH_MS) out.online++;
  else { out.stale++; out.offline.push({ id: d.id, name: d.name || d.id, at }); }
 }
 out.offline.sort((a, b) => (a.at || 0) - (b.at || 0));
 return out;
}
export function errorSummary(errors: any[], now = Date.now()) {
 const rows = (errors || []).filter((e) => e && e.status !== "resolved");
 const last = (ms: number) => rows.filter((e) => now - Date.parse(e.created_date) <= ms);
 const byArea: Record<string, number> = {};
 for (const e of last(day)) byArea[e.area || "Unknown"] = (byArea[e.area || "Unknown"] || 0) + 1;
 const groups = new Map<string, number>();
 for (const e of last(day)) { const k = (e.message || "Unknown error").trim(); groups.set(k, (groups.get(k) || 0) + 1); }
 const top = [...groups].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([message, count]) => ({ message, count }));
 return { open: rows.length, lastHour: last(3600e3).length, lastDay: last(day).length, byArea, top };
}
// "ok" / "watch" / "problem" for the headline, so one glance says whether to look further.
export function healthLevel(tablets: any, errors: any): 'ok' | 'watch' | 'problem' {
 if (tablets.total > 0 && (tablets.online === 0 || tablets.silent + tablets.stale >= Math.max(3, tablets.total / 2))) return "problem";
 if (errors.lastHour >= 20) return "problem";
 if (tablets.stale + tablets.silent > 0 || errors.lastHour >= 5 || tablets.updateAvailable > 0) return "watch";
 return "ok";
}
