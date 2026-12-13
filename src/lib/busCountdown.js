// The lock-screen countdown to the passenger's bus (an iPhone Live Activity,
// passenger-app/ios/App/BusCountdown). The phone counts down to the arrival
// time by itself, so the app only has to say when the bus is due, and to say
// again if that time moves by more than a little. Nothing happens on the web,
// on Android or on an iPhone older than iOS 16.2.
import { Capacitor, registerPlugin } from "@capacitor/core";
import { useEffect, useRef } from "react";

const BusCountdown = registerPlugin("BusCountdown");

export const busCountdownAvailable = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios" && Capacitor.isPluginAvailable("BusCountdown");

// The ETA wobbles by a few seconds on every location update: only move the
// countdown when it is off by more than this.
export const MOVE_AFTER_MS = 30_000;

// When the bus is due as a time, or null when there is nothing to count down to.
export function arrivalTime({ active, mins, now }) {
  if (!active || mins == null || !Number.isFinite(mins) || mins <= 0 || mins > 90) return null;
  return Math.round(now + mins * 60_000);
}

// What to tell the phone, given what it was last told ({ arrivesAt, bus, stop } or null).
export function countdownStep(last, next) {
  if (!next) return last ? { type: "end" } : null;
  if (!last || last.bus !== next.bus || last.stop !== next.stop || Math.abs(last.arrivesAt - next.arrivesAt) > MOVE_AFTER_MS) {
    return { type: "start", ...next };
  }
  return null;
}

export function useBusCountdown({ active, mins, bus, stop, now }) {
  const last = useRef(null);
  const arrivesAt = arrivalTime({ active, mins, now: typeof now === "number" ? now : Date.now() });
  useEffect(() => {
    if (!busCountdownAvailable()) return;
    const step = countdownStep(last.current, arrivesAt && bus ? { arrivesAt, bus: String(bus), stop: String(stop || "your stop") } : null);
    if (!step) return;
    if (step.type === "end") {
      last.current = null;
      BusCountdown.end().catch(() => {});
    } else {
      last.current = { arrivesAt: step.arrivesAt, bus: step.bus, stop: step.stop };
      BusCountdown.start(step).catch(() => { last.current = null; });
    }
  }, [arrivesAt, bus, stop]);
}
