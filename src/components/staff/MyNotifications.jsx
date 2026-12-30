import React, { useEffect, useState } from "react";
import { Mail, Moon, Smartphone } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { withRateLimitRetry } from "@/lib/scopedEntities";
import { errorData } from "@/lib/requestError";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import ListSkeleton from "@/components/ListSkeleton";
import { useToast } from "@/components/ui/use-toast";

const DAYS = [["Sun", 0], ["Mon", 1], ["Tue", 2], ["Wed", 3], ["Thu", 4], ["Fri", 5], ["Sat", 6]];

/** Quiet hours: a time of night when chat and request replies don't buzz the phone. */
function QuietHours({ value, onSave }) {
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setDraft(value); }, [value]);
  const changed = JSON.stringify(draft) !== JSON.stringify(value);
  const toggleDay = (d) => setDraft((q) => ({ ...q, days: q.days.includes(d) ? q.days.filter((x) => x !== d) : [...q.days, d].sort() }));
  const save = async (next) => { setSaving(true); try { await onSave(next); } finally { setSaving(false); } };
  return (
    <section aria-labelledby="quiet-hours-title" className="space-y-3 rounded-xl border px-3 py-3">
      <label htmlFor="quiet-hours-on" className="flex cursor-pointer items-center gap-3">
        <Moon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span id="quiet-hours-title" className="block text-sm font-medium">Quiet hours</span>
          <span className="block text-xs text-muted-foreground">No chat, request reply or bus-time alerts on your phone at these times. Bus approaching, running late and pickup alerts still come.</span>
        </span>
        <Switch id="quiet-hours-on" className="!min-h-0" checked={draft.on} disabled={saving}
          onCheckedChange={(on) => { const next = { ...draft, on }; setDraft(next); save(next); }} />
      </label>
      {draft.on && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 text-sm">
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">From</span>
              <input type="time" value={draft.from} className="h-11 w-full min-w-0 rounded-md border bg-background px-2"
                onChange={(e) => setDraft((q) => ({ ...q, from: e.target.value }))} />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">To</span>
              <input type="time" value={draft.to} className="h-11 w-full min-w-0 rounded-md border bg-background px-2"
                onChange={(e) => setDraft((q) => ({ ...q, to: e.target.value }))} />
            </label>
          </div>
          <div role="group" aria-label="Quiet days" className="grid grid-cols-7 gap-1">
            {DAYS.map(([label, d]) => (
              <button key={d} type="button" aria-pressed={draft.days.includes(d)} onClick={() => toggleDay(d)}
                className={`h-11 min-w-0 rounded-md border text-xs ${draft.days.includes(d) ? "border-primary bg-primary text-primary-foreground" : "bg-background"}`}>
                {label}
              </button>
            ))}
          </div>
          {changed && (
            <Button size="sm" disabled={saving || !draft.days.length || draft.from === draft.to} onClick={() => save(draft)}>
              Save quiet hours
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

const call = async (body) => (await withRateLimitRetry(() => base44.functions.invoke("myNotifications", body), { attempts: 3 })).data;

/** A passenger's own choice of which emails and phone alerts they get. */
export default function MyNotifications() {
  const { toast } = useToast();
  const [choices, setChoices] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState("");
  const [quiet, setQuiet] = useState(null);

  const load = () => {
    setFailed(false);
    call({ action: "get" }).then((d) => { setChoices(d.choices || []); setQuiet(d.quiet_hours || null); }).catch(() => setFailed(true));
  };
  useEffect(() => { load(); }, []);

  const set = async (c, on) => {
    setBusy(c.key);
    setChoices((list) => list.map((x) => (x.key === c.key ? { ...x, on } : x)));
    try {
      const d = await call({ action: "set", key: c.key, on });
      setChoices(d.choices || []);
    } catch (e) {
      setChoices((list) => list.map((x) => (x.key === c.key ? { ...x, on: !on } : x)));
      toast({ title: "Couldn't save that setting", description: errorData(e).error || e.message, variant: "destructive" });
    } finally {
      setBusy("");
    }
  };

  const saveQuiet = async (next) => {
    try {
      const d = await call({ action: "set_quiet", quiet_hours: next });
      setQuiet(d.quiet_hours);
      toast({ title: d.quiet_hours.on ? "Quiet hours saved" : "Quiet hours off" });
    } catch (e) {
      setQuiet((q) => ({ ...q }));
      toast({ title: "Couldn't save quiet hours", description: errorData(e).error || e.message, variant: "destructive" });
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Notifications</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {failed ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">Couldn't load your notification settings.</p>
            <Button variant="outline" size="sm" onClick={load}>Try again</Button>
          </div>
        ) : !choices ? (
          <ListSkeleton label="Loading…" />
        ) : (
          <ul className="space-y-2" aria-label="Notifications">
            {choices.map((c) => {
              const Icon = c.channel === "email" ? Mail : Smartphone;
              const id = `my-ntf-${c.key}`;
              return (
                <li key={c.key}>
                  <label htmlFor={id} className="flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-3">
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{c.label}</span>
                      <span className="block text-xs text-muted-foreground">
                        {c.available ? c.when : "Switched off by your transport company"}
                      </span>
                    </span>
                    <Switch id={id} className="!min-h-0" checked={c.available && c.on} disabled={!c.available || busy === c.key}
                      onCheckedChange={(v) => set(c, v)} />
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {quiet && <QuietHours value={quiet} onSave={saveQuiet} />}
        <p className="text-xs text-muted-foreground">Alerts when a bus is one stop away are set where you choose your pickup stop.</p>
      </CardContent>
    </Card>
  );
}
