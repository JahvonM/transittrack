import { useEffect } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { deviceRequest } from "@/lib/deviceAuth";
import { idleFor } from "@/lib/tabletUpdate";
import { SAVED_KEYS, readSaved } from "@/lib/savedWork";
import { BACKGROUND_EVENT, pauseBackgroundGps, stopBackgroundGps } from "@/lib/driverBackground";
const Control = registerPlugin("TabletControl");
export const nativeTabletControlAvailable = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("TabletControl");
const markers = new Map();
export function useTabletWorkSafety(deviceId, safe) {
  useEffect(() => {
    if (!deviceId) return undefined;
    const marker = { deviceId, safe: safe === true };
    markers.set(marker, marker);
    return () => { markers.delete(marker); };
  }, [deviceId, safe]);
}
export function rebootWorkSafe(deviceId) {
  if (!deviceId || typeof document === "undefined" || document.visibilityState !== "visible") return false;
  const matching = [...markers.values()].filter(x => x.deviceId === deviceId);
  if (matching.length !== 1 || matching[0].safe !== true || !idleFor(180000)) return false;
  try { return SAVED_KEYS.every(key => readSaved(key).length === 0); } catch { return false; }
}
export async function refreshNativeControl(deviceId, safe = rebootWorkSafe(deviceId)) {
  if (!nativeTabletControlAvailable()) return null;
  await Control.setWorkSafety({ device_id: deviceId || "", safe: safe === true });
  const state = await Control.getState();
  if (typeof window !== "undefined") window.__ttNativeControl = { ...state, at: Date.now() };
  return state;
}
// An app update installs whenever an admin sends it, whatever the bus or the
// driver is doing (the owner's rule). Tablet apps up to build 16 still refuse
// while background GPS runs or within 3 minutes of a touch, so for those the
// screen stops GPS and waits for 3 untouched minutes (the command stays
// waiting for 15). Newer apps report updateAnytime and install at once.
export const UPDATE_IDLE_MS = 180000;
const GPS_PAUSE_MS = 5 * 60_000;
export function updateReady(state) {
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return false;
  return state?.updateAnytime === true || idleFor(UPDATE_IDLE_MS);
}
const COMMAND_ID = /^[a-f0-9]{32}$/;
let running = false;
export async function handleTabletControl(deviceId, notice) {
  if (running || !nativeTabletControlAvailable() || !deviceId) return;
  const request = deviceRequest(deviceId);
  if (!/^[a-f0-9]{64}$/.test(request.device_token || "")) return;
  running = true;
  try {
    const state = await refreshNativeControl(deviceId);
    const update = notice?.action === "app_update" && COMMAND_ID.test(notice?.id || "");
    // Recover result delivery after a restart/lost response; never rerun a side effect.
    const pending = await Control.pendingReceipts({ device_id: deviceId });
    const ids = [...new Set([...(Array.isArray(pending?.ids) ? pending.ids.slice(0, 4) : []), update ? null : notice?.id])]
      .filter(id => typeof id === "string" && COMMAND_ID.test(id));
    for (const command_id of ids) await Control.execute({ device_id: deviceId, device_token: request.device_token, command_id }).catch(() => {});
    if (update && !ids.includes(notice.id) && updateReady(state)) {
      const older = state?.updateAnytime !== true;
      if (older) pauseBackgroundGps(GPS_PAUSE_MS);
      let code = "";
      try {
        if (older) {
          await stopBackgroundGps().catch(() => {});
          // Let Android finish shutting the GPS service down before the tablet checks it.
          await new Promise(r => setTimeout(r, 1500));
        }
        await refreshNativeControl(deviceId, true);
        code = (await Control.execute({ device_id: deviceId, device_token: request.device_token, command_id: notice.id }).catch(() => null))?.code || "";
      } finally {
        // Installing restarts the app; anything else means GPS comes straight back.
        if (older && code !== "UPDATE_REQUESTED") {
          pauseBackgroundGps(0);
          if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") window.dispatchEvent(new Event(BACKGROUND_EVENT));
        }
      }
    }
    await refreshNativeControl(deviceId);
  } finally { running = false; }
}
