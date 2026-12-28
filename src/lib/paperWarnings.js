import { paperWarningText } from "../../base44/shared/documentExpiry.ts";

// After a shift starts: the bus's and the driver's papers that have expired or
// end within 7 days (driverSession start_shift, driverPhone claim_bus). A
// warning toast; the shift has started either way.
export function showPaperWarnings(toast, warnings) {
  if (!Array.isArray(warnings) || !warnings.length) return false;
  const expired = warnings.some((w) => w.state === "expired");
  toast({
    title: expired ? "Papers have expired" : "Papers end soon",
    description: `${warnings.map(paperWarningText).join(". ")}. Tell the office.`,
    variant: expired ? "destructive" : undefined,
    duration: 15000,
  });
  return true;
}
