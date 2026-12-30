import React, { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { cleanStaffHome, DEFAULT_STAFF_HOME, STAFF_HOME_SECTIONS } from "../../../base44/shared/staffHome.ts";

// Staff schedule → Staff app home: which cards this hotel's staff see under
// "Your next bus", and in what order. Server: staffSchedule action home_layout.
const INFO = Object.fromEntries(STAFF_HOME_SECTIONS.map((s) => [s.id, s]));
const errorText = (e, fallback) => e?.response?.data?.error || e?.message || fallback;

export default function StaffHomeLayout({ company, call, onSaved, onClose }) {
  const { toast } = useToast();
  const [list, setList] = useState(() => cleanStaffHome(company?.staff_home));
  const [saving, setSaving] = useState(false);
  const move = (i, by) => setList((l) => { const next = [...l]; const [row] = next.splice(i, 1); next.splice(i + by, 0, row); return next; });
  const toggle = (id, shown) => setList((l) => l.map((s) => (s.id === id ? { ...s, hidden: !shown } : s)));
  const allHidden = list.every((s) => s.hidden);

  const save = async () => {
    setSaving(true);
    try {
      const r = await call({ action: "home_layout", sections: list });
      onSaved?.(r.staff_home);
      toast({ title: "Staff app home saved", description: "Staff see it next time they open the app." });
      onClose();
    } catch (e) {
      toast({ title: errorText(e, "Couldn't save the home screen"), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Staff app home</DialogTitle>
          <DialogDescription>Choose what {company?.name || "this hotel"}'s staff see under "Your next bus", and in what order. The next bus card always stays at the top, with the company update above it.</DialogDescription>
        </DialogHeader>
        <ol className="space-y-2" aria-label="Home screen cards">
          {list.map((s, i) => {
            const info = INFO[s.id];
            const id = `staff-home-${s.id}`;
            const fixed = !!info.fixed;
            return (
              <li key={s.id} className="flex items-center gap-2 rounded-xl border px-3 py-2">
                {fixed ? <span className="w-8 shrink-0" aria-hidden="true" /> : <div className="flex flex-col">
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={i === 0 || INFO[list[i - 1]?.id]?.fixed} aria-label={`Move ${info.label} up`} onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></Button>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={i === list.length - 1} aria-label={`Move ${info.label} down`} onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></Button>
                </div>}
                <label htmlFor={id} className={`min-w-0 flex-1 cursor-pointer ${s.hidden ? "text-muted-foreground" : ""}`}>
                  <span className="block text-sm font-medium">{info.label}</span>
                  <span className="block text-xs text-muted-foreground">{info.hint}</span>
                </label>
                <Switch id={id} checked={!s.hidden} onCheckedChange={(v) => toggle(s.id, v)} />
              </li>
            );
          })}
        </ol>
        {allHidden && <p role="alert" className="text-sm text-destructive">Keep at least one card on the home screen.</p>}
        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="ghost" onClick={() => setList(DEFAULT_STAFF_HOME.map((s) => ({ ...s })))}>Back to the usual layout</Button>
          <Button type="button" disabled={saving || allHidden} onClick={save}>{saving ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
