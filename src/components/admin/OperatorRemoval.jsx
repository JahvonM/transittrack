import React, { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";

// Removing a transport operator (docs/operators.md): the owner's removal code,
// and closing, reopening or deleting an operator with it. The code is typed
// here and checked on the server; it is never shown, stored or sent back.

const errorOf = (e) => e?.response?.data?.error || e?.data?.error || e?.message || "Something went wrong";

// '' when the code may be used (the server checks the same).
export function codeProblem(code) {
  if (code.length < 6) return "Use at least 6 characters";
  if (code.length > 64) return "Use at most 64 characters";
  if (code.trim() !== code) return "Leave no spaces at the start or end";
  if (/^(.)\1+$/.test(code)) return "Don’t use the same character over and over";
  return "";
}

export function RemovalCodeDialog({ open, onOpenChange, isSet, onSaved }) {
  const { toast } = useToast();
  const [current, setCurrent] = useState("");
  const [code, setCode] = useState("");
  const [again, setAgain] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setCurrent(""); setCode(""); setAgain(""); } }, [open]);
  const problem = code ? codeProblem(code) : "";
  const mismatch = again && again !== code ? "The two don’t match" : "";
  const save = async () => {
    setSaving(true);
    try {
      await base44.functions.invoke("operators", { action: "set_code", code, ...(isSet ? { current_code: current } : {}) });
      toast({ title: isSet ? "Removal code changed" : "Removal code set", description: "Keep it somewhere only you can see it. Nobody can look it up, not even in the app." });
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast({ title: "Couldn't save the code", description: errorOf(e), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isSet ? "Change your removal code" : "Set your removal code"}</DialogTitle>
          <DialogDescription>
            Looking at another transport operator, and closing, reopening or deleting one, asks for this code. Only someone who knows it can use it or change it.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {isSet && (
            <div className="space-y-1.5">
              <Label htmlFor="removal-code-current">Current code</Label>
              <Input id="removal-code-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="removal-code-new">{isSet ? "New code" : "Code"}</Label>
            <Input id="removal-code-new" type="password" autoComplete="new-password" value={code} maxLength={64} onChange={(e) => setCode(e.target.value)} aria-describedby="removal-code-help" />
            <p id="removal-code-help" className={`text-caption ${problem ? "text-danger" : "text-muted-foreground"}`}>{problem || "At least 6 characters. Words, numbers or both."}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="removal-code-again">Type it again</Label>
            <Input id="removal-code-again" type="password" autoComplete="new-password" value={again} maxLength={64} onChange={(e) => setAgain(e.target.value)} />
            {mismatch && <p className="text-caption text-danger">{mismatch}</p>}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving || !code || !!problem || again !== code || (isSet && !current)}>{saving ? "Saving…" : "Save code"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const TEXT = {
  close: {
    title: (o) => `Close ${o.name}?`,
    lead: "Its admins, drivers and passengers can't sign in, and its tablets and office displays switch off. Its records are kept, so you can reopen it later.",
    button: "Close operator",
    done: (o, d) => ({ title: `${o.name} closed`, description: `${d.accounts} accounts and ${d.devices} tablets or displays switched off. Its records are kept.` }),
  },
  reopen: {
    title: (o) => `Reopen ${o.name}?`,
    lead: "The accounts, tablets and office displays closing switched off are switched back on.",
    button: "Reopen operator",
    done: (o, d) => ({ title: `${o.name} reopened`, description: `${d.accounts} accounts and ${d.devices} tablets or displays switched back on.` }),
  },
  delete: {
    title: (o) => `Delete ${o.name} and everything of it?`,
    lead: "This can't be undone. Its companies, buses, drivers, passengers, trips, tablets, records and its people's sign-ins are deleted for good.",
    button: "Delete everything",
    done: (o, d) => ({ title: `${o.name} deleted`, description: `${d.deleted} records deleted.${d.sign_ins_left ? ` ${d.sign_ins_left} sign-ins couldn't be removed yet.` : ""}` }),
  },
};

export function RemoveOperatorDialog({ operator, mode, onOpenChange, codeSet, onSetCode, onDone }) {
  const { toast } = useToast();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { setCode(""); setName(""); }, [operator, mode]);
  if (!operator || !mode) return null;
  const text = TEXT[mode];
  const deleting = mode === "delete";
  const nameOk = !deleting || name.trim().toLowerCase() === operator.name.trim().toLowerCase();
  const go = async () => {
    setSaving(true);
    try {
      const { data } = await base44.functions.invoke("operators", { action: mode, operator_id: operator.id, code, ...(deleting ? { confirm_name: name } : {}) });
      toast(text.done(operator, data || {}));
      onOpenChange(false);
      onDone();
    } catch (e) {
      toast({ title: "Couldn't do that", description: errorOf(e), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{text.title(operator)}</DialogTitle>
          <DialogDescription>{text.lead}</DialogDescription>
        </DialogHeader>
        {!codeSet ? (
          <div className="space-y-4">
            <p className="text-body-sm">This needs your removal code, and it isn't set yet.</p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button onClick={() => { onOpenChange(false); onSetCode(); }}>Set your removal code</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {deleting && (
              <div className="space-y-1.5">
                <Label htmlFor="remove-operator-name">Type <strong>{operator.name}</strong> to confirm</Label>
                <Input id="remove-operator-name" value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="remove-operator-code">Your removal code</Label>
              <Input id="remove-operator-code" type="password" autoComplete="current-password" value={code} maxLength={64} onChange={(e) => setCode(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button variant={mode === "reopen" ? "default" : "destructive"} onClick={go} disabled={saving || !code || !nameOk}>{saving ? "Working…" : text.button}</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
