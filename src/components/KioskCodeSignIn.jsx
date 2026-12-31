import React, { useEffect, useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { codeFromHash } from "@/lib/signupKiosk";

// Sign in with the personal code a sign-up day iPad showed (like K7QM-4P2X).
// It works once; their company and pickup spot come with it.
export default function KioskCodeSignIn({ onSignedIn }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Scanned the QR on the iPad: the code comes in the link, already typed.
  useEffect(() => {
    const fromQr = codeFromHash(window.location.hash);
    if (!fromQr) return;
    try { window.history.replaceState(null, "", window.location.pathname + window.location.search); } catch { /* ignore */ }
    setCode(fromQr); setOpen(true);
  }, []);
  if (!open) return (
    <Button type="button" variant="outline" className="w-full h-auto min-h-12 py-2 whitespace-normal text-center text-sm font-medium" onClick={() => setOpen(true)}>
      <KeyRound className="w-4 h-4 mr-2" aria-hidden="true" /> I have a sign-up code
    </Button>
  );
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError("");
    try { await base44.auth.signInWithKioskCode(code); onSignedIn(); }
    catch (err) { setError(err?.response?.data?.error || "That code didn't work. Check it, or sign in with your email."); setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-2 rounded-xl border border-border p-3">
      <Label htmlFor="kiosk-code">Sign-up code</Label>
      <p className="text-sm text-muted-foreground">Your supervisor or the office gives you this code. It is not the same as the company QR code.</p>
      <Input id="kiosk-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="K7QM-4P2X"
        autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoComplete="one-time-code" className="h-12 font-mono tracking-widest" required />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" className="w-full h-12" disabled={busy || code.replace(/[^A-Za-z0-9]/g, "").length !== 8} disabledReason={code.replace(/[^A-Za-z0-9]/g, "").length !== 8 ? "Enter all 8 characters" : undefined}>
        {busy ? <Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden="true" /> : null} Sign in with this code
      </Button>
    </form>
  );
}
