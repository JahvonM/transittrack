import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Checkbox } from "@/components/ui/checkbox";
import { confirmAction } from "@/components/ConfirmHost";
import { base44 } from "@/api/base44Client";
import AppLayout from "@/components/AppLayout";
import PullToRefresh from "@/components/PullToRefresh";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BellOff, Clock, Users, MessageCircle, Plus, Pencil, Trash2, Nfc, Search, MapPin } from "lucide-react";
import { useToast } from "@/components/ui/use-toast";
import { EmptyState, FocusNote, PageActions, Segmented, StatusChip } from "@/components/admin/kit";
import PassengerPanel from "@/components/admin/PassengerPanel";
import useAdminFocus from "@/hooks/useAdminFocus";
import { cn } from "@/lib/utils";
import PassengerPickupDialog from "@/components/directory/PassengerPickupDialog";
import ContactFormDialog from "@/components/directory/ContactFormDialog";
import { useAuth } from "@/lib/AuthContext";
import { loadCardDirectory } from "@/lib/cardDirectory";
import { adminLoadProblem } from "@/lib/adminLoader";
import BusLoader from "@/components/BusLoader";

// "staff" in the data = people from client companies who ride the buses.
const TYPE_LABEL = { all: "All", staff: "Company passengers", passenger: "Other passengers" };
const NO_BUS = "__none__";

