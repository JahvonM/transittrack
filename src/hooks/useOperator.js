import { useCallback, useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";

// The transport operator the signed-in person works in (docs/operators.md),
// from the operators function: its name and logo for the app's logo slots,
// and for a main admin the operator they are looking at and every operator
// to switch to. Asked once per page load and shared by every screen.

let cached = null;
let pending = null;
const listeners = new Set();

async function load(force = false) {
  if (cached && !force) return cached;
  if (pending && !force) return pending;
  pending = base44.functions.invoke("operators", { action: "current" })
    .then(({ data }) => (cached = data || {}))
    .catch(() => (cached = cached || {}))
    .finally(() => { pending = null; });
  const value = await pending;
  listeners.forEach((fn) => fn(value));
  return value;
}

// The dashboard picture this person sees: their own if they saved one (only
// they see it), else their operator's, else '' (the app's own).
export const bannerOf = (state) => state?.my_banner || state?.operator?.banner_url || "";

export function resetOperatorCache() {
  cached = null;
}

export function useOperator({ enabled = true } = {}) {
  const [state, setState] = useState(cached || {});
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    const update = (value) => { if (live) setState(value || {}); };
    listeners.add(update);
    load().then(update);
    return () => { live = false; listeners.delete(update); };
  }, [enabled]);
  const refresh = useCallback(() => load(true), []);
  return { ...state, banner: bannerOf(state), refresh };
}

// A main admin looks at another operator, with the removal code each time
// ('' goes back to their own and needs none). The whole console reloads, so
// every list, map and count shows that operator's records.
export async function switchOperator(operatorId, code = "") {
  await base44.functions.invoke("operators", { action: "switch", operator_id: operatorId || "", ...(operatorId ? { code } : {}) });
  resetOperatorCache();
  window.location.reload();
}
