import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Cast, MonitorPlay, Plus, Settings2, Store, Tv } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { readStoredToken } from "@/lib/officeDisplay";
import { inTvApp, tvApps, tvOpenApp, tvOpenSettings, commandToRun } from "@/lib/tvApp";
import { PLAY_STORE, shelve } from "@/lib/tvCatalogue";
import { handleDpad } from "@/lib/dpad";
import { cn } from "@/lib/utils";

// /tv-home: McSween TV's own home screen. Big "Office screen" first, then
// the TV's apps on shelves (Watch, Music, Play from your phone, All apps) and
// the TV's settings. Moved through with the TV remote's arrows. Shown when
// Home is pressed (if this app is the TV's home screen) or the iPad's TV
// home. The iPad can still open apps or bring the office screen back.

const fnCall = async (action, extra = {}) => (await base44.functions.invoke("officeDisplay", { action, ...extra })).data;
const storage = () => { try { return window.localStorage; } catch { return null; } };
const RUN_KEY = "tt-display-command";

function useClock() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  return now;
}

const TILE = "group relative flex shrink-0 flex-col overflow-hidden rounded-2xl border-2 border-transparent bg-card text-left outline-none transition-transform focus:scale-[1.06] focus:border-primary focus:shadow-2xl focus-visible:ring-4 focus-visible:ring-primary/40";

