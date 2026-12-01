import React, { useCallback, useEffect, useState } from "react";
import { Loader2, Mail, ShieldCheck } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorData } from "@/lib/requestError";
import { maskEmail, signedInRecently } from "@/lib/privacy";

// "Confirm it's you" before showing or exporting everyone's details: a code
// is emailed to the person signed in, and entering it signs them in afresh.
// For the next 30 minutes nothing more is asked.
//
// const { run, dialog } = useConfirmItsYou();
// run(() => setShowAll(true), "see everyone's email");  …  {dialog}
export function useConfirmItsYou() {
  const [pending, setPending] = useState(null); // { action, what }
  const run = useCallback(async (action, what) => {
    let at = null;
    try { at = await base44.auth.signedInAt(); } catch { /* ask */ }
    if (signedInRecently(at)) return action();
    setPending({ action, what });
    return undefined;
  }, []);
  const dialog = (
    <ConfirmItsYouDialog
      open={!!pending}
      what={pending?.what}
      onCancel={() => setPending(null)}
      onConfirmed={() => { const action = pending?.action; setPending(null); action?.(); }}
    />
  );
  return { run, dialog };
}

function ConfirmItsYouDialog({ open, what, onCancel, onConfirmed }) {
  const [step, setStep] = useState("send"); // send | code
  const [to, setTo] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (!open) return;
    setStep("send"); setCode(""); setProblem(""); setBusy(false);
  }, [open]);

  const send = async () => {
    setBusy(true); setProblem("");
    try {
      const { email } = await base44.auth.sendCheckCode();
      setTo(email);
      setStep("code");
    } catch (e) {
      setProblem(errorData(e).error || e?.message || "The code couldn't be sent. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const confirm = async (event) => {
    event?.preventDefault();
    if (!code.trim()) return;
    setBusy(true); setProblem("");
    try {
      await base44.auth.verifyCheckCode(code);
      onConfirmed();
    } catch (e) {
      setProblem(errorData(e).error || "That code didn't work. Check it, or send a new one.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" /> Confirm it's you</DialogTitle>
          <DialogDescription>
            To {what || "see everyone's details"}, we email a code to you. Once you've entered it, you won't be asked again for 30 minutes.
          </DialogDescription>
        </DialogHeader>
        {step === "send" ? (
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={onCancel} disabled={busy}>Not now</Button>
            <Button onClick={send} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Mail className="h-4 w-4" aria-hidden="true" />}
              {busy ? "Sending…" : "Email me a code"}
            </Button>
          </DialogFooter>
        ) : (
          <form onSubmit={confirm} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="confirm-code">Code sent to {maskEmail(to)}</Label>
              <Input id="confirm-code" inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={code}
                onChange={(e) => setCode(e.target.value.replace(/\s/g, ""))} autoFocus />
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={send} disabled={busy}>Send a new code</Button>
              <Button type="submit" disabled={busy || !code.trim()}>{busy ? "Checking…" : "Confirm"}</Button>
            </DialogFooter>
          </form>
        )}
        {problem && <p role="alert" className="text-body-sm text-danger">{problem}</p>}
      </DialogContent>
    </Dialog>
  );
}
