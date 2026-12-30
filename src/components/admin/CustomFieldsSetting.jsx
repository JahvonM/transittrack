import React, { useEffect, useState } from "react";
import { ListPlus, Plus, Trash2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useOperator } from "@/hooks/useOperator";
import { errorData } from "@/lib/requestError";
import { CUSTOM_FIELD_TYPE_LABELS, CUSTOM_FIELDS_PER_PLACE, CUSTOM_FIELD_TYPES, cleanCustomFields } from "../../../base44/shared/customFields.ts";

// Admin → Settings: the office's own fields on jobs and passengers, such as
// "Room number" or "Child seat". They show in the job form, the passenger form
// and the Excel exports. Server: operators action save_fields.
const PLACES = [["job", "Jobs"], ["passenger", "Passengers"]];
const toDraft = (fields) => fields.map((f) => ({ ...f, optionsText: (f.options || []).join(", ") }));
const fromDraft = (draft) => draft.map(({ optionsText, ...f }) => ({ ...f, options: f.type === "list" ? optionsText.split(",").map((o) => o.trim()).filter(Boolean) : [] }));

export default function CustomFieldsSetting() {
  const operator = useOperator();
  const saved = operator.custom_fields;
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState({ text: "", ok: true });
  useEffect(() => { if (Array.isArray(saved) && draft === null) setDraft(toDraft(saved)); }, [saved, draft]);
  if (!Array.isArray(saved) || !draft) return null;

  const set = (i, patch) => setDraft((d) => d.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const add = (place) => setDraft((d) => [...d, { id: "", label: "", type: "text", place, required: false, optionsText: "" }]);
  const remove = (i) => setDraft((d) => d.filter((_, j) => j !== i));
  const changed = JSON.stringify(cleanCustomFields(fromDraft(draft))) !== JSON.stringify(saved) || draft.some((f) => !f.label.trim());
  const incomplete = draft.some((f) => !f.label.trim() || (f.type === "list" && !f.optionsText.split(",").some((o) => o.trim())));

  const save = async (e) => {
    e.preventDefault();
    setBusy(true); setStatus({ text: "", ok: true });
    try {
      const { data } = await base44.functions.invoke("operators", { action: "save_fields", fields: fromDraft(draft) });
      setDraft(toDraft(data.custom_fields));
      await operator.refresh();
      setStatus({ text: "Saved. The job and passenger forms show these now.", ok: true });
    } catch (err) {
      setStatus({ text: errorData(err).error || "Couldn't save the fields.", ok: false });
    } finally { setBusy(false); }
  };

  return (
    <section className="rounded-2xl border border-border bg-card p-5" aria-labelledby="tt-custom-fields">
      <h2 id="tt-custom-fields" className="flex items-center gap-2 text-title-sm font-bold">
        <ListPlus className="h-5 w-5 text-muted-foreground" aria-hidden="true" /> Your own fields
      </h2>
      <p className="mt-1 text-body-sm text-muted-foreground">Extra details to fill in on jobs and passengers, such as a room number or a child seat. They show in the forms and in the Excel exports.</p>
      <form onSubmit={save} className="mt-3 space-y-4">
        {PLACES.map(([place, title]) => {
          const rows = draft.map((f, i) => [f, i]).filter(([f]) => f.place === place);
          return (
            <fieldset key={place} className="space-y-2 rounded-xl border border-border p-3">
              <legend className="px-1 text-body-sm font-semibold">{title}</legend>
              {!rows.length && <p className="text-body-sm text-muted-foreground">No fields yet.</p>}
              {rows.map(([f, i]) => (
                <div key={i} className="space-y-2 rounded-lg bg-secondary/40 p-2" role="group" aria-label={`${title} field ${f.label || "(new)"}`}>
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem_auto]">
                    <div className="space-y-1">
                      <Label htmlFor={`cf-label-${i}`}>Name</Label>
                      <Input id={`cf-label-${i}`} maxLength={60} placeholder="Room number" value={f.label} onChange={(e) => set(i, { label: e.target.value })} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`cf-type-${i}`}>Kind</Label>
                      <select id={`cf-type-${i}`} className="h-10 w-full rounded-md border border-input bg-background px-2 text-body-sm" value={f.type} onChange={(e) => set(i, { type: e.target.value })}>
                        {CUSTOM_FIELD_TYPES.map((t) => <option key={t} value={t}>{CUSTOM_FIELD_TYPE_LABELS[t]}</option>)}
                      </select>
                    </div>
                    <Button type="button" variant="ghost" size="icon" className="self-end" aria-label={`Remove ${f.label || "this field"}`} onClick={() => remove(i)}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                  {f.type === "list" && (
                    <div className="space-y-1">
                      <Label htmlFor={`cf-options-${i}`}>Choices, separated by commas</Label>
                      <Input id={`cf-options-${i}`} placeholder="Small, Medium, Large" value={f.optionsText} onChange={(e) => set(i, { optionsText: e.target.value })} />
                    </div>
                  )}
                  <label htmlFor={`cf-required-${i}`} className="flex items-center gap-2 text-body-sm">
                    <Switch id={`cf-required-${i}`} checked={f.required} onCheckedChange={(v) => set(i, { required: v })} /> Must be filled in
                  </label>
                </div>
              ))}
              {rows.length < CUSTOM_FIELDS_PER_PLACE && <Button type="button" variant="outline" size="sm" onClick={() => add(place)}><Plus className="mr-1 h-4 w-4" />Add a {place === "job" ? "job" : "passenger"} field</Button>}
            </fieldset>
          );
        })}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy || !changed || incomplete}>{busy ? "Saving…" : "Save fields"}</Button>
          {incomplete && <span className="text-body-sm text-muted-foreground">Give every field a name, and every list its choices.</span>}
        </div>
        {status.text && <p role="status" className={`text-body-sm ${status.ok ? "" : "text-danger"}`}>{status.text}</p>}
      </form>
    </section>
  );
}
