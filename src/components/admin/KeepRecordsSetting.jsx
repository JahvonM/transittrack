import React, { useEffect, useState } from "react";
import { Archive } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { errorData } from "@/lib/requestError";
import { useToast } from "@/components/ui/use-toast";
import { RETENTION_CHOICES } from "../../../base44/shared/dataRetention.ts";

// Admin → Settings → Keep records (main admins): how long logs and other
// records that pile up are kept. The database removes older ones each day.
// Server: platformSettings retention / save_retention.
const choiceText = (d) => (d === 0 ? "Keep" : d < 365 ? `${d} days` : d === 365 ? "1 year" : `${d / 365} years`);
const call = async (body) => (await base44.functions.invoke("platformSettings", body)).data;

export default function KeepRecordsSetting() {
  const { toast } = useToast();
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => { call({ operation: "retention" }).then((d) => setRows(d.settings || [])).catch(() => setFailed(true)); }, []);
  if (failed) return null;

  const save = async (row, keep) => {
    setBusy(row.kind);
    try {
      const d = await call({ operation: "save_retention", kind: row.kind, keep_days: keep });
      setRows(d.settings || []);
      toast({ title: keep ? `${row.label}: removed after ${choiceText(keep)}` : `${row.label}: kept` });
    } catch (e) {
      toast({ title: "Couldn't save that", description: errorData(e).error || e.message, variant: "destructive" });
    } finally { setBusy(""); }
  };

  return (
    <section className="rounded-2xl border border-border bg-card p-5" aria-labelledby="tt-keep-records">
      <h2 id="tt-keep-records" className="flex items-center gap-2 text-title-sm font-bold">
        <Archive className="h-5 w-5 text-muted-foreground" aria-hidden="true" /> Keep records
      </h2>
      <p className="mt-1 text-body-sm text-muted-foreground">How long to keep records that pile up. Each morning the database removes anything older. Jobs, trips, boardings, invoices and people are never removed here.</p>
      {!rows ? <p role="status" className="mt-3 text-body-sm text-muted-foreground">Loading…</p> : (
        <ul className="mt-3 divide-y divide-border">
          {rows.map((r) => (
            <li key={r.kind} className="flex flex-wrap items-center gap-3 py-2">
              <label htmlFor={`keep-${r.kind}`} className="min-w-0 flex-1">
                <span className="block text-body-sm font-semibold">{r.label}</span>
                <span className="block text-caption text-muted-foreground">{r.detail}</span>
              </label>
              <select id={`keep-${r.kind}`} className="h-10 rounded-md border border-input bg-background px-2 text-body-sm" value={r.keep_days} disabled={busy === r.kind}
                onChange={(e) => save(r, Number(e.target.value))}>
                {RETENTION_CHOICES.filter((d) => d === 0 || d >= r.min).map((d) => <option key={d} value={d}>{choiceText(d)}</option>)}
              </select>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
