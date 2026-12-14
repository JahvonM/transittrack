// Rules for restarting a dropped camera view. Cameras only: screen sharing needs a new Android consent.
export const reconnectDelay = (attempt) => Math.min(60000, 5000 * 2 ** Math.max(0, attempt));
export const canAutoReconnect = (capability) => capability === "camera_front" || capability === "camera_back";
// A network failure or a still-closing earlier session is worth retrying; a server refusal is not.
export const isTransient = (e) => !e?.server || /already open/i.test(e?.message || "");
/** A camera view starts a fresh session this long after it began, before the relay credential (1 hour) runs out. */
export const VIEW_REFRESH_MS = 50 * 60_000;
