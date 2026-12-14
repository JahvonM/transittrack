import { useEffect } from "react";
import { useOperator } from "@/hooks/useOperator";
import { applyOperatorAccent } from "@/lib/operatorLook";

// Applies the signed-in person's transport operator's colour to the app
// (src/lib/operatorLook.js). Renders nothing.
export default function OperatorLook({ enabled = true }) {
  const { operator } = useOperator({ enabled });
  const accent = enabled ? operator?.accent_color || "" : "";
  useEffect(() => { applyOperatorAccent(accent); }, [accent]);
  return null;
}
