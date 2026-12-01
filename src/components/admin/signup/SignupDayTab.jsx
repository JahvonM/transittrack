import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ClipboardCheck, Hand, MapPin, Nfc, QrCode, Search, Smartphone, Tablet, Upload, UserCheck, UserPlus } from "lucide-react";
import { cn } from "@/lib/utils";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { EmptyState, PageActions, PageIntro, Segmented } from "@/components/admin/kit";
import BusLoader from "@/components/BusLoader";
import { INVITE_BATCH, STEPS, inviteText, progress, stepsOf, isReady, visiblePeople } from "@/lib/signupDay";
import SignupPersonSheet from "./SignupPersonSheet";
import { AddPersonDialog, ImportListDialog, TableQr } from "./SignupDialogs";
// The map loads only when someone opens it (the map library is large).
const SignupPeopleMap = lazy(() => import("./SignupPeopleMap"));
import SignupKioskPanel from "./SignupKioskPanel";
import { justSignedUp, typingNow } from "@/lib/signupKiosk";

// Sign-up day at a hotel. Everyone helping opens this page on their own phone,
// tablet or laptop and works from the same live list of the hotel's staff:
// who has signed in, has the app, has a pickup spot and has a card, and which
// helper is with whom. The list refreshes every few seconds.

const HOTEL_KEY = "tt-signup-hotel";
const REFRESH_MS = 5000;
const STEP_ICONS = { signed: UserCheck, app: Smartphone, pickup: MapPin, card: Nfc };
const errorText = (e, fallback) => e?.response?.data?.error || e?.message || fallback;

