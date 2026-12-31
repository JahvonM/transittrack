import React, { useEffect, useState } from "react";
import { CalendarOff, Check, Phone, Repeat, UserCheck, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { clockText } from "../../../base44/shared/staffSchedule.ts";
import { base44 } from "@/api/base44Client";
import { withRateLimitRetry } from "@/lib/scopedEntities";
import { errorData } from "@/lib/requestError";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusChip } from "@/components/admin/kit";
import { useToast } from "@/components/ui/use-toast";

const nice = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
const range = (r) => (r.end_date && r.end_date !== r.start_date ? `${nice(r.start_date)} to ${nice(r.end_date)}` : nice(r.start_date));
const call = async (body) => (await withRateLimitRetry(() => base44.functions.invoke("driverRequests", body), { attempts: 3 })).data;

// Who could drive the bus of a driver who is off: each day's runs and jobs,
// and the company's drivers who are free then (driverRequests action cover).
function CoverDialog({ request, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    call({ action: "cover", request_id: request.id }).then((d) => { if (live) setData(d); }).catch((e) => { if (live) setError(errorData(e).error || "Couldn't find cover"); });
    return () => { live = false; };
  }, [request.id]);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Cover for {request.driver_name}</DialogTitle>
          <DialogDescription>{data?.buses?.length ? `${data.buses.join(", ")}: ` : ""}what needs a driver while they're off, and who is free. Nothing changes until you arrange it.</DialogDescription>
        </DialogHeader>
        {error ? <p role="alert" className="text-body-sm text-danger">{error}</p>
          : !data ? <p role="status" className="text-body-sm text-muted-foreground">Checking the schedule…</p>
          : !data.buses.length ? <p className="text-body-sm text-muted-foreground">{request.driver_name} has no bus assigned, so there is nothing to cover.</p>
          : <ol className="space-y-3" aria-label="Days off">
            {data.days.map((d) => (
              <li key={d.date} className="rounded-xl border p-3">
                <p className="font-semibold">{nice(d.date)}</p>
                {!d.work.length ? <p className="text-body-sm text-muted-foreground">Nothing on the schedule.</p> : <>
                  <ul className="mt-1 text-body-sm text-muted-foreground">{d.work.map((w) => <li key={w.label}>{w.label}{w.end ? ` to ${clockText(w.end)}` : ""}</li>)}</ul>
                  <p className="mt-2 text-body-sm font-semibold">{d.free.length ? "Free to cover" : "No other driver is free then"}</p>
                  <ul className="space-y-1" aria-label={`Free on ${nice(d.date)}`}>{d.free.map((f) => (
                    <li key={f.id} className="flex items-center gap-2 text-body-sm">
                      <UserCheck className="h-4 w-4 text-success" aria-hidden="true" />
                      <span className="min-w-0 flex-1">{f.name}<span className="text-muted-foreground">{f.own_work ? ` · ${f.own_work} other run${f.own_work === 1 ? "" : "s"} that day` : " · nothing else that day"}</span></span>
                      {f.phone && <a href={`tel:${f.phone}`} className="inline-flex items-center gap-1 font-semibold" aria-label={`Call ${f.name}`}><Phone className="h-4 w-4" aria-hidden="true" />Call</a>}
                    </li>))}</ul>
                  {d.busy.length > 0 && <p className="mt-1 text-caption text-muted-foreground">Not free: {d.busy.map((b) => `${b.name} (${b.reason.replace(/^Busy: /, "")})`).join(", ")}</p>}
                </>}
              </li>
            ))}
          </ol>}
      </DialogContent>
    </Dialog>
  );
}

/** Day-off and swap requests sent from the driver phone app. */
export default function DriverRequestsPanel() {
  const { toast } = useToast();
  const [rows, setRows] = useState(null);
  const [notes, setNotes] = useState({});
  const [busy, setBusy] = useState("");
  const [showDone, setShowDone] = useState(false);
  const [covering, setCovering] = useState(null);

  const load = () => call({ action: "list" }).then((d) => setRows(d.requests || [])).catch(() => setRows([]));
  useEffect(() => { load(); }, []);

  const decide = async (r, decision) => {
    setBusy(r.id);
    try {
      await call({ action: "decide", request_id: r.id, decision, note: notes[r.id] || "" });
      toast({ title: decision === "approved" ? "Approved" : "Declined", description: `${r.driver_name} will get a notification on their phone.` });
      await load();
    } catch (e) {
      toast({ title: "Couldn't save that", description: errorData(e).error || e.message, variant: "destructive" });
    } finally {
      setBusy("");
    }
  };

  if (!rows || rows.length === 0) return null;
  const pending = rows.filter((r) => r.status === "pending");
  const done = rows.filter((r) => r.status !== "pending").slice(0, 10);

  return (
    <section className="rounded-2xl border border-border bg-card p-4" aria-labelledby="driver-requests-title">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="driver-requests-title" className="text-title-sm font-bold">Day-off and swap requests</h2>
        {pending.length > 0 && <StatusChip tone="warning">{pending.length} waiting</StatusChip>}
      </div>
      {pending.length === 0 && <p className="text-body-sm text-muted-foreground">Nothing waiting.</p>}
      <ul className="divide-y divide-border">
        {pending.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 py-3 first:pt-0 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 font-semibold">
                {r.kind === "swap" ? <Repeat className="h-4 w-4 shrink-0" aria-hidden="true" /> : <CalendarOff className="h-4 w-4 shrink-0" aria-hidden="true" />}
                {r.driver_name}: {r.kind === "swap" ? `swap ${range(r)} with ${r.swap_with_name}` : `off ${range(r)}`}
              </p>
              <p className="text-body-sm text-muted-foreground">{[r.company_name, r.note && `"${r.note}"`].filter(Boolean).join(" · ")}</p>
            </div>
            <Input aria-label={`Reply to ${r.driver_name} (optional)`} placeholder="Reply (optional)" className="sm:w-48" value={notes[r.id] || ""}
              onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} maxLength={500} />
            <div className="flex gap-2">
              <Button size="sm" onClick={() => decide(r, "approved")} disabled={busy === r.id}><Check className="h-4 w-4" /> Approve</Button>
              <Button size="sm" variant="outline" onClick={() => decide(r, "declined")} disabled={busy === r.id}><X className="h-4 w-4" /> Decline</Button>
              {r.kind === "day_off" && <Button size="sm" variant="ghost" onClick={() => setCovering(r)}><UserCheck className="h-4 w-4" /> Find cover</Button>}
            </div>
          </li>
        ))}
      </ul>
      {done.length > 0 && (
        <>
          <Button variant="ghost" size="sm" className="mt-2" onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>
            {showDone ? "Hide answered" : `Show answered (${done.length})`}
          </Button>
          {showDone && (
            <ul className="mt-1 divide-y divide-border text-body-sm">
              {done.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 truncate">{r.driver_name}: {r.kind === "swap" ? `swap ${range(r)}` : `off ${range(r)}`}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    {r.kind === "day_off" && r.status === "approved" && <Button size="sm" variant="ghost" onClick={() => setCovering(r)}>Find cover</Button>}
                    <StatusChip status={r.status} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {covering && <CoverDialog request={covering} onClose={() => setCovering(null)} />}
    </section>
  );
}
