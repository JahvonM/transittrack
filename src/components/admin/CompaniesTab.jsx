import { toast } from "@/components/ui/use-toast";
import React, { useState } from "react";
import { useSearchParams } from "react-router-dom";
import CompanyWorkspace from "./CompanyWorkspace";
import { confirmAction } from "@/components/ConfirmHost";
import CompanyJoinQr from "@/components/CompanyJoinQr";
import EmptyState from "@/components/EmptyState";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { PageActions, PageIntro, StatusChip } from "@/components/admin/kit";
import { Card, CardContent } from "@/components/ui/card";
import { Copy, Check, Eye, EyeOff, KeyRound, Pencil, Plus, Trash2 } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { maskCode } from "@/lib/privacy";
import CompanyEditDialog from "@/components/CompanyEditDialog";
import CreateCompanyForm from "@/components/admin/CreateCompanyForm";

// Plain names for what a removed company left behind.
const KINDS = {
  Vehicle: ["vehicle", "vehicles"], Route: ["route", "routes"], Driver: ["driver", "drivers"],
  CompanyMembership: ["membership", "memberships"], CompanyAccessGrant: ["access grant", "access grants"],
  Contact: ["contact", "contacts"], KioskDevice: ["tablet", "tablets"], DeviceCredential: ["tablet key", "tablet keys"],
  VerificationGrant: ["sign-in grant", "sign-in grants"], DriverPinCredential: ["driver PIN", "driver PINs"],
  NfcCard: ["card", "cards"], User: ["user", "users"], CardHolder: ["card holder", "card holders"],
  PassengerAccessCredential: ["passenger code", "passenger codes"], PassengerOneTimeCredential: ["one-time code", "one-time codes"],
  PhoneUnlock: ["phone unlock code", "phone unlock codes"], Trip: ["job", "jobs"], Incident: ["incident", "incidents"],
  Inspection: ["inspection", "inspections"], Broadcast: ["dispatch message", "dispatch messages"],
  GroupMessage: ["chat message", "chat messages"], Workplace: ["workplace", "workplaces"],
  LostItemReport: ["lost item report", "lost item reports"], Fault: ["fault", "faults"], DriverShift: ["shift", "shifts"],
};
const countOf = (type, n) => { const [one, many] = KINDS[type] || [type, type]; return `${n} ${n === 1 ? one : many}`; };
const listOf = (counts = {}) => Object.entries(counts).map(([type, n]) => countOf(type, n)).join(", ");