function StepMarks({ person }) {
  const s = stepsOf(person);
  return (
    <span className="flex items-center gap-1" aria-label={STEPS.map((st) => `${st.label} ${s[st.id] ? "done" : "not done"}`).join(", ")}>
      {STEPS.map((st) => {
        const Icon = STEP_ICONS[st.id];
        return (
          <span key={st.id} title={st.label} aria-hidden="true"
            className={`grid h-8 w-8 place-items-center rounded-lg ${s[st.id] ? "bg-success text-white" : "bg-secondary text-muted-foreground/70"}`}>
            {s[st.id] ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
          </span>
        );
      })}
    </span>
  );
}

// Someone signing up on a sign-up iPad right now (not on the list until they
// press Next on their details).
const KIOSK_STEP = { details: "Typing their details", codes: "Looking at their codes", pickup: "Choosing a pickup spot" };
function TypingRow({ who }) {
  return (
    <li className="animate-in fade-in slide-in-from-top-2 duration-300">
      <div className="flex min-h-[64px] items-center gap-3 rounded-xl bg-primary/5 px-3 py-2.5">
        <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-success" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{who.name}</span>
          <span className="block truncate text-body-sm text-muted-foreground">Signing up now on {who.label} · {KIOSK_STEP[who.step]}</span>
        </span>
      </div>
    </li>
  );
}

function PersonRow({ person, onOpen, isNew = false }) {
  const helper = person.helper;
  return (
    <li>
      <button type="button" onClick={() => onOpen(person.ref)}
        className={`flex min-h-[64px] w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors duration-700 hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${isNew ? "bg-success/10" : ""}`}>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2"><span className="truncate font-semibold">{person.name}</span>{isNew && <span className="shrink-0 rounded-full bg-success/15 px-2 py-0.5 text-caption font-medium text-success">Just signed up</span>}</span>
          <span className="block truncate text-body-sm text-muted-foreground">
            {helper ? (helper.mine ? "You're helping" : `${helper.name} is helping`) : isReady(person) ? "All set" : person.email || "No email yet"}
          </span>
        </span>
        <StepMarks person={person} />
      </button>
    </li>
  );
}

export default function SignupDayTab() {
  const { toast } = useToast();
  const [hotels, setHotels] = useState(null);
  const [hotelId, setHotelId] = useState(() => { try { return localStorage.getItem(HOTEL_KEY) || ""; } catch { return ""; } });
  const [state, setState] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [view, setView] = useState("todo");
  const [layout, setLayout] = useState("list");
  const [query, setQuery] = useState("");
  const [openRef, setOpenRef] = useState("");
  const [dialog, setDialog] = useState(""); // add | import | qr
  const loading = useRef(false);
  // The sign-up iPads (from their panel): who is typing now, and who just finished.
  const [kiosks, setKiosks] = useState([]);
  const [fresh, setFresh] = useState({}); // email -> when they signed up on an iPad
  const reloadAfter = useRef(false);

  // Admins choose the hotel; it's remembered on this device for the day.
  useEffect(() => {
    let live = true;
    base44.entities.Company.list("name", 500)
      .then((rows) => { if (live) setHotels((rows || []).filter((c) => c?.id).sort((a, b) => String(a.name).localeCompare(String(b.name)))); })
      .catch(() => { if (live) setHotels([]); });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (!hotels?.length) return;
    if (!hotels.some((h) => h.id === hotelId)) setHotelId(hotels.length === 1 ? hotels[0].id : "");
  }, [hotels, hotelId]);
  useEffect(() => { try { if (hotelId) localStorage.setItem(HOTEL_KEY, hotelId); } catch { /* chosen again next time */ } }, [hotelId]);

  const call = useCallback(async (action, body = {}) => {
    const res = await base44.functions.invoke("nfcCards", { action, company_id: hotelId, ...body });
    return res.data;
  }, [hotelId]);

  const load = useCallback(async () => {
    if (!hotelId) return;
    if (loading.current) { reloadAfter.current = true; return; }
    loading.current = true;
    try { setState(await call("signup_state")); setLoadError(""); }
    catch (e) { setLoadError(errorText(e, "Couldn't load the list. Check the connection.")); }
    finally {
      loading.current = false;
      if (reloadAfter.current) {
        reloadAfter.current = false;
        Promise.resolve().then(() => load());
      }
    }
  }, [hotelId, call]);

  useEffect(() => { setState(null); setOpenRef(""); setLoadError(""); }, [hotelId]);
  // Every helper's screen follows the others every few seconds while it's open.
  useEffect(() => {
    if (!hotelId) return undefined;
    load();
    const tick = setInterval(() => { if (document.visibilityState === "visible") load(); }, REFRESH_MS);
    const onShow = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onShow);
    return () => { clearInterval(tick); document.removeEventListener("visibilitychange", onShow); };
  }, [hotelId, load]);

  const lastKiosks = useRef([]);
  const onKiosks = useCallback((list) => {
    const done = justSignedUp(lastKiosks.current, list);
    lastKiosks.current = list;
    setKiosks(list);
    for (const who of done) {
      toast({ title: `${who.name} signed up`, description: `On ${who.label}. They're on the To do list.` });
      if (who.email) setFresh((f) => ({ ...f, [who.email]: Date.now() }));
    }
    if (done.length) load();
  }, [toast, load]);
  useEffect(() => { lastKiosks.current = []; setKiosks([]); setFresh({}); }, [hotelId]);
  // The iPads' controls fold away behind one button (remembered on this
  // computer). Folded, the panel keeps running: typing still shows live and
  // the button says when an iPad asks for help.
  const [ipadsOpen, setIpadsOpenState] = useState(() => { try { return localStorage.getItem("tt-signup-ipads-open") === "1"; } catch { return false; } });
  const setIpadsOpen = (open) => { setIpadsOpenState(open); try { localStorage.setItem("tt-signup-ipads-open", open ? "1" : "0"); } catch { /* storage blocked */ } };
  const ipadsOnline = kiosks.filter((k) => k.paired && k.online).length;
  const ipadsHelp = kiosks.filter((k) => k.paired && k.online && k.live?.help).length;
  // "Just signed up" fades after a couple of minutes.
  useEffect(() => {
    if (!Object.keys(fresh).length) return undefined;
    const id = setInterval(() => setFresh((f) => Object.fromEntries(Object.entries(f).filter(([, at]) => Date.now() - at < 120_000))), 10_000);
    return () => clearInterval(id);
  }, [fresh]);

  const people = state?.people || [];
  const counts = useMemo(() => progress(people), [people]);
  const shown = useMemo(() => visiblePeople(people, view, query), [people, view, query]);
  // On the iPads now and not on the list yet (or still going through it).
  const typing = useMemo(() => (query.trim() || !["todo", "all"].includes(view) ? [] : typingNow(kiosks)
    .filter((who) => !who.email || !people.some((p) => String(p.email || "").toLowerCase() === who.email && !fresh[who.email]))), [kiosks, people, view, query, fresh]);
  const freshFirst = useMemo(() => [...shown].sort((a, b) => Number(!!fresh[String(b.email || "").toLowerCase()]) - Number(!!fresh[String(a.email || "").toLowerCase()])), [shown, fresh]);
  const viewCount = (v) => visiblePeople(people, v).length;
  const open = people.find((p) => p.ref === openRef) || null;
  const hotel = state?.company || hotels?.find((h) => h.id === hotelId) || null;

  const add = async (form) => {
    const res = await call("signup_add", form);
    toast({ title: res.existing ? `${res.name} is already on the list` : `${res.name} added`, description: res.invite ? inviteText(res.invite, res.name) : undefined });
    setDialog(""); await load(); setOpenRef(res.person_ref);
  };
  // After an import, setup emails go out a few at a time so a long list
  // doesn't time out; the dialog shows how far it has got.
  const importRows = async (rows, { sendInvites = false, onProgress } = {}) => {
    const res = await call("signup_import", { rows });
    const refs = sendInvites ? res.invite_refs || [] : [];
    let invites = null;
    if (refs.length) {
      invites = { sent: 0, total: refs.length, problem: "" };
      for (let i = 0; i < refs.length; i += INVITE_BATCH) {
        onProgress?.({ done: i, total: refs.length });
        try {
          const sent = await call("signup_invite", { person_refs: refs.slice(i, i + INVITE_BATCH) });
          invites.sent += sent.sent || 0;
          if (!invites.problem && (sent.results || []).some((r) => r.status === "off")) invites.problem = inviteText("off");
        } catch (e) { invites.problem = errorText(e, "Some setup emails couldn't be sent."); break; }
      }
      onProgress?.(null);
    }
    await load();
    return { ...res, invites };
  };

  if (hotels === null) return <BusLoader className="py-12" />;

  return (
    // Bottom room so the last person can scroll clear of the chat button.
    <div className="space-y-4 pb-24 lg:pb-0">
      <PageIntro>Run a sign-up day at a hotel. Everyone helping opens this page on their own phone, tablet or laptop and works from the same list, which updates by itself.</PageIntro>
      <PageActions>
        <Button variant="outline" onClick={() => setDialog("import")} disabled={!hotelId}><Upload className="h-4 w-4" aria-hidden="true" /> Import list</Button>
        <Button variant="outline" onClick={() => setDialog("add")} disabled={!hotelId}><UserPlus className="h-4 w-4" aria-hidden="true" /> Add person</Button>
        <Button onClick={() => setDialog("qr")} disabled={!state?.company?.join_code}><QrCode className="h-4 w-4" aria-hidden="true" /> Table QR</Button>
      </PageActions>

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1 sm:max-w-sm">
          <label htmlFor="signup-hotel" className="mb-1.5 block text-body-sm font-medium">Hotel</label>
          <Select value={hotelId} onValueChange={setHotelId}>
            <SelectTrigger id="signup-hotel"><SelectValue placeholder="Choose the hotel" /></SelectTrigger>
            <SelectContent>{(hotels || []).map((h) => <SelectItem key={h.id} value={h.id}>{h.name || "Unnamed company"}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        {state && (
          <div className="min-w-[220px] flex-1" role="status" aria-live="polite">
            <p className="text-body-sm text-muted-foreground"><span className="font-display text-title-md font-semibold tabular-nums text-foreground">{counts.ready}</span> of {counts.total} all set</p>
            <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
              <div className="bg-success transition-[width] duration-500" style={{ width: `${counts.total ? (counts.ready / counts.total) * 100 : 0}%` }} />
            </div>
          </div>
        )}
      </div>

      {!hotelId ? (
        <EmptyState icon={ClipboardCheck} title="Choose the hotel">Pick the hotel you're signing up today. Everyone helping picks the same one.</EmptyState>
      ) : !state && !loadError ? (
        <BusLoader className="py-12" />
      ) : (
        <>
          {loadError && <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-body-sm text-danger">{loadError}</p>}
          {state && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {STEPS.map((st) => {
                const Icon = STEP_ICONS[st.id];
                return (
                  <div key={st.id} className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2">
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-body-sm">{st.label}</span>
                    <span className="font-display text-title-sm font-semibold tabular-nums">{counts[st.id]}<span className="text-body-sm font-normal text-muted-foreground">/{counts.total}</span></span>
                  </div>
                );
              })}
            </div>
          )}
          {state && (
            <div>
              <button type="button" onClick={() => setIpadsOpen(!ipadsOpen)} aria-expanded={ipadsOpen} aria-controls="signup-ipads"
                className={cn("flex w-full items-center gap-3 rounded-xl border bg-card px-3 py-2.5 text-left hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  ipadsHelp ? "border-warning/60" : "border-border")}>
                <Tablet className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="flex-1 font-semibold">Sign-up iPads</span>
                {ipadsHelp > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-caption font-semibold text-warning"><Hand className="h-3.5 w-3.5" aria-hidden="true" />{ipadsHelp === 1 ? "1 needs help" : `${ipadsHelp} need help`}</span>}
                <span className="text-caption text-muted-foreground">{kiosks.length ? `${ipadsOnline} of ${kiosks.length} online` : "None added"}</span>
                <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", !ipadsOpen && "-rotate-90")} aria-hidden="true" />
              </button>
              <div id="signup-ipads" hidden={!ipadsOpen} className="mt-2">
                <SignupKioskPanel hotelId={hotelId} onKiosks={onKiosks} />
              </div>
            </div>
          )}
          {state && !state.company?.join_code && (
            <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-body-sm">{hotel?.name || "This hotel"} has no join code yet, so there's no QR to scan. Make one in Admin → Companies.</p>
          )}

          {state && people.length === 0 ? (
            <EmptyState icon={UserPlus} title={`No one on ${hotel?.name || "the hotel"}'s list yet`}
              action={<div className="flex flex-wrap justify-center gap-2"><Button onClick={() => setDialog("import")}>Import their staff list</Button><Button variant="outline" onClick={() => setDialog("add")}>Add a person</Button></div>}>
              Import the hotel's staff list, add people as they arrive, or put the Table QR out so staff can join by themselves. They appear here as they sign in.
            </EmptyState>
          ) : state && (
            <section className="rounded-2xl border border-border bg-card p-2 sm:p-3" aria-label="Staff">
              <div className="flex flex-wrap items-center gap-2 p-1 pb-3">
                <Segmented label="Show" size="sm" value={view} onChange={setView} options={[
                  { value: "todo", label: "To do", count: viewCount("todo") }, { value: "mine", label: "Mine", count: viewCount("mine") },
                  { value: "ready", label: "All set", count: viewCount("ready") }, { value: "all", label: "Everyone", count: people.length },
                ]} />
                <Segmented label="Layout" size="sm" value={layout} onChange={setLayout} options={[
                  { value: "list", label: "List" }, { value: "map", label: "Map" },
                ]} />
                <div className="relative min-w-[180px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, email or phone" aria-label="Search staff" className="pl-9" />
                </div>
              </div>
              {layout === "map" ? (
                <div className="p-1">
                  <Suspense fallback={<BusLoader className="py-12" />}>
                    <SignupPeopleMap people={shown} buses={state?.buses || []} onOpen={setOpenRef} />
                  </Suspense>
                </div>
              ) : shown.length || typing.length ? (
                <ul className="divide-y divide-border/70" aria-live="polite">
                  {typing.map((who) => <TypingRow key={`ipad-${who.id}`} who={who} />)}
                  {freshFirst.map((p) => <PersonRow key={p.ref} person={p} onOpen={setOpenRef} isNew={!!fresh[String(p.email || "").toLowerCase()]} />)}
                </ul>
              ) : (
                <p className="px-3 py-8 text-center text-body-sm text-muted-foreground">
                  {query ? "No one matches that search." : view === "mine" ? "You're not helping anyone right now. Tap a name to start." : view === "ready" ? "No one is all set yet." : "Everyone left is being helped or is all set."}
                </p>
              )}
            </section>
          )}
        </>
      )}

      {open && <SignupPersonSheet key={open.ref} person={open} company={state?.company} buses={state?.buses || []} call={call}
        onChanged={async (nextRef) => { await load(); if (nextRef) setOpenRef(nextRef); }} onClose={() => setOpenRef("")} />}
      {dialog === "add" && <AddPersonDialog hotel={hotel?.name} onAdd={add} onClose={() => setDialog("")} />}
      {dialog === "import" && <ImportListDialog hotel={hotel?.name} onImport={importRows} onClose={() => setDialog("")} />}
      {dialog === "qr" && state?.company?.join_code && <TableQr code={state.company.join_code} hotel={state.company.name} onClose={() => setDialog("")} />}
    </div>
  );
}
