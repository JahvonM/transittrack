import React, { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Tv, TriangleAlert, WifiOff } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { functionAddress } from "@/api/backend.supabase";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { TILES } from "@/components/admin/displays/TvRemote";
import HomeRemote from "@/components/admin/displays/HomeRemote";
import NotesPanel from "@/components/admin/displays/NotesPanel";
import { BusesPanel, FuelPanel, JobsPanel, LateBanner, MessageDriversPanel, PartsPanel } from "@/components/admin/displays/WallPanels";
import { bannerItems } from "@/lib/officeDisplay";
import { listenForPokes } from "@/lib/displayPoke";
import useHomeScreenApp from "@/hooks/useHomeScreenApp";
import { homeScreenPage } from "@/lib/homeScreenPages";
import { forgetWallToken, readWallToken, storeWallToken } from "@/lib/wallRemote";
import { cn } from "@/lib/utils";

// /tv-remote: an iPad on the wall by the office TV that is only its remote.
// Paired once with a code (Admin → Office displays → Pair a wall iPad), it
// controls that one screen and the office notes, and nothing else: no
// sign-in, no menus, no other pages. Changes show on the TV within a second
// or two; changes made elsewhere show here the same way.

// The same call without the extra headers a browser must ask permission for
// first ("preflight"). Some older iPads fail that step with "Load failed" even
// though the server answers. This remote's calls carry their own token in the
// body, so they need no header.
async function plainCall(action, extra) {
  const res = await fetch(functionAddress("officeDisplay"), { method: "POST", body: JSON.stringify({ action, ...extra }) });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) throw Object.assign(new Error(data?.error || `Request failed (${res.status})`), { status: res.status, response: { status: res.status, data } });
  return data;
}
const fnCall = async (action, extra = {}) => {
  try { return (await base44.functions.invoke("officeDisplay", { action, ...extra })).data; }
  catch (e) {
    if (statusOf(e)) throw e; // the server answered: that is the real result
    try { return await plainCall(action, extra); }
    catch (e2) {
      if (statusOf(e2)) throw e2;
      throw Object.assign(e, { fallbackError: e2 }); // neither way got through
    }
  }
};
const statusOf = (e) => e?.status || e?.response?.status || 0;
const errorText = (e, fallback) => e?.response?.data?.error || e?.data?.error || e?.message || fallback;
const storage = () => { try { return window.localStorage; } catch { return null; } };
const LABELS = Object.fromEntries(TILES.map((t) => [t.layout, t.label]));

// The iPad's screen stays on while this page is open (where Safari allows).
function useWakeLock() {
  useEffect(() => {
    let lock = null, alive = true;
    const take = async () => { try { if (document.visibilityState === "visible" && navigator.wakeLock) lock = await navigator.wakeLock.request("screen"); } catch { /* not allowed here */ } };
    take();
    const again = () => { if (alive) take(); };
    document.addEventListener("visibilitychange", again);
    return () => { alive = false; document.removeEventListener("visibilitychange", again); lock?.release?.().catch?.(() => {}); };
  }, []);
}

function useClock() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  return now;
}

export default function WallRemote() {
  const [token, setToken] = useState(() => readWallToken(storage()));
  useWakeLock();
  useHomeScreenApp(homeScreenPage("/tv-remote"));
  return (
    <div className="min-h-[100dvh] bg-background text-foreground">
      {token
        ? <WallScreen token={token} onEnded={() => { forgetWallToken(storage()); setToken(null); }} />
        : <PairWall onPaired={(t) => { storeWallToken(storage(), t); setToken(t); }} />}
    </div>
  );
}

