import React, { useState } from "react";
import { ImageIcon } from "lucide-react";
import { base44 } from "@/api/base44Client";
import Logo from "@/components/Logo";
import { Button } from "@/components/ui/button";

// A transport operator's logo (docs/operators.md): a picture chosen from the
// device and uploaded, not a link. The preview shows it the way its people
// see it, beside McSween Transport's.
export default function OperatorLogoPicker({ name, value, onChange, onBusyChange, disabled }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState("");
  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError("Choose a PNG, JPG or WebP picture under 5 MB.");
      return;
    }
    setError("");
    setUploading(true);
    onBusyChange?.(true);
    try {
      const result = await base44.integrations.Core.UploadPublicFile({ file });
      if (!result?.file_url) throw new Error("No picture came back");
      onChange(result.file_url);
    } catch {
      setError("Couldn't upload the logo. Try again.");
    } finally {
      setUploading(false);
      onBusyChange?.(false);
    }
  };
  const shown = value && failed !== value ? value : "";
  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium">
        Logo (optional)
        <input aria-label="Operator logo" className="mt-1 block w-full text-sm" type="file" accept="image/png,image/jpeg,image/webp" onChange={upload} disabled={disabled || uploading} />
      </label>
      {uploading && <p role="status" className="text-xs text-muted-foreground">Uploading logo…</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <div role="group" aria-label="Logo preview" className="flex items-center gap-2 rounded-lg border bg-muted/40 p-2">
        {shown
          ? <img src={shown} alt={name || "Operator logo"} referrerPolicy="no-referrer" onError={() => setFailed(value)} className="h-10 w-10 shrink-0 rounded-[28%] object-contain" />
          : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[28%] border border-dashed" aria-hidden="true"><ImageIcon className="h-4 w-4 text-muted-foreground" /></span>}
        <Logo className="h-10 w-10" />
        <span className="min-w-0 truncate text-sm font-semibold">{name || "Operator name"}</span>
      </div>
      <p className="text-caption text-muted-foreground">Its people see it beside McSween Transport's logo. With no logo, McSween Transport's shows on its own.</p>
      {value && <Button type="button" size="sm" variant="ghost" disabled={uploading || disabled} onClick={() => onChange("")}>Remove logo</Button>}
    </div>
  );
}
