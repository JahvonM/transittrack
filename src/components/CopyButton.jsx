import React, { useEffect, useRef, useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

// Copies `value` and says so: the label flips to "Copied" with a check and a
// soft buzz for two seconds, or shakes if the browser refused.
export default function CopyButton({ value, label = "Copy", copiedLabel = "Copied", onCopied, children, ...props }) {
  const [status, setStatus] = useState("idle");
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(String(value ?? ""));
      setStatus("success");
      onCopied?.();
    } catch { setStatus("error"); }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus("idle"), 2000);
  };
  return (
    <Button type="button" variant="outline" size="sm" {...props} status={status} onClick={copy} aria-live="polite">
      {status === "success" ? copiedLabel : (children ?? <><Copy aria-hidden="true" />{label}</>)}
    </Button>
  );
}
