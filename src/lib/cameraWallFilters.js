// Extra filters for the camera wall, on top of fleetWorkspace.filterBuses (all/camera/live/attention + search).
export const SHIFT_OPTIONS = [{ value: "any", label: "Any shift" }, { value: "active", label: "On shift" }];
export const PRESENCE_OPTIONS = [{ value: "any", label: "Online or offline" }, { value: "online", label: "Online" }, { value: "offline", label: "Offline" }];
export const SIDE_OPTIONS = [{ value: "camera_back", label: "Back camera first" }, { value: "camera_front", label: "Front camera first" }];

export function refineBuses(rows, { companyId = "", routeId = "", shift = "any", presence = "any" } = {}) {
  return rows.filter((r) => {
    const v = r.vehicle;
    if (companyId && v.company_id !== companyId) return false;
    if (routeId && v.route_id !== routeId) return false;
    if (shift === "active" && !r.shift) return false;
    if (presence === "online" && r.location.state !== "live") return false;
    if (presence === "offline" && r.location.state === "live") return false;
    return true;
  });
}
/** Companies present in these rows, for the company filter. Empty when there is nothing to choose between. */
export function companyChoices(rows) {
  const seen = new Map();
  for (const r of rows) if (r.vehicle.company_id && !seen.has(r.vehicle.company_id)) seen.set(r.vehicle.company_id, r.vehicle.company_name || "Company");
  return seen.size > 1 ? [...seen].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)) : [];
}
export function routeChoices(rows, routes = []) {
  const used = new Set(rows.map((r) => r.vehicle.route_id).filter(Boolean));
  return routes.filter((r) => used.has(r.id)).map((r) => ({ value: r.id, label: r.name || "Route" })).sort((a, b) => a.label.localeCompare(b.label));
}
export const cameraOrder = (side) => (side === "camera_front" ? ["camera_front", "camera_back"] : ["camera_back", "camera_front"]);
