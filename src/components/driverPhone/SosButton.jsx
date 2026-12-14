import React, { useEffect, useRef, useState } from "react";
import { Phone, Siren } from "lucide-react";
import { cn } from "@/lib/utils";
import { telLink } from "@/lib/driverPhone";

// Emergency on the driver phone: hold for 2 seconds (so a pocket tap or a
// brush of the screen never sends it). Dispatch gets a phone alert and the
// bus shows as in an emergency, as from the bus tablet's SOS button.
export const SOS_HOLD_MS = 2000;

export function SosButton({ onSos, className, large = false }) {
  const [holding, setHolding] = useState(false);
  const [sending, setSending] = useState(false);
  const timer = useRef(null);
  const stop = () => { clearTimeout(timer.current); timer.current = null; setHolding(false); };
  useEffect(() => () => clearTimeout(timer.current), []);
  const start = (e) => {
    if (sending || timer.current) return;
    e.preventDefault();
    setHolding(true);
    timer.current = setTimeout(async () => {
      timer.current = null;
      setHolding(false);
      setSending(true);
      try { await onSos(); } finally { setSending(false); }
    }, SOS_HOLD_MS);
  };
  const keyDown = (e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) start(e); };
  return (
    <button type="button" aria-label="SOS: hold for 2 seconds to alert dispatch" disabled={sending}
      onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onKeyDown={keyDown} onKeyUp={stop} onContextMenu={(e) => e.preventDefault()}
      className={cn("tt-phone-sos relative flex select-none items-center justify-center gap-2 overflow-hidden rounded-2xl border-2 border-danger font-bold text-danger touch-none",
        large ? "min-h-[72px] px-6 text-title" : "min-h-[56px] px-4 text-title-sm", className)}>
      <span className="absolute inset-y-0 left-0 bg-danger/25" style={{ width: holding ? "100%" : "0%", transition: holding ? `width ${SOS_HOLD_MS}ms linear` : "none" }} aria-hidden="true" />
      <Siren className="relative h-6 w-6" aria-hidden="true" />
      <span className="relative">{sending ? "Sending SOS…" : holding ? "Keep holding…" : "SOS · hold 2 seconds"}</span>
    </button>
  );
}

// Shown once an SOS has gone out, until the driver cancels it.
export function SosSent({ dispatchPhone, onCancel }) {
  const [busy, setBusy] = useState(false);
  const tel = telLink(dispatchPhone);
  return (
    <section role="alert" className="rounded-2xl border-2 border-danger bg-danger/10 p-4" aria-label="SOS sent">
      <p className="flex items-center gap-2 text-title-sm font-bold text-danger"><Siren className="h-5 w-5" aria-hidden="true" />SOS sent</p>
      <p className="mt-1 text-body-sm">Dispatch has been alerted and your bus shows as in an emergency.{tel ? " Call them if you can." : ""}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {tel && <a href={tel} className="flex min-h-[48px] items-center gap-2 rounded-xl bg-danger px-4 font-bold text-white"><Phone className="h-4 w-4" aria-hidden="true" />Call dispatch</a>}
        {onCancel && <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await onCancel(); } finally { setBusy(false); } }}
          className="min-h-[48px] rounded-xl border border-border px-4 font-semibold hover:bg-accent">{busy ? "Cancelling…" : "Cancel SOS (false alarm)"}</button>}
      </div>
    </section>
  );
}