export default function StaffDirectory() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  const { toast } = useToast();
  const [contacts, setContacts] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [assignableCompanies, setAssignableCompanies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [filter, setFilter] = useState("all");
  const [companyFilter, setCompanyFilter] = useState("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [busyKey, setBusyKey] = useState("");
  const [pickupPerson, setPickupPerson] = useState(null);
  // The passenger picked here, in Card issuing, Card designer or the Sign-in
  // log: outlined in the list, and their panel opens when you arrive here.
  const [personFocus, setPersonFocus] = useAdminFocus("person");
  const [panelOpen, setPanelOpen] = useState(() => !!personFocus);

  const load = async () => {
    try {
      // The company list is only for "Assign company": if it can't load, the
      // directory still shows, with no companies to assign until a refresh.
      const [data, companyRows] = await Promise.all([loadCardDirectory(base44, "directory"), user?.role === "admin" ? base44.entities.Company.list("name", 1000).catch(() => []) : Promise.resolve([])]);
      setAssignableCompanies(companyRows || []);
      setLoadError(null);
      setContacts((data?.people || []).map(p => ({ ...p, type: p.directory_type || (p.company_id ? "staff" : "passenger") })));
      setVehicles(data?.vehicles || []);
    } catch (error) { setLoadError(adminLoadProblem([error])); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  // Put this passenger on a bus (or take them off one). Their card list is
  // sent to that bus's boarding tablet, so the driver sees them on board.
  const assignBus = async (c, vehicleId) => {
    setBusyKey(c.key);
    try {
      const res = await base44.functions.invoke("nfcCards", { action: "set_bus", person_key: c.key, vehicle_id: vehicleId === NO_BUS ? "" : vehicleId });
      const v = vehicles.find((x) => x.id === vehicleId);
      toast(v
        ? { title: `${c.name} now rides ${v.name}`, description: res.data?.sent_to_bus ? "Their card was sent to that bus's tablet." : "No boarding tablet on that bus yet — pair one in Kiosk tablets." }
        : { title: `${c.name} taken off their bus` });
      await load();
    } catch (e) {
      toast({ title: "Couldn't change the bus", description: e?.response?.data?.error || e.message, variant: "destructive" });
    } finally { setBusyKey(""); }
  };

  const assignCompany = async (c, companyId) => {
    if (companyId === c.company_id) return;
    const company = assignableCompanies.find(row => row.id === companyId);
    if (!company || !(await confirmAction({ title: `Assign ${c.name} to ${company.name}?`, description: "Their previous company access, bus assignment, card and keypad codes will be removed. Issue a new card after assigning their company.", confirmLabel: "Assign company" }))) return;
    setBusyKey(c.key);
    try {
      const { data } = await base44.functions.invoke("nfcCards", { action: "set_company", person_key: c.key, company_id: companyId });
      if (!data?.ok) throw new Error(data?.error || "Company assignment failed");
      setSelectedKeys(new Set());
      toast({ title: `${c.name} assigned to ${company.name}` });
      await load();
    } catch (e) { toast({ title: "Couldn't assign company", description: e?.response?.data?.error || e.message, variant: "destructive" }); }
    finally { setBusyKey(""); }
  };

  const openAdd = () => {
    setEditing(null);
    setDialogOpen(true);
  };
  const openEdit = (c) => {
    setEditing(c);
    setDialogOpen(true);
  };

  const save = async (data) => {
    const payload = {
      ...data,
      company_id: data.company_id || user?.company_id,
      company_name: data.company_name || user?.company_name,
    };
    if (editing) await base44.entities.Contact.update(editing.id, payload);
    else await base44.entities.Contact.create(payload);
    setDialogOpen(false);
    load();
  };

  const remove = async (c) => {
    if (!(await confirmAction({ title: `Delete ${c.name}?`, description: "This contact will be removed from the directory." }))) return;
    await base44.entities.Contact.delete(c.id);
    load();
  };

  const waLink = (phone) => {
    const d = (phone || "").replace(/\D/g, "");
    return d ? `https://wa.me/${d}` : null;
  };

  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  // Companies present in the directory, for the company filter.
  const companies = useMemo(() => {
    const map = new Map();
    for (const c of contacts) if (c.company_id) map.set(c.company_id, c.company_name || "Unnamed company");
    return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [contacts]);
  const filtered = (filter === "all" ? contacts : contacts.filter((c) => c.type === filter))
    .filter((c) => companyFilter === "all" || c.company_id === companyFilter)
    .filter((c) => !q || [c.name, c.phone, c.email, c.pickup_name, c.dropoff_name, c.company_name].some((x) => String(x || "").toLowerCase().includes(q)));
  const selectedPassengers = contacts.filter(c => selectedKeys.has(c.key) && c.company_id);
  const toggleSelected = (key, checked) => setSelectedKeys(previous => {
    const next = new Set(previous); if (checked) next.add(key); else next.delete(key); return next;
  });
  // Cards are issued in Admin → Card issuing; the company portal has no card tools.
  const canIssueCards = user?.role === "admin";
  const bulkIssue = async () => {
    if (!selectedPassengers.length) return;
    const replacements = selectedPassengers.filter(c => c.status === "Card Issued").length;
    if (!(await confirmAction({ title: `Bulk issue cards for ${selectedPassengers.length} passengers?`,
      description: `Each name will appear one at a time. Tap one card, then move to the next person.${replacements ? ` ${replacements} existing cards will be replaced and deactivated.` : ""}`,
      confirmLabel: "Start bulk issuing" }))) return;
    navigate("/admin/cards", { state: { bulkPersonKeys: selectedPassengers.map(c => c.key) } });
  };
  const place = (name, lat, lng) => name || (lat != null ? `${lat?.toFixed(4)}, ${lng?.toFixed(4)}` : "");
  const focused = personFocus ? contacts.find((c) => c.key === personFocus) || null : null;
  useEffect(() => {
    if (focused) document.getElementById("person-" + focused.key)?.scrollIntoView?.({ block: "nearest" });
  }, [focused?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const openPerson = (c) => { setPersonFocus(c.key); setPanelOpen(true); };

  return (
    <AppLayout title="Passenger directory">
      <PullToRefresh onRefresh={load}>
      <PageActions>
        <Button onClick={openAdd} size="sm">
          <Plus className="h-4 w-4" /> Add passenger
        </Button>
      </PageActions>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="relative min-w-[220px] flex-1 sm:max-w-sm">
          <span className="sr-only">Search passengers</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, phone or stop"
            className="h-10 w-full rounded-xl border border-input bg-card pl-9 pr-3 text-body-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </label>
        {companies.length > 1 && (
          <Select value={companyFilter} onValueChange={setCompanyFilter}>
            <SelectTrigger className="h-10 w-full sm:w-56" aria-label="Company"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All companies</SelectItem>
              {companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <Segmented label="Passenger type" value={filter} onChange={setFilter} options={["all", "staff", "passenger"].map((t) => ({
          value: t, label: TYPE_LABEL[t], count: t === "all" ? contacts.length : contacts.filter((c) => c.type === t).length,
        }))} />
      </div>

      {focused && (
        <FocusNote onClear={() => { setPersonFocus(""); setPanelOpen(false); }} clearLabel="Clear">
          Picked: <button type="button" onClick={() => setPanelOpen(true)} className="font-semibold underline-offset-4 hover:underline">{focused.name}</button>. Card issuing, Card designer and the Sign-in log open on them too.
        </FocusNote>
      )}
      {canIssueCards && !loading && contacts.length > 0 && <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3">
        <label className="flex items-center gap-2 text-sm"><Checkbox aria-label="Select visible passengers"
          checked={filtered.some(c => c.company_id) && filtered.filter(c => c.company_id).every(c => selectedKeys.has(c.key))}
          onCheckedChange={checked => setSelectedKeys(previous => { const next = new Set(previous); for (const c of filtered) if (c.company_id) { if (checked) next.add(c.key); else next.delete(c.key); } return next; })} />Select visible passengers</label>
        <span className="text-sm text-muted-foreground">{selectedPassengers.length} selected</span>
        <Button size="sm" onClick={bulkIssue} disabled={!selectedPassengers.length}><Nfc className="h-4 w-4" /> Bulk issue cards</Button>
        {selectedKeys.size > 0 && <Button size="sm" variant="ghost" onClick={() => setSelectedKeys(new Set())}>Clear selection</Button>}
      </div>}
      {loadError && <div role="alert" className="mb-4 rounded-xl border border-destructive/40 bg-card p-4"><p className="font-semibold">{loadError.title}</p><p className="text-sm text-muted-foreground">{loadError.description}</p><Button className="mt-3" disabled={loading} onClick={() => { setLoading(true); load(); }}>Try again</Button></div>}
      {loading ? (
        <BusLoader className="py-8" />
      ) : loadError && contacts.length === 0 ? null : contacts.length === 0 ? (
        <EmptyState icon={Users} title="No passengers yet" action={<Button size="sm" onClick={openAdd}><Plus className="h-4 w-4" /> Add passenger</Button>}>
          Add the people who ride your buses so drivers and kiosks know them.
        </EmptyState>
      ) : filtered.length === 0 ? (
        <EmptyState icon={Search} title="No passengers match">Try another search or type.</EmptyState>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.3fr)_252px] gap-4 border-b border-border px-4 py-3 text-caption font-semibold text-muted-foreground lg:grid" aria-hidden="true">
            <span>Passenger</span><span>Contact</span><span>Pickup, drop-off and bus</span><span className="text-right">Actions</span>
          </div>
          <ul className="divide-y divide-border">
            {filtered.map((c) => {
              const wa = waLink(c.phone);
              const pickup = place(c.pickup_name, c.pickup_lat, c.pickup_lng);
              const dropoff = place(c.dropoff_name, c.dropoff_lat, c.dropoff_lng);
              const initials = (c.name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
              return (
                <li key={c.key} id={"person-" + c.key} aria-current={focused?.key === c.key ? "true" : undefined} className={cn("grid grid-cols-1 gap-x-4 gap-y-2 px-4 py-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.3fr)_252px] lg:items-center", focused?.key === c.key && "bg-secondary/60")}>
                  <div className="flex min-w-0 items-center gap-3">
                    {canIssueCards && <Checkbox aria-label={`Select ${c.name}`} checked={selectedKeys.has(c.key)} disabled={!c.company_id}
                      onCheckedChange={checked => toggleSelected(c.key, checked)} />}
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-secondary text-body-sm font-bold" aria-hidden="true">{initials}</span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold"><button type="button" onClick={() => openPerson(c)} className="max-w-full truncate text-left underline-offset-4 hover:underline" aria-label={`Open ${c.name}`}>{c.name}</button></p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        <StatusChip tone={c.type === "staff" ? "info" : "neutral"} dot={false}>{TYPE_LABEL[c.type] || c.type}</StatusChip>
                        {c.status && c.status !== "Unassigned" && <StatusChip tone={c.status === "Card Issued" ? "success" : "warning"} dot={false}><Nfc className="h-3.5 w-3.5" aria-hidden="true" /> {c.status === "Card Issued" ? "Card issued" : c.status + " card"}</StatusChip>}
                        {c.registered && <StatusChip tone="neutral" dot={false}>Email account</StatusChip>}
                        {c.late_active && <StatusChip tone="warning" dot={false}><Clock className="h-3.5 w-3.5" aria-hidden="true" /> Running late{c.late_until ? ` until ${new Date(c.late_until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}</StatusChip>}
                        {c.skip_active && <StatusChip tone="neutral" dot={false}><BellOff className="h-3.5 w-3.5" aria-hidden="true" /> Skipping today</StatusChip>}
                      </div>
                      {!c.company_id && <p className="mt-1 text-caption text-warning">Company membership needed before card issuing</p>}
                    </div>
                  </div>
                  <div className="min-w-0 text-body-sm">
                    {c.phone && <p className="truncate">{c.phone}</p>}
                    {c.email && <p className="truncate text-muted-foreground">{c.email}</p>}
                    {!c.phone && !c.email && <p className="text-muted-foreground">No contact details</p>}
                  </div>
                  <div className="min-w-0 text-body-sm">
                    <p className="truncate"><span className="text-muted-foreground">Pickup </span>{pickup || "Not set"}</p>
                    <p className="truncate"><span className="text-muted-foreground">Destination </span>{dropoff || "Company address not set"}</p>
                    {user?.role === "admin" ? <Select value={c.company_id || "__unassigned__"} onValueChange={val => assignCompany(c, val)} disabled={busyKey === c.key}>
                      <SelectTrigger className="mt-1.5 h-8 w-full max-w-[220px]" aria-label={`Company for ${c.name}`}><SelectValue placeholder="Assign company" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__unassigned__" disabled>Assign company</SelectItem>
                        {assignableCompanies.map(company => <SelectItem key={company.id} value={company.id}>{company.name}</SelectItem>)}
                      </SelectContent>
                    </Select> : <p className="text-muted-foreground">{c.company_name || "No company assigned"}</p>}
                    <Select value={c.vehicle_id || NO_BUS} onValueChange={(val) => assignBus(c, val)} disabled={busyKey === c.key}>
                      <SelectTrigger className="mt-1.5 h-8 w-full max-w-[220px]" aria-label={`Bus for ${c.name}`}>
                        <SelectValue placeholder="Assign a bus" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_BUS}>No bus</SelectItem>
                        {vehicles.filter((v) => !c.company_id || !v.company_id || v.company_id === c.company_id)
                          .map((v) => <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 lg:justify-end">
                    <Button variant="outline" size="sm" onClick={() => setPickupPerson(c)} aria-label={`Set pickup for ${c.name}`}><MapPin className="h-4 w-4" />{pickup ? "Edit pickup" : "Add pickup"}</Button>
                    {canIssueCards && <Button asChild variant="outline" size="sm">
                      <Link to={"/admin/cards?person=" + encodeURIComponent(c.key)}><Nfc className="h-4 w-4" /> {c.status === "Card Issued" ? "Manage card" : "Issue card"}</Link>
                    </Button>}
                    {wa && (
                      <Button asChild variant="ghost" size="icon" title="WhatsApp">
                        <a href={wa} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${c.name}`}><MessageCircle className="h-4 w-4" /></a>
                      </Button>
                    )}
                    {c.source === "contact" && <Button variant="ghost" size="icon" onClick={() => openEdit(c)} aria-label={`Edit ${c.name}`} title="Edit"><Pencil className="h-4 w-4" /></Button>}
                    {c.source === "contact" && <Button variant="ghost" size="icon" onClick={() => remove(c)} aria-label={`Delete ${c.name}`} title="Delete" className="text-danger hover:text-danger"><Trash2 className="h-4 w-4" /></Button>}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <PassengerPanel person={focused} open={panelOpen && !!focused} onOpenChange={setPanelOpen} place={place} canIssueCards={canIssueCards} onEditPickup={(c) => setPickupPerson(c)} />
      {pickupPerson && <PassengerPickupDialog key={pickupPerson.key} person={pickupPerson} onClose={() => setPickupPerson(null)} onSaved={load} />}
      <ContactFormDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onSave={save}
        contact={editing}
      />
      </PullToRefresh>
    </AppLayout>
  );
}