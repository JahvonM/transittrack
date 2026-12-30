import React, { useRef, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";

// A Refresh button that visibly does something: it spins and is disabled while it re-reads, then says
// "Updated" (or that it couldn't). Without that, a refresh that finds nothing new looks like a dead button.
// `onRefresh` may return a promise; the spinner stays at least 0.7 s so a quick reload is still seen.
export default function RefreshButton({ onRefresh, children = "Refresh", label, variant = "outline", size, className, icon = true, quiet = false }) {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const { toast } = useToast();
  const click = async () => {
    if (running.current) return;
    running.current = true; setBusy(true);
    const wait = new Promise((r) => setTimeout(r, 700));
    let failed = null;
    try { await onRefresh?.(); } catch (e) { failed = e; }
    await wait;
    running.current = false; setBusy(false);
    if (failed) toast({ title: "Couldn't refresh", description: failed?.message || "Try again in a moment.", variant: "destructive" });
    else if (!quiet) toast({ title: "Updated just now" });
  };
  const Icon = busy ? Loader2 : RefreshCw;
  return (
    <Button type="button" variant={variant} size={size} className={className} onClick={click} disabled={busy} aria-busy={busy} aria-label={label}>
      {icon && <Icon className={`h-4 w-4 ${children ? "mr-2" : ""} ${busy ? "animate-spin" : ""}`} aria-hidden="true" />}
      {children}
    </Button>
  );
}
