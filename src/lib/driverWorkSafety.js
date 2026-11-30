// When a driver tablet may be updated or restarted remotely: the bus is parked,
// no shift is open, tracking is off and nothing is mid-way on screen. The
// tablet itself also waits until nobody has touched it for 3 minutes and no
// work is waiting to upload (rebootWorkSafe in nativeTabletControl).
//
// The driver's PIN unlock is not part of this. It lasts until midnight, so
// requiring the PIN screen kept tablets used that day from updating at all.
export function driverWorkSafe({ session, loading, offline, phoneUnlockOpen } = {}) {
  const vehicle = session?.vehicle;
  return !!session && !loading && !offline && !phoneUnlockOpen &&
    !session.open_shift && vehicle?.tracking_active === false &&
    typeof vehicle?.speed === "number" && vehicle.speed >= 0 && vehicle.speed < 0.5;
}
