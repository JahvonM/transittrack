import React, { useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorData } from "@/lib/requestError";

/** After the password: the 6-digit code from the person's authenticator app. */
export default function TwoStepCode() {
  const { checkUserAuth, logout } = useAuth();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 6) { setError("Type the 6 numbers from your authenticator app."); return; }
    setBusy(true); setError("");
    try {
      await base44.auth.twoStepSignIn(digits);
      await checkUserAuth();
    } catch (err) {
      setError(errorData(err).error || "That code didn't work. Check the time on your phone and try the newest code.");
      setCode("");
    } finally { setBusy(false); }
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-background p-6">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border border-border bg-card p-6" aria-labelledby="two-step-title">
        <ShieldCheck className="h-8 w-8 text-primary" aria-hidden="true" />
        <div>
          <h1 id="two-step-title" className="text-title font-bold">Enter your code</h1>
          <p className="mt-1 text-body-sm text-muted-foreground">Open your authenticator app and type the 6-digit code for McSween Transport.</p>
        </div>
        <Input aria-label="6-digit code" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={7} value={code}
          onChange={(e) => setCode(e.target.value)} className="h-12 text-center text-title tracking-[0.4em]" />
        {error && <p role="alert" className="text-body-sm text-danger">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Continue</Button>
        <button type="button" className="w-full text-body-sm font-semibold text-muted-foreground underline underline-offset-4" onClick={() => logout(true)}>Sign out</button>
      </form>
    </main>
  );
}
