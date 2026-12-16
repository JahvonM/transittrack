import { stopBackgroundGps } from "@/lib/driverBackground";
import { stopTabletSupport, reportDataUsage } from "@/lib/nativeTabletSupport";
import { refreshNativeControl } from "@/lib/nativeTabletControl";
import { setNativeNetworkMode } from "@/lib/nativeTabletNetwork";
import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { startNativeTabletHealth } from "@/lib/nativeTabletHealth";
export default function NativeTabletHealth() {
  const { pathname } = useLocation();
  const tablet = /^\/(driver|kiosk)(\/|$)/.test(pathname);
  useEffect(() => tablet ? startNativeTabletHealth() : undefined, [tablet]);
  const mode = /^\/driver(\/|$)/.test(pathname) ? "driver" : /^\/kiosk\/?$/.test(pathname) ? "boarding" : "";
  useEffect(() => { if (mode === "boarding") void stopBackgroundGps().catch(() => {}); void setNativeNetworkMode(mode).catch(() => {}); }, [mode]);
  useEffect(() => {
    if (!tablet) return undefined;
    const tick = () => {
      let id = "";
      try { id = localStorage.getItem(mode === "driver" ? "tt_driver_device_id" : "tt_kiosk_device_id") || ""; } catch { /* unavailable storage blocks safety */ }
      void refreshNativeControl(id).catch(() => {});
    };
    tick(); const timer = setInterval(tick, 5000);
    return () => { clearInterval(timer); void stopTabletSupport().catch(() => {}); void refreshNativeControl("").catch(() => {}); };
  }, [tablet, mode]);
  // Tell the server how much mobile data this tablet has used today (first report after a minute, then every 5).
  useEffect(() => {
    if (!mode) return undefined;
    const send = () => {
      let id = "";
      try { id = localStorage.getItem(mode === "driver" ? "tt_driver_device_id" : "tt_kiosk_device_id") || ""; } catch { /* storage unavailable */ }
      if (id) void reportDataUsage(id).catch(() => {});
    };
    const first = setTimeout(send, 60_000), timer = setInterval(send, 300_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [mode]);
  return null;
}
