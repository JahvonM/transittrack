// What a camera tile says about the bus's tablet connection and the picture being asked for.
const NETWORK = { wifi: "Wi-Fi", mobile: "Mobile data", offline: "Offline", other: "Other network" };
export function tileNetwork(camera) {
 const h = camera?.helper_health;
 if (!h || !NETWORK[h.network_type]) return "Network unknown";
 const bars = h.network_type === "mobile" && Number.isInteger(h.cellular_bars) && h.cellular_bars >= 0 && h.cellular_bars <= 4 ? ` · ${h.cellular_bars}/4 signal` : "";
 return NETWORK[h.network_type] + bars;
}
/** What the wall asked for. The tablet may be held lower by the bus's data allowance. */
export const tilePicture = (enlarged) => (enlarged ? "Higher quality (enlarged)" : "Low-data picture");
export const tileIsMetered = (camera) => camera?.helper_health?.network_type === "mobile";
