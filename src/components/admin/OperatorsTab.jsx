import React, { useCallback, useEffect, useState } from "react";
import { Building2, Eye, ImageIcon, PauseCircle, PlayCircle, Plus, UserPlus } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { EmptyState, PageActions, PageIntro, Panel, StatusChip } from "@/components/admin/kit";
import { confirmAction } from "@/components/ConfirmHost";
import BusLoader from "@/components/BusLoader";
import { switchOperator } from "@/hooks/useOperator";

// Admin → All tools → Transport operators (main admins; docs/operators.md).
// Each operator is a transport business with its own admins, buses, drivers,
// tablets, passengers and client companies. McSween Transport is the default.
// To set an operator up, look at it (everything added is then its), create
// its first admin in Users, or make an existing account its admin here.

const errorOf = (e) => e?.response?.data?.error || e?.message || "Try again.";

function OperatorForm({ open, onOpenChange, operator, onSaved }) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [logo, setLogo] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setName(operator?.name || ""); setLogo(operator?.logo_url || ""); } }, [open, operator]);
  const save = async () => {
    setSaving(true);
    try {
      const { data } = await base44.functions.invoke("operators", operator
        ? { action: "update", operator_id: operator.id, name: name.trim(), logo_url: logo.trim() }
        : { action: "create", name: name.trim(), logo_url: logo.trim() });
      toast({ title: operator ? "Operator saved" : `${data.operator?.name || "Operator"} added` });
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast({ title: "Couldn't save", description: errorOf(e), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{operator ? `Change ${operator.name}` : "Add a transport operator"}</DialogTitle>
          <DialogDescription>Its admins see only its buses, drivers, tablets, passengers and companies.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="operator-name">Name</Label>
            <Input id="operator-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Island Shuttles" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="operator-logo">Logo link (optional)</Label>
            <Input id="operator-logo" value={logo} maxLength={1000} onChange={(e) => setLogo(e.target.value)} placeholder="https://…/logo.png" />
            <p className="text-caption text-muted-foreground">Shown in the app's logo spots for its people. Empty: McSween Transport's logo.</p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving || name.trim().length < 2}>{saving ? "Saving…" : operator ? "Save" : "Add operator"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function MakeAdminForm({ operator, onOpenChange, onSaved }) {
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (operator) setEmail(""); }, [operator]);
  const save = async () => {
    setSaving(true);
    try {
      const { data } = await base44.functions.invoke("operators", { action: "make_admin", operator_id: operator.id, email: email.trim() });
      toast({ title: `Now an admin of ${operator.name}`, description: data.emailed ? "They've been emailed." : undefined });
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast({ title: "Couldn't make them an admin", description: errorOf(e), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={!!operator} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add an admin to {operator?.name}</DialogTitle>
          <DialogDescription>
            For someone who already has an account. For someone new, choose Look at this operator, then create their account in Users as an Admin.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="operator-admin-email">Their email</Label>
            <Input id="operator-admin-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving || !email.includes("@")}>{saving ? "Saving…" : "Make admin"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function OperatorsTab() {
  const { toast } = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // null: closed · {}: new · operator
  const [adminFor, setAdminFor] = useState(null);

  const load = useCallback(async () => {
    setError("");
    try { const { data } = await base44.functions.invoke("operators", { action: "list" }); setData(data); }
    catch (e) { setError(errorOf(e)); setData({ operators: [] }); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const setStatus = async (operator, status) => {
    if (status === "suspended" && !(await confirmAction({
      title: `Pause ${operator.name}?`,
      description: "Its admins and mechanics can't open the office screens until you switch it back on. Its buses, tablets and passengers keep working.",
      confirmLabel: "Pause",
      destructive: true,
    }))) return;
    try {
      await base44.functions.invoke("operators", { action: "update", operator_id: operator.id, status });
      toast({ title: status === "suspended" ? `${operator.name} paused` : `${operator.name} is active` });
      load();
    } catch (e) { toast({ title: "Couldn't change it", description: errorOf(e), variant: "destructive" }); }
  };
  const look = async (operator) => {
    try { await switchOperator(operator.id === data?.home ? "" : operator.id); }
    catch (e) { toast({ title: "Couldn't switch", description: errorOf(e), variant: "destructive" }); }
  };

  if (!data) return <BusLoader label="Loading operators" />;
  const operators = data.operators || [];
  const viewing = data.viewing || data.home || "";
  return (
    <div className="space-y-6">
      <PageIntro>
        Each transport operator has its own admins, buses, drivers, tablets, passengers and client companies, and sees only its own.
        McSween Transport stays the brand at sign-in, in the app stores and on the website.
      </PageIntro>
      <PageActions>
        <Button onClick={() => setEditing({})}><Plus className="mr-2 h-4 w-4" aria-hidden="true" /> Add operator</Button>
      </PageActions>
      {error && <p role="alert" className="text-body-sm text-danger">{error}</p>}
      {!operators.length ? (
        <EmptyState icon={Building2} title="No operators yet">Add one to give another transport business its own place in TransitTrack.</EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {operators.map((o) => (
            <Panel
              key={o.id}
              title={o.name}
              icon={Building2}
              description={o.is_default ? "Default operator (the platform owner)" : undefined}
              actions={<StatusChip tone={o.status === "suspended" ? "warning" : "success"}>{o.status === "suspended" ? "Paused" : "Active"}</StatusChip>}
            >
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-muted">
                  {o.logo_url ? <img src={o.logo_url} alt="" className="h-full w-full object-contain" /> : <ImageIcon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />}
                </span>
                <dl className="grid flex-1 grid-cols-3 gap-2 text-center">
                  <div><dt className="text-caption text-muted-foreground">Admins</dt><dd className="font-semibold">{o.admins ?? 0}</dd></div>
                  <div><dt className="text-caption text-muted-foreground">Companies</dt><dd className="font-semibold">{o.companies ?? 0}</dd></div>
                  <div><dt className="text-caption text-muted-foreground">Buses</dt><dd className="font-semibold">{o.buses ?? 0}</dd></div>
                </dl>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button size="sm" variant={viewing === o.id ? "secondary" : "default"} disabled={viewing === o.id} onClick={() => look(o)}>
                  <Eye className="mr-1.5 h-4 w-4" aria-hidden="true" /> {viewing === o.id ? "Looking at this" : "Look at this operator"}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setAdminFor(o)}><UserPlus className="mr-1.5 h-4 w-4" aria-hidden="true" /> Add an admin</Button>
                <Button size="sm" variant="outline" onClick={() => setEditing(o)}>Change</Button>
                {!o.is_default && (o.status === "suspended"
                  ? <Button size="sm" variant="outline" onClick={() => setStatus(o, "active")}><PlayCircle className="mr-1.5 h-4 w-4" aria-hidden="true" /> Switch back on</Button>
                  : <Button size="sm" variant="outline" onClick={() => setStatus(o, "suspended")}><PauseCircle className="mr-1.5 h-4 w-4" aria-hidden="true" /> Pause</Button>)}
              </div>
            </Panel>
          ))}
        </div>
      )}
      <OperatorForm open={editing !== null} onOpenChange={(v) => !v && setEditing(null)} operator={editing?.id ? editing : null} onSaved={load} />
      <MakeAdminForm operator={adminFor} onOpenChange={(v) => !v && setAdminFor(null)} onSaved={load} />
    </div>
  );
}