export default function TvHome() {
  const navigate = useNavigate();
  const now = useClock();
  const [apps, setApps] = useState(null);
  const first = useRef(null);
  const tv = inTvApp();
  const token = readStoredToken(storage());

  const load = useCallback(async () => {
    const list = await tvApps({ pictures: true });
    setApps(list);
    // The iPad offers these apps ("Open YouTube"): names and packages only.
    if (token && list.length) fnCall("tv_apps", { display_token: token, apps: list.map((a) => ({ package: a.package, label: a.label })) }).catch(() => {});
  }, [token]);
  useEffect(() => {
    load();
    const back = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);
  useEffect(() => { const t = setTimeout(() => first.current?.focus(), 50); return () => clearTimeout(t); }, [apps === null]);
  useEffect(() => {
    const key = (e) => handleDpad(e);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  // The iPad remote still works here: open an app, or bring the office screen back.
  useEffect(() => {
    if (!token) return undefined;
    let alive = true, timer;
    const poll = async () => {
      try {
        const r = await fnCall("remote", { display_token: token });
        const last = (() => { try { return window.sessionStorage.getItem(RUN_KEY) || ""; } catch { return ""; } })();
        const run = commandToRun(r?.command, last);
        if (run) {
          try { window.sessionStorage.setItem(RUN_KEY, r.command.id); } catch { /* storage blocked */ }
          if (run === "open_app") tvOpenApp(r.command.app);
          if (run === "front") { navigate("/display"); return; }
          if (run === "refresh") window.location.reload();
        }
      } catch { /* tries again */ }
      if (alive) timer = setTimeout(poll, 3000);
    };
    timer = setTimeout(poll, 1000);
    return () => { alive = false; clearTimeout(timer); };
  }, [token, navigate]);

  const d = new Date(now);
  const { shelves, rest, hasStore } = shelve(apps || []);
  const open = (pkg) => () => tvOpenApp(pkg);
  return (
    <div className="dark fixed inset-0 z-[55] overflow-y-auto bg-background p-10 text-foreground">
      <header className="mb-8 flex items-end justify-between">
        <div className="flex items-center gap-4">
          <Tv className="h-12 w-12 text-primary" aria-hidden="true" />
          <div>
            <h1 className="font-display text-[2.6rem] font-bold leading-none">McSween TV</h1>
            <p className="mt-1 text-[1.2rem] text-muted-foreground">{d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/Grenada" })}</p>
          </div>
        </div>
        <p className="font-display text-[3.4rem] font-bold tabular-nums">{d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Grenada" })}</p>
      </header>
      {!tv && <p className="mb-6 rounded-xl border border-warning/40 bg-warning/10 p-4 text-[1.2rem]">This is the McSween TV app's home screen. On this device, open the office screen instead.</p>}

      <div className="mb-10 flex gap-6">
        <button ref={first} data-dpad type="button" onClick={() => navigate("/display")} className={cn(TILE, "h-[15rem] w-[34rem] justify-end bg-primary p-7 text-primary-foreground")}>
          <MonitorPlay className="absolute right-7 top-7 h-16 w-16 opacity-80" aria-hidden="true" />
          <span className="font-display text-[2.4rem] font-bold leading-none">Office screen</span>
          <span className="mt-2 text-[1.2rem] opacity-90">Fleet, jobs, pickups and everything the iPad shows</span>
        </button>
        <button data-dpad type="button" onClick={() => tvOpenSettings()} className={cn(TILE, "h-[15rem] w-[18rem] items-start justify-end p-6")}>
          <Settings2 className="mb-auto h-12 w-12 text-muted-foreground" aria-hidden="true" />
          <span className="text-[1.6rem] font-bold">TV settings</span>
          <span className="text-[1rem] text-muted-foreground">Wi-Fi, picture, sound, inputs</span>
        </button>
        {hasStore && (
          <button data-dpad type="button" onClick={open(PLAY_STORE)} className={cn(TILE, "h-[15rem] w-[18rem] items-start justify-end p-6")}>
            <Store className="mb-auto h-12 w-12 text-muted-foreground" aria-hidden="true" />
            <span className="text-[1.6rem] font-bold">Get apps</span>
            <span className="text-[1rem] text-muted-foreground">Google Play Store</span>
          </button>
        )}
      </div>

      {apps === null ? <p className="text-[1.3rem] text-muted-foreground">Loading your apps…</p> : (
        <>
          {shelves.map((s) => (
            <Shelf key={s.key} title={s.title}>
              {s.items.map((a) => <AppTile key={a.package} app={a} onClick={open(a.package)} />)}
              {!s.items.length && <Hint shelf={s.key} hasStore={hasStore} onStore={open(PLAY_STORE)} />}
            </Shelf>
          ))}
          {rest.length > 0 && <Shelf title="All apps">{rest.map((a) => <AppTile key={a.package} app={a} onClick={open(a.package)} />)}</Shelf>}
        </>
      )}
    </div>
  );
}

function Shelf({ title, children }) {
  return (
    <section aria-label={title} className="mb-8">
      <h2 className="mb-3 text-[1.5rem] font-bold">{title}</h2>
      <div className="flex gap-5 overflow-x-auto px-1 py-3">{children}</div>
    </section>
  );
}

function AppTile({ app, onClick }) {
  return (
    <button data-dpad type="button" onClick={onClick} aria-label={app.label} className={cn(TILE, "h-[9rem] w-[16rem] items-center justify-center")}>
      {app.banner
        ? <img src={app.banner} alt="" className="h-full w-full object-cover" />
        : (
          <span className="flex h-full w-full flex-col items-center justify-center gap-2 p-3">
            {app.icon ? <img src={app.icon} alt="" className="h-16 w-16 rounded-xl" /> : <Tv className="h-12 w-12 text-muted-foreground" aria-hidden="true" />}
            <span className="max-w-full truncate text-[1.1rem] font-semibold">{app.label}</span>
          </span>
        )}
    </button>
  );
}

const HINTS = {
  watch: "Get YouTube, Prime Video or Netflix from the Play Store.",
  music: "Get YouTube Music, Spotify or Amazon Music from the Play Store.",
  phone: "To play music from an iPhone (Apple Music), get AirPlay Server or AirScreen from the Play Store, then choose the TV in AirPlay on the phone. From an Android phone, use the cast button in YouTube Music or Spotify.",
};
function Hint({ shelf, hasStore, onStore }) {
  return (
    <button data-dpad type="button" onClick={hasStore ? onStore : undefined} className={cn(TILE, "h-[9rem] w-[34rem] flex-row items-center gap-4 border-dashed border-border p-5")}>
      {shelf === "phone" ? <Cast className="h-10 w-10 shrink-0 text-muted-foreground" aria-hidden="true" /> : <Plus className="h-10 w-10 shrink-0 text-muted-foreground" aria-hidden="true" />}
      <span className="text-[1.1rem] leading-snug text-muted-foreground">{HINTS[shelf]}</span>
    </button>
  );
}
