import React, { useCallback, useEffect, useState } from "react";
import { Lock, Network } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { RemovalCodeDialog } from "@/components/admin/OperatorRemoval";
import { switchOperator, useOperator } from "@/hooks/useOperator";

// A main admin moves between transport operators (docs/operators.md): from
// the dashboard, the operator menu in the header, or Transport operators.
// Looking at another operator asks for the removal code every time (the
// server checks it, with the same wrong-try limit as closing one); going back
// to their own never does. The code is typed here and never kept.

const errorOf = (e) => e?.response?.data?.error || e?.data?.error || e?.message || "Something went wrong";

export function LookAtDialog({ operator, onOpenChange }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // null while asking whether a removal code is set.
  const [codeSet, setCodeSet] = useState(null);
  const [settingCode, setSettingCode] = useState(false);
  const check = useCallback(() => base44.functions.invoke("operators", { action: "code_status" })
    .then(({ data }) => setCodeSet(data?.set !== false))
    .catch(() => setCodeSet(true)), []);
  useEffect(() => {
    if (!operator) return;
    setCode(""); setError(""); setBusy(false); setCodeSet(null);
    check();
  }, [operator, check]);
  if (!operator) return null;
  const go = async (e) => {
    e.preventDefault();
    if (!code || busy) return;
    setBusy(true);
    setError("");
    // The console reloads looking at the operator; it stays open only if refused.
    try { await switchOperator(operator.id, code); }
    catch (err) { setError(errorOf(err)); setCode(""); setBusy(false); }
  };
  return (
    <>
      <Dialog open={!settingCode} onOpenChange={(open) => { if (!busy) onOpenChange(open); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Look at {operator.name}?</DialogTitle>
            <DialogDescription>
              Every list, map and count shows {operator.name}’s records until you go back to your own. It asks for your removal code each time.
            </DialogDescription>
          </DialogHeader>
          {codeSet === false ? (
            <div className="space-y-4">
              <p className="text-body-sm">This needs your removal code, and it isn’t set yet.</p>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
                <Button onClick={() => setSettingCode(true)}>Set your removal code</Button>
              </div>
            </div>
          ) : (
            <form onSubmit={go} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="look-at-code">Your removal code</Label>
                <Input
                  id="look-at-code"
                  type="password"
                  autoComplete="current-password"
                  autoFocus
                  value={code}
                  maxLength={64}
                  disabled={busy}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? "look-at-error" : undefined}
                  onChange={(e) => { setCode(e.target.value); setError(""); }}
                />
                {error && <p id="look-at-error" role="alert" className="text-caption text-danger">{error}</p>}
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
                <Button type="submit" disabled={busy || !code || codeSet === null}>{busy ? "Opening…" : `Look at ${operator.name}`}</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <RemovalCodeDialog open={settingCode} onOpenChange={setSettingCode} isSet={false} onSaved={() => { setCodeSet(null); check(); }} />
    </>
  );
}

// [lookAt(operator), dialog]: lookAt goes straight back to their own operator,
// or asks for the removal code for any other. Render the dialog once.
export function useLookAt(home = "") {
  const { toast } = useToast();
  const [pending, setPending] = useState(null);
  const lookAt = useCallback(async (operator) => {
    if (!operator) return;
    if (operator.id && operator.id !== home) { setPending(operator); return; }
    try { await switchOperator(""); }
    catch (e) { toast({ title: "Couldn't switch", description: errorOf(e), variant: "destructive" }); }
  }, [home, toast]);
  const dialog = <LookAtDialog operator={pending} onOpenChange={(open) => { if (!open) setPending(null); }} />;
  return [lookAt, dialog];
}

// Whose records this main admin is looking at, and their own operator's id
// ('' when their account has none: McSween Transport, the default).
export function operatorChoices(info) {
  const operators = (info?.operators || []).filter((o) => o.status !== "closed");
  const home = info?.home || operators.find((o) => o.is_default)?.id || "";
  const current = info?.viewing || home;
  return { operators, home, current };
}

// The dashboard's row of operators, for a main admin once there is more than
// one: tap one to look at it (with the removal code), or yours to go back.
export function OperatorPicker() {
  const info = useOperator();
  const { operators, home, current } = operatorChoices(info);
  const [lookAt, dialog] = useLookAt(home);
  if (!info.main_admin || operators.length < 2) return null;
  return (
    <section aria-labelledby="tt-operator-picker-title" className="tt-admin-operators flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-card px-4 py-3 sm:flex-row sm:items-center sm:gap-3">
      <h2 id="tt-operator-picker-title" className="flex shrink-0 items-center gap-2 text-body-sm font-semibold">
        <Network className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        Transport operators
      </h2>
      <ul className="flex min-w-0 flex-wrap gap-2" aria-label="Look at an operator">
        {operators.map((o) => {
          const here = o.id === current;
          const yours = o.id === home;
          const note = [yours && "Yours", o.status === "suspended" && "Paused"].filter(Boolean).join(" · ");
          return (
            <li key={o.id} className="min-w-0">
              <Button
                size="sm"
                variant={here ? "default" : "outline"}
                className="max-w-[16rem] gap-1.5"
                aria-current={here ? "true" : undefined}
                aria-label={here ? `${o.name}${note ? `, ${note}` : ""}: looking at it now` : yours ? `Back to ${o.name}, yours` : `Look at ${o.name}${note ? `, ${note}` : ""}: asks for your removal code`}
                onClick={here ? undefined : () => lookAt(o)}
              >
                {!here && !yours && <Lock className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />}
                <span className="truncate">{o.name}</span>
                {note && <span className="shrink-0 text-caption opacity-75">{note}</span>}
              </Button>
            </li>
          );
        })}
      </ul>
      {dialog}
    </section>
  );
}
