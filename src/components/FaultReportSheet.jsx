import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { useToast } from "@/components/ui/use-toast";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EditSheet, FIELD, Field } from "@/components/workshop/kit";
import { FAULT_SEVERITIES, FAULT_TEXT_LIMITS, faultProblem, newFaultForm, newFaultRecord } from "@/lib/workshopJobs";

// Report a fault on a bus: on the bus given, or one chosen here from `buses`.
// It joins the bus's open faults (Start a job in the Workshop) and the Faults
// lists, like one from a walk-around check; the server names the bus, its
// company and who reported it. Used by the Workshop (its home and a bus's
// Jobs) and by Admin (the dashboard and Faults).
export default function FaultReportSheet({ vehicle = null, buses = [], onSaved, onClose }) {
  const { toast } = useToast();
  const [pick, setPick] = useState("");
  const chosen = vehicle || buses.find((v) => v.id === pick) || null;
  // Two operators can both have a "Bus 1": then each says whose it is.
  const companies = new Set(buses.map((v) => v.company_name || v.company_id || ""));
  const label = (v) => (companies.size > 1 && v.company_name ? `${v.name} · ${v.company_name}` : v.name);
  const [form, setForm] = useState(newFaultForm);
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const save = async () => {
    setSaving(true);
    try {
      const saved = await base44.entities.Fault.create(newFaultRecord(chosen, form));
      onSaved?.(saved);
      toast({ title: "Fault reported", description: `${form.title.trim()} · ${chosen.name}` });
      onClose();
    } catch (e) {
      toast({ title: "Couldn't report the fault", description: e?.message, variant: "destructive" });
      setSaving(false);
    }
  };

  return (
    <EditSheet open onClose={onClose} title="Report a fault" description={chosen?.name || "On one of the buses"} saveLabel="Report" saving={saving} problem={chosen ? faultProblem(form) : "Choose the bus."} onSave={save}>
      {!vehicle && (
        <Field id="fault-bus" label="Bus">
          <select id="fault-bus" className={FIELD} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Choose…</option>
            {buses.map((v) => <option key={v.id} value={v.id}>{label(v)}</option>)}
          </select>
        </Field>
      )}
      <Field id="fault-title" label="What's wrong" hint="For example: Rear door sticks, or Brake light out">
        <Input id="fault-title" className="h-12 text-body md:text-body" value={form.title} onChange={set("title")} maxLength={FAULT_TEXT_LIMITS.title} />
      </Field>
      <Field id="fault-description" label="Details" hint="Optional: when it happens, what you found">
        <Textarea id="fault-description" rows={3} className="text-body md:text-body" value={form.description} onChange={set("description")} maxLength={FAULT_TEXT_LIMITS.description} />
      </Field>
      <Field id="fault-severity" label="How serious">
        <select id="fault-severity" className={FIELD} value={form.severity} onChange={set("severity")}>
          {FAULT_SEVERITIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </Field>
    </EditSheet>
  );
}
