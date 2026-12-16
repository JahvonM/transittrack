// When a driver tablet may be updated or restarted remotely: the bus is parked,
// no shift is open, tracking is off and nothing is mid-way on screen. The
// tablet itself also waits until nobody has touched it for 3 minutes and no
// work is waiting to upload (rebootWorkSafe in nativeTabletControl).
//
// The driver's PIN unlock is not part of this. It lasts until midnight, so
// requiring the PIN screen kept tablets used that day from updating at all.
//
// Tracking left switched on counts as off once the bus has sent no position
// for 10 minutes, as on the server (TRACKING_FRESH_MS in tabletControl):
// drivers rarely press Stop, so parked buses never qualified otherwise.
export const TRACKING_FRESH_MS = 10 * 60_000;
export function trackingLive(vehicle, now = Date.now()) {
  if (vehicle?.tracking_active === false) return false;
  const last = Date.parse(vehicle?.last_location_update || "");
  return !Number.isFinite(last) || last > now - TRACKING_FRESH_MS;
}
export function driverWorkSafe({ session, loading, offline, phoneUnlockOpen, now = Date.now() } = {}) {
  const vehicle = session?.vehicle;
  return !!session && !loading && !offline && !phoneUnlockOpen &&
    !session.open_shift && !!vehicle && !trackingLive(vehicle, now) &&
    typeof vehicle?.speed === "number" && vehicle.speed >= 0 && vehicle.speed < 0.5;
}
