import React, { useCallback, useEffect, useState } from "react";
import { Archive, ArchiveRestore, Building2, CalendarCheck, Eye, ImageIcon, KeyRound, PauseCircle, PlayCircle, Plus, Receipt, Trash2, UserPlus } from "lucide-react";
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
import { AppThemePicker, OperatorColourPicker } from "@/components/admin/OperatorLookFields";
import { themeById } from "@/lib/appThemes";
import OperatorLogoPicker from "@/components/admin/OperatorLogoPicker";
import { RemovalCodeDialog, RemoveOperatorDialog } from "@/components/admin/OperatorRemoval";
import { addMonths, grenadaToday } from "../../../base44/shared/operatorBilling.ts";

// Admin → All tools → Transport operators (main admins; docs/operators.md).
// Each operator is a transport business with its own admins, buses, drivers,
// tablets, passengers and client companies. McSween Transport is the default.
// To set an operator up, look at it (everything added is then its), create
// its first admin in Users, or make an existing account its admin here.

const errorOf = (e) => e?.response?.data?.error || e?.message || "Try again.";
const dayText = (day) => (day ? new Date(day + "T12:00:00Z").toLocaleDateString([], { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
const money = (amount, currency) => (typeof amount === "number" ? `${currency || "XCD"} ${amount.toLocaleString([], { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "");
const BILLING_CHIP = {
  overdue: { tone: "danger", text: "Overdue" },
  due_soon: { tone: "warning", text: "Due soon" },
  paid: { tone: "success", text: "Paid" },
  none: { tone: "neutral", text: "No payment yet" },
};

// Plan, price and where bills go. Payments are taken outside the app; Record a
// month paid moves the paid-until day on.
function BillingForm({ operator, onOpenChange, onSaved }) {
  const { toast } = useToast();
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (operator) setForm({ plan_name: operator.plan_name || "", monthly_price: operator.monthly_price ?? "", currency: operator.currency || "XCD", billing_email: operator.billing_email || "", billing_note: operator.billing_note || "" });
  }, [operator]);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const save = async () => {
    setSaving(true);
    try {
      await base44.functions.invoke("operators", { action: "update", operator_id: operator.id, ...form, monthly_price: form.monthly_price === "" ? null : Number(form.monthly_price) });
      toast({ title: "Billing saved" });
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast({ title: "Couldn't save", description: errorOf(e), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={!!operator} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Billing for {operator?.name}</DialogTitle>
          <DialogDescription>What they pay McSween Transport. Payments are taken outside the app; record them here.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="billing-plan">Plan</Label>
            <Input id="billing-plan" value={form.plan_name || ""} maxLength={60} onChange={set("plan_name")} placeholder="Standard" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="billing-price">Monthly price</Label>
            <Input id="billing-price" type="number" min="0" step="0.01" inputMode="decimal" value={form.monthly_price ?? ""} onChange={set("monthly_price")} placeholder="500" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="billing-currency">Currency</Label>
            <Input id="billing-currency" value={form.currency || ""} maxLength={3} onChange={set("currency")} placeholder="XCD" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="billing-email">Bills go to</Label>
            <Input id="billing-email" type="email" value={form.billing_email || ""} onChange={set("billing_email")} placeholder="accounts@example.com" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="billing-note">Note</Label>
            <Input id="billing-note" value={form.billing_note || ""} maxLength={300} onChange={set("billing_note")} placeholder="Pays by bank transfer on the 1st" />
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function OperatorForm({ open, onOpenChange, operator, onSaved }) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [logo, setLogo] = useState("");
  // Its whole-app theme and colour (OperatorLookFields), for all its people.
  const [theme, setTheme] = useState("");
  const [accent, setAccent] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  useEffect(() => {
    if (!open) return;
    setName(operator?.name || ""); setLogo(operator?.logo_url || "");
    setTheme(operator?.app_theme || ""); setAccent(operator?.accent_color || "");
  }, [open, operator]);
  const save = async () => {
    setSaving(true);
    try {
      const { data } = await base44.functions.invoke("operators", operator
        ? { action: "update", operator_id: operator.id, name: name.trim(), logo_url: logo.trim(), app_theme: theme, accent_color: accent }
        : { action: "create", name: name.trim(), logo_url: logo.trim(), app_theme: theme, accent_color: accent });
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
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{operator ? `Change ${operator.name}` : "Add a transport operator"}</DialogTitle>
          <DialogDescription>Its admins see only its buses, drivers, tablets, passengers and companies.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="operator-name">Name</Label>
            <Input id="operator-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Island Shuttles" />
          </div>
          <OperatorLogoPicker name={name.trim()} value={logo} onChange={setLogo} onBusyChange={setUploading} disabled={saving} />
          <fieldset className="space-y-2">
            <legend className="text-body-sm font-semibold">App theme</legend>
            <p className="text-caption text-muted-foreground">The whole app for its people, with its colour on top. Sign-in, the website and the bus tablets stay McSween Transport's.</p>
            <AppThemePicker value={theme} onChange={setTheme} accent={accent} label="App theme" disabled={saving} />
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-body-sm font-semibold">Company colour</legend>
            <p className="text-caption text-muted-foreground">Its buttons and highlights. Its admins can change both later in Overview → Customise.</p>
            <OperatorColourPicker value={accent} onChange={setAccent} label="Company colour" disabled={saving} />
          </fieldset>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving || uploading || name.trim().length < 2}>{saving ? "Saving…" : operator ? "Save" : "Add operator"}</Button>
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
  const [billingFor, setBillingFor] = useState(null);
  const [codeSet, setCodeSet] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [removing, setRemoving] = useState(null); // { operator, mode: close | reopen | delete }

  const load = useCallback(async () => {
    setError("");
    try {
      const [{ data }, code] = await Promise.all([
        base44.functions.invoke("operators", { action: "list" }),
        base44.functions.invoke("operators", { action: "code_status" }).catch(() => ({ data: {} })),
      ]);
      setData(data);
      setCodeSet(code?.data?.set === true);
    }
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
  const markPaid = async (operator) => {
    const today = grenadaToday();
    const from = operator.paid_until && operator.paid_until > today ? operator.paid_until : today;
    if (!(await confirmAction({
      title: `Record a month paid for ${operator.name}?`,
      description: `They'll be paid until ${dayText(addMonths(from, 1))}.${operator.monthly_price != null ? ` That's ${money(operator.monthly_price, operator.currency)}.` : ""}`,
      confirmLabel: "Record payment",
    }))) return;
    try {
      const { data } = await base44.functions.invoke("operators", { action: "mark_paid", operator_id: operator.id, months: 1 });
      toast({ title: "Payment recorded", description: `Paid until ${dayText(data.operator?.paid_until)}` });
      load();
    } catch (e) { toast({ title: "Couldn't record it", description: errorOf(e), variant: "destructive" }); }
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
      <Panel title="Removal code" icon={KeyRound} description="Closing, reopening or deleting an operator asks for your own code."
        actions={<StatusChip tone={codeSet ? "success" : "warning"}>{codeSet ? "Set" : "Not set yet"}</StatusChip>}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-body-sm text-muted-foreground">{codeSet ? "Only someone who knows the code can use it or change it. Nobody can look it up." : "Set it now, so only you know it."}</p>
          <Button size="sm" variant="outline" onClick={() => setCodeOpen(true)}>{codeSet ? "Change code" : "Set your code"}</Button>
        </div>
      </Panel>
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
              actions={<StatusChip tone={o.status === "closed" ? "danger" : o.status === "suspended" ? "warning" : "success"}>{o.status === "closed" ? "Closed" : o.status === "suspended" ? "Paused" : "Active"}</StatusChip>}
            >
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-muted">
                  {o.logo_url ? <img src={o.logo_url} alt="" className="h-full w-full object-contain" /> : <ImageIcon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />}
                </span>
                <dl className="grid flex-1 grid-cols-3 gap-2 text-center">
                  <div><dt className="text-caption text-muted-foreground">Admins</dt><dd className="font-semibold">{o.admins ?? 0}</dd></div>
                  <div><dt className="text-caption text-muted-foreground">Companies</dt><dd className="font-semibold">{o.companies ?? 0}</dd></div>
                  <div><dt className="text-caption text-muted-foreground">Buses</dt><dd className="font-semibold">{o.buses ?? 0}</dd></div>
                  <div><dt className="text-caption text-muted-foreground">Drivers</dt><dd className="font-semibold">{o.drivers ?? 0}</dd></div>
                  <div><dt className="text-caption text-muted-foreground">Passengers</dt><dd className="font-semibold">{o.passengers ?? 0}</dd></div>
                  <div><dt className="text-caption text-muted-foreground">Trips this month</dt><dd className="font-semibold">{o.trips_this_month ?? 0}</dd></div>
                </dl>
              </div>
              <p className="mt-3 flex items-center gap-2 text-body-sm text-muted-foreground" data-testid="operator-look">
                {o.accent_color && <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-border" style={{ background: o.accent_color }} aria-hidden="true" />}
                <span>{themeById(o.app_theme) ? `${themeById(o.app_theme).label} theme` : "Each person picks their own theme"}{o.accent_color ? ", in its own colour" : ""}</span>
              </p>
              {!o.is_default && (
                <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-muted/60 px-3 py-2 text-body-sm">
                  <Receipt className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="font-medium">{o.plan_name || "No plan set"}{o.monthly_price != null ? ` · ${money(o.monthly_price, o.currency)} a month` : ""}</span>
                  <span className="text-muted-foreground">{o.paid_until ? `Paid until ${dayText(o.paid_until)}` : "No payment recorded"}</span>
                  <StatusChip tone={BILLING_CHIP[o.billing_state || "none"].tone} className="ml-auto">{BILLING_CHIP[o.billing_state || "none"].text}</StatusChip>
                </div>
              )}
              {o.status === "closed" ? (
              <div className="mt-4 space-y-3">
                <p className="text-body-sm text-muted-foreground">Closed{o.closed_at ? ` on ${dayText(String(o.closed_at).slice(0, 10))}` : ""}: its people can't sign in and its tablets are off. Its records are kept.</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => setRemoving({ operator: o, mode: "reopen" })}><ArchiveRestore className="mr-1.5 h-4 w-4" aria-hidden="true" /> Reopen</Button>
                  <Button size="sm" variant="destructive" onClick={() => setRemoving({ operator: o, mode: "delete" })}><Trash2 className="mr-1.5 h-4 w-4" aria-hidden="true" /> Delete everything</Button>
                </div>
              </div>
              ) : (
              <div className="mt-4 flex flex-wrap gap-2">
                <Button size="sm" variant={viewing === o.id ? "secondary" : "default"} disabled={viewing === o.id} onClick={() => look(o)}>
                  <Eye className="mr-1.5 h-4 w-4" aria-hidden="true" /> {viewing === o.id ? "Looking at this" : "Look at this operator"}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setAdminFor(o)}><UserPlus className="mr-1.5 h-4 w-4" aria-hidden="true" /> Add an admin</Button>
                <Button size="sm" variant="outline" onClick={() => setEditing(o)}>Change</Button>
                {!o.is_default && <Button size="sm" variant="outline" onClick={() => setBillingFor(o)}><Receipt className="mr-1.5 h-4 w-4" aria-hidden="true" /> Billing</Button>}
                {!o.is_default && <Button size="sm" variant="outline" onClick={() => markPaid(o)}><CalendarCheck className="mr-1.5 h-4 w-4" aria-hidden="true" /> Record a month paid</Button>}
                {!o.is_default && (o.status === "suspended"
                  ? <Button size="sm" variant="outline" onClick={() => setStatus(o, "active")}><PlayCircle className="mr-1.5 h-4 w-4" aria-hidden="true" /> Switch back on</Button>
                  : <Button size="sm" variant="outline" onClick={() => setStatus(o, "suspended")}><PauseCircle className="mr-1.5 h-4 w-4" aria-hidden="true" /> Pause</Button>)}
                {!o.is_default && <Button size="sm" variant="outline" className="text-danger" onClick={() => setRemoving({ operator: o, mode: "close" })}><Archive className="mr-1.5 h-4 w-4" aria-hidden="true" /> Close</Button>}
              </div>
              )}
            </Panel>
          ))}
        </div>
      )}
      <OperatorForm open={editing !== null} onOpenChange={(v) => !v && setEditing(null)} operator={editing?.id ? editing : null} onSaved={load} />
      <MakeAdminForm operator={adminFor} onOpenChange={(v) => !v && setAdminFor(null)} onSaved={load} />
      <BillingForm operator={billingFor} onOpenChange={(v) => !v && setBillingFor(null)} onSaved={load} />
      <RemovalCodeDialog open={codeOpen} onOpenChange={setCodeOpen} isSet={codeSet} onSaved={load} />
      <RemoveOperatorDialog operator={removing?.operator} mode={removing?.mode} codeSet={codeSet} onSetCode={() => setCodeOpen(true)}
        onOpenChange={(v) => !v && setRemoving(null)} onDone={load} />
    </div>
  );
}