// A removed company's history: tick the kinds to delete, then Delete selected
// (functions companyHistoryCleanup). Still-linked records use Recover instead.
function HistoryCleanup({ row, onDeleted }) {
  const [picked, setPicked] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const kinds = Object.entries(row.history || {});
  const toggle = (type) => setPicked((prev) => { const next = new Set(prev); next.has(type) ? next.delete(type) : next.add(type); return next; });
  const all = picked.size === kinds.length;
  const del = async () => {
    const types = [...picked];
    const what = types.map((t) => countOf(t, row.history[t])).join(", ");
    if (!(await confirmAction({ title: `Delete ${what}?`, description: `They are left over from ${row.company_name || "a removed company"} and give no access to anything. This deletes them for good${types.includes("Trip") ? ", including from billing and reports" : ""}.`, confirmLabel: "Delete for good" }))) return;
    setBusy(true);
    try {
      const { data } = await base44.functions.invoke("companyHistoryCleanup", { company_id: row.company_id, types });
      if (data?.error) throw new Error(data.error);
      toast({ title: "Deleted", description: listOf(data.deleted) || "Nothing was left to delete." });
      setPicked(new Set());
      onDeleted(types);
    } catch (error) { toast({ title: "Couldn't delete all of it", description: error?.response?.data?.error || error.message, variant: "destructive" }); }
    finally { setBusy(false); }
  };
  if (!kinds.length) return null;
  return (
    <fieldset className="space-y-2" disabled={busy}>
      <legend className="text-muted-foreground">History left behind. It gives no access to anything. Tick what to delete:</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {kinds.map(([type, n]) => (
          <label key={type} className="inline-flex items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={picked.has(type)} onChange={() => toggle(type)} />
            {countOf(type, n)}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => setPicked(all ? new Set() : new Set(kinds.map(([t]) => t)))}>{all ? "Clear all" : "Select all"}</Button>
        <Button size="sm" variant="outline" className="text-danger" disabled={!picked.size || busy} disabledReason={!picked.size ? "Select at least one first" : undefined} onClick={del}><Trash2 className="h-4 w-4" aria-hidden="true" /> {busy ? "Deleting…" : "Delete selected"}</Button>
      </div>
    </fieldset>
  );
}

export default function CompaniesTab({ companies, onChange }) {
  const [params, setParams] = useSearchParams();
  const selected = companies.find(c => c.id === params.get("company"));
  const requestedTab = params.get("companyTab");
  const tab = ["overview","people","transport","pickups"].includes(requestedTab) ? requestedTab : "overview";
  const selectCompany = (id, section = "overview") => { const next = new URLSearchParams(params); if(id) { next.set("company", id); next.set("companyTab", section); } else { next.delete("company"); next.delete("companyTab"); } setParams(next); };
  const [copied, setCopied] = useState(null);
  const [editing, setEditing] = useState(null);
  const [issuing, setIssuing] = useState(null);
  const [orphans, setOrphans] = useState(null);
  const [recovering, setRecovering] = useState(false);
  const findOrphans = async () => {
    setRecovering(true);
    try {
      const {data} = await base44.functions.invoke('companyCleanupPreview', {action:'orphans'});
      if (data?.error) throw new Error(data.error);
      setOrphans(data.orphans);
    } catch(error) { toast({title:'Could not check unassigned records',description:error.message,variant:'destructive'}); }
    finally { setRecovering(false); }
  };
  const recover = async (companyId) => {
    if (!(await confirmAction({title:'Recover records from a removed company?',description:'Keep drivers, vehicles and routes as unassigned records and revoke the former company’s access.',confirmLabel:'Recover records'}))) return;
    setRecovering(true);
    try {
      const {data} = await base44.functions.invoke('deleteCompanySafely', {company_id:companyId,action:'recover'});
      if (data?.error) throw new Error(data.error);
      toast({title:'Records recovered',description:'Retained assets are available for reassignment.'});
      // Its history stays listed: that is kept on purpose.
      setOrphans(rows=>rows.map(row=>row.company_id===companyId?{...row,counts:{}}:row)
        .filter(row=>Object.keys(row.counts||{}).length||Object.keys(row.history||{}).length));
      onChange();
    } catch(error) { toast({title:'Recovery failed',description:error.message,variant:'destructive'}); }
    finally { setRecovering(false); }
  };

  // Join codes stay hidden until the eye is pressed; Copy works either way.
  const [shownCodes, setShownCodes] = useState(() => new Set());
  const toggleCode = (id) => setShownCodes((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const [adding, setAdding] = useState(false);
  const copy = (code) => {
    navigator.clipboard.writeText(code || "");
    setCopied(code);
    setTimeout(() => setCopied(null), 1500);
  };
  const remove = async (id) => {
    if (!(await confirmAction({title:"Delete this company?",description:"The company will be detached from drivers, vehicles and routes; access will be revoked before deletion.",confirmLabel:"Delete company",hold:true}))) return;
    try {
      const response = await base44.functions.invoke("deleteCompanySafely", {company_id:id});
      if (response.data?.error) throw new Error(response.data.error);
      toast({title:"Company removed",description:"Linked records were retained and company access revoked."});
      onChange();
    } catch(error) { toast({title:"Could not delete company",description:error.message,variant:"destructive"}); }
  };

  if (selected) return <CompanyWorkspace key={selected.id} company={selected} tab={tab} onTab={value=>selectCompany(selected.id,value)} onBack={()=>selectCompany(null)} onChange={onChange}/>;

  return (
    <div className="space-y-4">
      <PageActions>
        <Button size="sm" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add company</Button>
      </PageActions>
      <PageIntro>Open a company to manage its people, transport, workplace, and pickup planning.</PageIntro>
      <div className="rounded-xl border bg-card p-4 space-y-3">
        <Button variant="outline" disabled={recovering} onClick={findOrphans}>{recovering ? 'Checking records…' : 'Find records from removed companies'}</Button>
        {orphans?.length === 0 && <p className="text-sm text-muted-foreground">Nothing is left from removed companies.</p>}
        {orphans?.map(row=>(
          <div key={row.company_id} className="space-y-2 rounded-lg border p-3 text-sm">
            <p className="font-medium">{row.company_name ? `${row.company_name} (removed)` : "A removed company"}</p>
            {Object.keys(row.counts||{}).length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>Still linked: {listOf(row.counts)}</span>
                <Button size="sm" disabled={recovering} onClick={()=>recover(row.company_id)}>Recover records</Button>
              </div>
            )}
            <HistoryCleanup row={row} onDeleted={types=>setOrphans(rows=>rows
              .map(r=>r.company_id===row.company_id?{...r,history:Object.fromEntries(Object.entries(r.history||{}).filter(([t])=>!types.includes(t)))}:r)
              .filter(r=>Object.keys(r.counts||{}).length||Object.keys(r.history||{}).length))} />
          </div>
        ))}
      </div>
      <div className="space-y-2">
        {companies.length === 0 && (
          <div className="border rounded-2xl"><EmptyState text="No companies yet." /></div>
        )}
        {companies.map((c) => (
          <Card key={c.id}>
            <CardContent className="flex flex-wrap items-center gap-3 py-4">
              {c.logo_url && <img src={c.logo_url} alt={`${c.name} logo`} loading="lazy" decoding="async" className="w-14 h-14 p-1 rounded-xl object-contain bg-white shrink-0" />}
              <div className="flex-1 min-w-[200px]">
                <button type="button" onClick={()=>selectCompany(c.id)} className="text-left font-semibold text-primary hover:underline">{c.name}</button>
                <div className="text-xs text-muted-foreground mt-0.5 flex flex-wrap gap-1">
                  {(c.service_types || []).map((t) => (
                    <StatusChip key={t} tone="neutral" dot={false} className="capitalize">
                      {t.replace("_", " ")}
                    </StatusChip>
                  ))}
                </div>
                {c.phone && <div className="text-xs text-muted-foreground mt-1">{c.phone}</div>}
              </div>
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg border bg-muted/40">
                <KeyRound className="w-4 h-4 text-primary" />
                <div>
                  <div className="text-caption text-muted-foreground">Access code</div>
                  <div className="font-mono font-bold tracking-[0.2em]">{c.access_code ? (shownCodes.has(c.id) ? c.access_code : maskCode(c.access_code)) : "—"}</div>
                </div>
                {c.access_code && (
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => toggleCode(c.id)} aria-pressed={shownCodes.has(c.id)}
                    aria-label={`${shownCodes.has(c.id) ? "Hide" : "Show"} access code for ${c.name}`} title={shownCodes.has(c.id) ? "Hide code" : "Show code"}>
                    {shownCodes.has(c.id) ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </Button>
                )}
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => copy(c.access_code)} aria-label={`Copy access code for ${c.name}`} title="Copy code">
                  {copied === c.access_code ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </Button>
              </div>
              <Button onClick={()=>selectCompany(c.id)}>Open company</Button>
              <CompanyJoinQr code={c.access_code} companyName={c.name} />
              <Button variant="outline" size="sm" disabled={issuing === c.id} onClick={async () => {
                setIssuing(c.id);
                try {
                  const res = await base44.functions.invoke("manageAccessCodes", { action: "issue_company", company_id: c.id });
                  toast({ title: "Company join code", description: res.data.code });
                  onChange();
                } catch (error) { toast({ title: "Could not issue code", description: error.message, variant: "destructive" }); }
                finally { setIssuing(null); }
              }}>Get code</Button>
              <Button variant="outline" size="sm" onClick={() => setEditing(c)}>
                <Pencil className="w-4 h-4 mr-1.5" />Edit
              </Button>
              <Button variant="ghost" size="icon" onClick={() => remove(c.id)} aria-label={`Delete ${c.name}`} title="Delete company">
                <Trash2 className="w-4 h-4 text-destructive" />
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
      <Sheet open={adding} onOpenChange={setAdding}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
          <SheetHeader className="pb-2 text-left">
            <SheetTitle>Add a company</SheetTitle>
            <SheetDescription>Its name, logo and phones. Its people, buses and routes are added once it's made.</SheetDescription>
          </SheetHeader>
          <CreateCompanyForm inSheet onChange={onChange} onCreated={() => setAdding(false)} />
        </SheetContent>
      </Sheet>
      <CompanyEditDialog
        company={editing}
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        onSaved={onChange}
      />
    </div>
  );
}