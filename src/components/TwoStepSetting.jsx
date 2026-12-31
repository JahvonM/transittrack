import React, { useEffect, useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { confirmAction } from "@/components/ConfirmHost";
import { useToast } from "@/components/ui/use-toast";
import { errorData } from "@/lib/requestError";

/**
 * Account → Two-step sign-in (office accounts): set up an authenticator app
 * (Google Authenticator, Microsoft Authenticator, 1Password…) so signing in
 * needs its 6-digit code as well as the password.
 */
export default function TwoStepSetting() {
  const { toast } = useToast();
  const [factors, setFactors] = useState(null);
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = () => base44.auth.twoStepFactors?.().then(setFactors).catch(() => setFactors([]));
  useEffect(() => { load(); }, []);
  if (!base44.auth.twoStepFactors || factors === null) return null;
  const on = factors.length > 0;

  const start = async () => {
    setBusy(true); setError("");
    try { setSetup(await base44.auth.twoStepEnroll()); setCode(""); }
    catch (e) { setError(errorData(e).error || "Couldn't start. Try again."); }
    finally { setBusy(false); }
  };
  const confirm = async (e) => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      await base44.auth.twoStepVerify(setup.id, code);
      setSetup(null);
      await load();
      toast({ title: "Two-step sign-in is on", description: "Next time you sign in, have your authenticator app ready." });
    } catch (err) {
      setError(errorData(err).error || "That code didn't work. Try the newest code.");
    } finally { setBusy(false); }
  };
  const remove = async (f) => {
    if (!(await confirmAction({ title: "Turn off two-step sign-in?", description: "Signing in will only need your password again.", confirmLabel: "Turn off", destructive: true }))) return;
    setBusy(true);
    try { await base44.auth.twoStepRemove(f.id); await load(); toast({ title: "Two-step sign-in is off" }); }
    catch (e) { toast({ title: "Couldn't turn it off", description: errorData(e).error || e.message, variant: "destructive" }); }
    finally { setBusy(false); }
  };

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-base"><ShieldCheck className="h-4 w-4" aria-hidden="true" />Two-step sign-in</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">{on ? "On. Signing in needs your password and the 6-digit code from your authenticator app." : "Protect this office account with a code from an authenticator app on your phone, as well as your password. A stolen password alone then isn't enough."}</p>
        {on && !setup && factors.map((f) => (
          <div key={f.id} className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2">
            <span>{f.name}</span>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => remove(f)}>Turn off</Button>
          </div>
        ))}
        {!on && !setup && <Button onClick={start} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Set up</Button>}
        {setup && (
          <form onSubmit={confirm} className="space-y-3 rounded-xl border p-3" aria-label="Set up two-step sign-in">
            <ol className="list-decimal space-y-1 pl-5">
              <li>Open an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…).</li>
              <li>Scan this code, or type the key below.</li>
              <li>Type the 6-digit code it shows.</li>
            </ol>
            {setup.qr && <img src={setup.qr} alt="Code to scan with your authenticator app" className="h-44 w-44 rounded-lg bg-white p-2" />}
            <p className="break-all font-mono text-xs" aria-label="Key to type">{setup.secret}</p>
            <Input aria-label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} className="max-w-[10rem] text-center tracking-[0.3em]" />
            <div className="flex gap-2">
              <Button type="submit" disabled={busy || code.replace(/\D/g, "").length !== 6}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Turn on</Button>
              <Button type="button" variant="ghost" onClick={() => setSetup(null)}>Cancel</Button>
            </div>
          </form>
        )}
        {error && <p role="alert" className="text-danger">{error}</p>}
      </CardContent>
    </Card>
  );
}