function PairWall({ onPaired }) {
  const [pairing, setPairing] = useState(null);
  const [error, setError] = useState("");
  const renewals = useRef(0);
  const start = useCallback(async () => {
    setError("");
    try { setPairing(await fnCall("remote_pair_start")); }
    catch (e) {
      setPairing(null);
      // The cause, in a few words, so a person can tell us what the iPad says.
      const f = e?.fallbackError;
      const why = [statusOf(e) || "", e?.originalError?.name || e?.name || "", String(e?.originalError?.message || e?.message || "").slice(0, 60), f ? `then: ${f?.name || ""} ${String(f?.message || "").slice(0, 60)}` : ""].filter(Boolean).join(" · ");
      setError(statusOf(e) === 429 ? "Too many codes from this network. Try again in an hour." : `Can't reach TransitTrack. Check the iPad's Wi-Fi.${why ? ` (${why})` : ""}`);
    }
  }, []);
  useEffect(() => { start(); }, [start]);
  useEffect(() => {
    if (!pairing?.poll_secret) return undefined;
    let alive = true, timer;
    const poll = async () => {
      try {
        const r = await fnCall("remote_pair_poll", { poll_secret: pairing.poll_secret });
        if (!alive) return;
        if (r?.status === "paired" && r.remote_token) { onPaired(r.remote_token); return; }
        timer = setTimeout(poll, 3000);
      } catch (e) {
        if (!alive) return;
        if (statusOf(e) === 410) {
          if (renewals.current < 5) { renewals.current += 1; start(); } else { setPairing(null); setError("The code expired."); }
          return;
        }
        timer = setTimeout(poll, statusOf(e) === 429 ? 30_000 : 8000);
      }
    };
    timer = setTimeout(poll, 3000);
    return () => { alive = false; clearTimeout(timer); };
  }, [pairing?.poll_secret]);
  return (
    <main className="grid min-h-[100dvh] place-items-center p-8">
      <div className="max-w-xl text-center">
        <Tv className="mx-auto h-14 w-14 text-primary" aria-hidden="true" />
        <h1 className="mt-4 text-3xl font-bold">Make this iPad the TV remote</h1>
        {pairing ? (
          <>
            <p className="mt-8 font-display text-7xl font-bold tracking-[0.18em] tabular-nums" aria-label={`Pairing code ${pairing.code.split("").join(" ")}`}>{pairing.code}</p>
            <p className="mt-6 text-lg leading-relaxed text-muted-foreground">
              On a computer or iPad signed in as the main admin, open <span className="font-semibold text-foreground">Admin → Office displays</span>, find the TV and choose <span className="font-semibold text-foreground">Pair a wall iPad</span>, then enter this code.
            </p>
            <p className="mt-3 text-body-sm text-muted-foreground">The code works once, for 10 minutes. This page updates by itself.</p>
          </>
        ) : error ? (
          <div className="mt-8">
            <p role="alert" className="text-lg font-semibold text-warning">{error}</p>
            <Button className="mt-6 h-12 px-6 text-base" onClick={() => { renewals.current = 0; start(); }}>Get a new code</Button>
          </div>
        ) : (
          <p className="mt-8 flex items-center justify-center gap-2 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />Getting a code…</p>
        )}
      </div>
    </main>
  );
}

const TABS = [["notes", "Notes"], ["jobs", "Jobs"], ["buses", "Buses"], ["drivers", "Message drivers"], ["fuel", "Fuel"], ["parts", "Parts"]];

