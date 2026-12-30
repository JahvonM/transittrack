import React from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fieldsFor } from "../../base44/shared/customFields.ts";

// The office's own fields (Admin → Settings → Your own fields) in a job or
// passenger form. `values` are the answers by field id.
export default function CustomFieldInputs({ fields, place, values = {}, onChange, idPrefix = "cf" }) {
  const list = fieldsFor(fields, place);
  if (!list.length) return null;
  const set = (id, v) => onChange({ ...values, [id]: v });
  return (
    <fieldset className="grid gap-3 sm:grid-cols-2" aria-label="Your own fields">
      {list.map((f) => {
        const id = `${idPrefix}-${f.id}`;
        const label = <Label htmlFor={id}>{f.label}{f.required ? " *" : ""}</Label>;
        const value = values[f.id];
        if (f.type === "yes_no" || f.type === "list") {
          const options = f.type === "yes_no" ? [["yes", "Yes"], ["no", "No"]] : f.options.map((o) => [o, o]);
          const current = f.type === "yes_no" ? (value === true ? "yes" : value === false ? "no" : "") : value ?? "";
          return (
            <div key={f.id} className="space-y-1">{label}
              <select id={id} required={f.required} className="h-10 w-full rounded-md border border-input bg-background px-2 text-body-sm" value={current}
                onChange={(e) => set(f.id, f.type === "yes_no" ? (e.target.value === "" ? "" : e.target.value === "yes") : e.target.value)}>
                <option value="">Choose…</option>
                {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
              </select>
            </div>
          );
        }
        return (
          <div key={f.id} className="space-y-1">{label}
            <Input id={id} required={f.required} inputMode={f.type === "number" ? "decimal" : undefined} maxLength={f.type === "text" ? 500 : 30}
              value={value ?? ""} onChange={(e) => set(f.id, e.target.value)} />
          </div>
        );
      })}
    </fieldset>
  );
}
