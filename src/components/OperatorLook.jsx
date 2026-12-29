import { useEffect } from "react";
import { useOperator } from "@/hooks/useOperator";
import { applyOperatorAccent } from "@/lib/operatorLook";
import { applyAppTheme } from "@/lib/appThemes";

// Applies the signed-in person's transport operator's whole-app theme and
// colour to the app (src/lib/appThemes.js, src/lib/operatorLook.js). Renders
// nothing. Until the operator has loaded, the theme this device last had stays
// (index.html puts it on before the app starts); signed out, it is forgotten.
export default function OperatorLook({ enabled = true, signedIn = enabled }) {
  const { operator } = useOperator({ enabled });
  const accent = enabled ? operator?.accent_color || "" : "";
  // null: not known yet, so leave the page as it is.
  const theme = !enabled ? "" : operator ? operator.app_theme || "" : null;
  useEffect(() => {
    if (theme !== null) applyAppTheme(theme, { remember: enabled || !signedIn });
    applyOperatorAccent(accent);
  }, [accent, theme, enabled, signedIn]);
  return null;
}