function WallScreen({ token, onEnded }) {
  const { toast: showToast } = useToast();
  // One note at a time, gone after a few seconds: on the wall, notes that
  // pile up would cover the office panels.
  const lastNote = useRef(null);
  const toast = useCallback((note) => {
    lastNote.current?.dismiss?.();
    lastNote.current = showToast({ duration: 3000, ...note });
  }, [showToast]);
  const [tab, setTab] = useState("notes");
  const now = useClock();
  const [state, setState] = useState(null);
  const [failures, setFailures] = useState(0);
  const [ended, setEnded] = useState(false);
  const [busy, setBusy] = useState(false);
  const api = useCallback((action, extra = {}) => fnCall(action, { ...extra, remote_token: token }), [token]);

  const timer = useRef(null);
  const load = useCallback(async () => {
    clearTimeout(timer.current);
    try {
      const s = await api("wall_state");
      setState(s);
      setFailures(0);
      timer.current = setTimeout(load, s?.next_state_ms || 15_000);
    } catch (e) {
      if (statusOf(e) === 401) { setEnded(true); return; }
      setFailures((n) => n + 1);
      timer.current = setTimeout(load, 10_000);
    }
  }, [api]);
  useEffect(() => {
    load();
    const back = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", load);
    return () => { clearTimeout(timer.current); document.removeEventListener("visibilitychange", back); window.removeEventListener("online", load); };
  }, [load]);
  // Changes made on the TV's other remotes show here at once.
  const channel = state?.poke_channel;
  useEffect(() => (channel ? listenForPokes(channel, load) : undefined), [channel, load]);

  // One tap: send it, say what happened, show the new state.
  const send = async (action, extra, said) => {
    setBusy(true);
    try {
      await api(action, extra);
      if (said) toast(said);
      await load();
      return true;
    } catch (e) {
      if (statusOf(e) === 401) { setEnded(true); return false; }
      toast({ title: "Couldn't do that", description: errorText(e, "Try again."), variant: "destructive" });
      return false;
    } finally { setBusy(false); }
  };

  // The playback pad's buttons: no waiting for the last one, no pop-up, so
  // quick presses (volume) all get through.
  const press = async (key) => {
    try { await api("tv_key", { key }); }
    catch (e) {
      if (statusOf(e) === 401) { setEnded(true); return; }
      toast({ title: "Couldn't press that", description: errorText(e, "Try again."), variant: "destructive" });
    }
  };

  if (ended) {
    return (
      <main className="grid min-h-[100dvh] place-items-center p-8 text-center">
        <div className="max-w-lg">
          <h1 className="text-2xl font-bold">This iPad is no longer the TV remote</h1>
          <p className="mt-3 text-muted-foreground">It was removed or another iPad was paired. Pair it again with a new code.</p>
          <Button className="mt-6 h-12 px-6 text-base" onClick={onEnded}>Pair again</Button>
        </div>
      </main>
    );
  }
  if (!state) {
    return (
      <main className="grid min-h-[100dvh] place-items-center p-8 text-center text-muted-foreground">
        {failures > 0
          ? <p className="flex items-center gap-2"><WifiOff className="h-5 w-5" aria-hidden="true" />Can't reach TransitTrack. Trying again…</p>
          : <p className="flex items-center gap-2"><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />Connecting…</p>}
      </main>
    );
  }
  const d = { ...state.display, status: "active", connected: true };
  const banner = bannerItems(state.alerts);
  return (
    <main className="flex min-h-[100dvh] flex-col gap-4 p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Tv className="h-7 w-7 text-primary" aria-hidden="true" />
          <div>
            <h1 className="text-2xl font-bold leading-tight">{d.name}</h1>
            <p className="text-body-sm text-muted-foreground">
              {d.online ? "TV is on and connected" : d.connected ? "TV isn't checking in right now" : "TV isn't paired"}
              {failures > 0 && " · reconnecting"}
            </p>
          </div>
        </div>
        <p className="font-display text-3xl font-bold tabular-nums">{new Date(now).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Grenada" })}</p>
      </header>
      <LateBanner late={state.late} />
      {banner.length > 0 && (
        <div role="status" aria-label="Alerts" className="flex flex-wrap gap-2">
          {banner.map((a) => (
            <span key={a.key} className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-body-sm font-semibold",
              a.tone === "danger" ? "border-danger/40 bg-danger/10 text-danger" : a.tone === "warning" ? "border-warning/40 bg-warning/10 text-warning" : "border-border bg-card")}>
              <TriangleAlert className="h-4 w-4" aria-hidden="true" />{a.text}
            </span>
          ))}
        </div>
      )}
      <section aria-label="TV remote" className="flex min-h-0 flex-1 flex-col">
        <HomeRemote d={d} busy={busy} onKey={press}
          onShow={(x, layout) => send("show", { layout }, { title: layout === "auto" ? "Following the timetable" : `Showing ${LABELS[layout] || layout}` })}
          onCommand={(x, command, extra = {}) => send("command", { command, ...(extra.app ? { app: extra.app } : {}), ...(extra.board ? { board: extra.board } : {}) }, {
            title: { next: "Next screen", previous: "Previous screen", refresh: "Refreshing the TV", front: "Bringing McSween TV to the front", home: "Going to the TV's home screen", open_app: `Opening ${extra.label || "the app"} on the TV`, web: `Showing ${extra.label || "the airport board"} on the TV` }[command] || "Done",
          })}
          onOverlay={(x, opts) => send("tv_overlay", opts, { title: opts.on === false ? "Alerts over YouTube turned off" : "Alerts over YouTube turned on", description: opts.on === false ? "" : "Late buses and other alerts float over other apps on the TV." })}
          onVideo={(x, opts) => send("video", opts, { title: opts.clear ? "Video stopped" : "Playing on the TV" })}
          onBlank={(x, blanked) => send("blank", { blanked }, { title: blanked ? "Screen turned off" : "Screen turned on" })}
          onRotation={(x, opts) => send("rotation", opts, { title: opts.on === false ? "Stopped taking turns" : "Taking turns", description: opts.layouts ? opts.layouts.map((l) => LABELS[l] || l).join(", ") : undefined })}
          onMessage={(x, opts) => send("message", opts, { title: opts.clear ? "Message taken down" : "Message on the TV", description: opts.text })}
          office={
        <section aria-label="Office" className="flex min-h-0 flex-col rounded-3xl border border-border bg-card p-4">
          <div role="tablist" aria-label="Office" className="mb-3 flex flex-wrap gap-2">
            {TABS.map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                className={cn("min-h-[44px] rounded-full border px-4 text-sm font-semibold", tab === k ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent")}>
                {label}{k === "jobs" && state.jobs?.length ? ` (${state.jobs.length})` : ""}
              </button>
            ))}
          </div>
          <div role="tabpanel" aria-label={TABS.find(([k]) => k === tab)?.[1]} className="min-h-0 flex-1 overflow-y-auto">
            {tab === "notes" && (
              <NotesPanel className="border-0 p-0 sm:p-0" api={(action, extra) => api(action, extra).then((r) => { load(); return r; })} notes={state.notes}
                hint="Shown on the TV's Notes, To-do and Notices screens." />
            )}
            {tab === "jobs" && (
              <JobsPanel jobs={state.jobs || []} bookings={state.bookings || []} assign={state.assign || { buses: [], drivers: [] }} busy={busy}
                onAssign={(j, x) => send("job_assign", { trip_id: j.id, ...x }, { title: "Job updated", description: j.title })}
                onDone={(j) => send("job_done", { trip_id: j.id }, { title: "Marked done", description: j.title })} />
            )}
            {tab === "buses" && <BusesPanel buses={state.buses || []} now={now} />}
            {tab === "drivers" && (
              <MessageDriversPanel buses={state.buses || []} busy={busy}
                onSend={(x) => send("drivers_message", x, { title: "Sent to the drivers", description: x.text })} />
            )}
            {tab === "parts" && (
              <PartsPanel parts={state.parts || []} buses={state.assign?.buses || []} recent={state.part_uses || []} busy={busy}
                onUse={(x) => send("part_use", x, { title: "Marked as used", description: "It came off the stock." })}
                onUndo={(u) => send("part_use_undo", { use_id: u.id }, { title: "Put back", description: `${u.qty} × ${u.part}` })} />
            )}
            {tab === "fuel" && (
              <FuelPanel buses={state.assign?.buses || []} recent={state.fuel || []} busy={busy}
                onAdd={(x) => send("fuel_add", x, { title: "Fuel logged" })} />
            )}
          </div>
        </section>
          }
        />
      </section>
    </main>
  );
}
