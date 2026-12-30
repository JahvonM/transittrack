import React, { useEffect, useRef, useState } from "react";
import {
  Bus, CalendarDays, ChevronLeft, ChevronRight, ClipboardList, Clock, FileText, House, Inbox, IdCard, ListOrdered, Megaphone, Mic, MicOff,
  Moon, MonitorUp, NotebookPen, Plane, Power, Repeat, RotateCw, Users, Video, Wand2, Wrench, Radio,
  Sunrise, UserCheck, CalendarRange, Trophy, Cake, FileWarning, Fuel, CalendarOff, Package, PartyPopper, Youtube, AppWindow,
} from "lucide-react";
import { appFromSpeech, favourites } from "@/lib/tvCatalogue";
import { cn } from "@/lib/utils";
import { haptics } from "@/lib/haptics";
import { useToast } from "@/components/ui/use-toast";
import { speechSupported } from "@/lib/officeNotes";
import { describeTvAction, parseTvCommand } from "@/lib/tvVoice";
import { clock } from "@/lib/officeDisplay";

// The iPad's "Home" for the TV: big tiles, one tap changes what the screen
// shows. The TV itself only displays (see /display); the choice is saved on
// the server and the screen follows within a second or two. Below the tiles:
// Back / Next, Refresh, Show on TV (brings the McSween TV app to the front),
// TV home (the McSween TV app opens the TV's home screen), Take turns (which
// screens rotate), Message (big across the TV for a few minutes), Screen
// off/on, and a mic ("show the cameras", "next screen", "message bus 4 is late").
// Used in Admin → Office displays and on the wall iPad (/tv-remote), where
// `wall` hides the cameras (an administrator starts those) and the chooser.

export const TILES = [
  { layout: "briefing", label: "Briefing", detail: "The day at a glance", icon: Sunrise },
  { layout: "fleet", label: "Fleet", detail: "Live map of the buses", icon: Bus },
  { layout: "calendar", label: "Calendar", detail: "Today's jobs in time order", icon: CalendarDays },
  { layout: "pickups", label: "Pickups", detail: "What's coming up next", icon: ListOrdered },
  { layout: "checkins", label: "Check-ins", detail: "Which drivers are in", icon: UserCheck },
  { layout: "bookings", label: "Bookings", detail: "Requests waiting for an answer", icon: Inbox },
  { layout: "staff", label: "Staff", detail: "Who works today", icon: Users },
  { layout: "drivers", label: "Drivers", detail: "Who drives which bus", icon: IdCard },
  { layout: "clock", label: "Clock", detail: "Next three pickups", icon: Clock },
  { layout: "week", label: "Week ahead", detail: "The next 7 days", icon: CalendarRange },
  { layout: "report", label: "Day report", detail: "The day so far", icon: FileText },
  { layout: "scoreboard", label: "Scoreboard", detail: "This month so far", icon: Trophy },
  { layout: "flights", label: "Flights", detail: "Landings and departures today", icon: Plane },
  { layout: "dispatch", label: "Dispatch", detail: "Jobs under way and late", icon: Radio },
  { layout: "maintenance", label: "Maintenance", detail: "Faults and services due", icon: Wrench },
  { layout: "expiry", label: "Due soon", detail: "Licences and services", icon: FileWarning },
  { layout: "timeoff", label: "Time off", detail: "Who is off or swapping", icon: CalendarOff },
  { layout: "fuel", label: "Fuel", detail: "Litres and km per bus", icon: Fuel },
  { layout: "stock", label: "Low stock", detail: "Workshop parts running low", icon: Package },
  { layout: "cameras", label: "Bus cameras", detail: "Map and live camera views", icon: Video },
  { layout: "notices", label: "Notices", detail: "Birthdays and holidays", icon: Cake },
  { layout: "notes", label: "Notes", detail: "Your notes, big on the TV", icon: NotebookPen },
  { layout: "todo", label: "To-do", detail: "Your list, tick things off", icon: ClipboardList },
  { layout: "auto", label: "Auto", detail: "Follow the timetable", icon: Wand2, needsTimetable: true },
];
const ROTATING = TILES.filter((t) => !["cameras", "auto"].includes(t.layout));
// One tap sets the screen for part of the day (using the same actions as the tiles).
const SCENES = [
  { label: "Opening", layout: "briefing" },
  { label: "Busy day", layouts: ["dispatch", "pickups", "fleet", "calendar"], seconds: 60 },
  { label: "Closing", layout: "report" },
];
const MINUTES = [5, 15, 60];
const SECONDS = [30, 60, 120];

const BUTTON = "flex min-h-[3.5rem] items-center justify-center gap-2 whitespace-nowrap rounded-2xl border border-border bg-background px-4 text-base font-semibold hover:bg-accent disabled:opacity-50 active:scale-[0.98]";
const CHIP = "min-h-[44px] rounded-full border px-4 text-sm font-semibold";

export default function TvRemote({ displays, busyId, onShow, onCommand, onBlank, onRotation, onMessage, onVideo, wall = false, className }) {
  const { toast } = useToast();
  const usable = displays.filter((d) => d.connected && d.status !== "revoked");
  const [listening, setListening] = useState(false);
  const [panel, setPanel] = useState("");
  const rec = useRef(null);
  const [pick, setPick] = useState(usable[0]?.id || "");
  useEffect(() => { if (!usable.some((d) => d.id === pick)) setPick(usable[0]?.id || ""); }, [usable.map((d) => d.id).join(), pick]);
  const d = usable.find((x) => x.id === pick);
  if (!d) return null;
  const busy = busyId === d.id;
  const labels = Object.fromEntries(TILES.map((t) => [t.layout, t.label]));
  const hasCameras = !wall && (d.camera_device_ids || []).length > 0;
  const hasTimetable = (d.auto_schedule || []).length > 0;
  const off = d.blanked || !!d.asleep;

  const apps = favourites(d.tv_apps || [], 12);
  const run = (a) => {
    if (a.type === "app") return onCommand(d, "open_app", { app: a.app.package, label: a.app.label });
    if (a.type === "layout") return onShow(d, a.layout);
    if (a.type === "blank") return onBlank(d, a.blanked);
    if (a.type === "message") return onMessage?.(d, { text: a.text, minutes: 15 });
    return onCommand(d, a.command);
  };
  // The mic: Safari turns speech into text, the words pick one action.
  const listen = () => {
    if (listening) { rec.current?.stop(); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    const r = new SR();
    r.lang = navigator.language || "en-US";
    r.interimResults = false;
    r.maxAlternatives = 3;
    r.onresult = (ev) => {
      const heard = [...(ev.results?.[0] || [])].map((x) => x.transcript);
      // "Open YouTube" / "play Spotify": an app on the TV, before anything else.
      const app = heard.map((h) => appFromSpeech(h, d.tv_apps || [])).find(Boolean);
      const action = app ? { type: "app", app } : heard.map((h) => parseTvCommand(h, { hasCameras, hasTimetable })).find(Boolean);
      if (!action) { toast({ title: "Didn't catch that", description: `Heard "${heard[0] || ""}". Try "show the pickups" or "next screen".` }); return; }
      if (off && !["blank", "message"].includes(action.type)) { toast({ title: "The screen is off", description: 'Say "turn the screen on" first.' }); return; }
      toast({ title: action.type === "app" ? `Opening ${action.app.label}` : describeTvAction(action, labels), description: `Heard "${heard[0]}"` });
      run(action);
    };
    r.onend = () => setListening(false);
    r.onerror = (ev) => {
      setListening(false);
      if (ev?.error === "not-allowed" || ev?.error === "service-not-allowed") toast({ title: "Microphone is off", description: "Allow the microphone for this site in Safari settings, then try again.", variant: "destructive" });
    };
    rec.current = r;
    setListening(true);
    haptics.tap?.();
    try { r.start(); } catch { setListening(false); }
  };
  const tap = (fn) => () => { haptics.tap?.(); fn(); };
  const toggle = (name) => setPanel((p) => (p === name ? "" : name));
  const tiles = TILES.filter((t) => (!t.needsTimetable || hasTimetable) && (t.layout !== "cameras" || !wall));
  return (
    <section aria-label="TV remote" className={cn("rounded-2xl border border-border bg-card p-4 sm:p-5", !wall && "mb-6", className)}>
      {!wall && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold">TV remote</h2>
            <p className="text-body-sm text-muted-foreground">Tap to change what {d.name} shows. It follows within a second or two.</p>
          </div>
          {usable.length > 1 && (
            <div role="group" aria-label="Which screen" className="flex flex-wrap gap-2">
              {usable.map((x) => (
                <button key={x.id} type="button" aria-pressed={x.id === d.id} onClick={() => setPick(x.id)}
                  className={cn(CHIP, x.id === d.id ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent")}>{x.name}</button>
              ))}
            </div>
          )}
        </div>
      )}
      {off && (
        <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4">
          <p className="flex items-center gap-2 font-semibold">
            {d.asleep && !d.blanked ? <Moon className="h-5 w-5" aria-hidden="true" /> : <Power className="h-5 w-5" aria-hidden="true" />}
            {d.blanked
              ? `${d.name} is turned off: it shows nothing.`
              : `${d.name} is off outside office hours${d.asleep?.until ? ` until ${dayClock(d.asleep.until)}` : ""}.`}
          </p>
          <button type="button" disabled={busy} onClick={tap(() => onBlank(d, false))} className={BUTTON}>
            <Power className="h-5 w-5" aria-hidden="true" /> Turn screen on
          </button>
        </div>
      )}
      {d.video && (
        <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-4">
          <p className="min-w-0 flex-1 font-semibold"><Youtube className="mr-2 inline h-5 w-5 align-[-3px]" aria-hidden="true" />YouTube is playing on the TV until {clock(d.video.until)}</p>
          <button type="button" disabled={busy} onClick={tap(() => onVideo?.(d, { clear: true }))} className={BUTTON}>Stop the video</button>
        </div>
      )}
      {d.message && (
        <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-4">
          <p className="min-w-0 flex-1 break-words font-semibold"><Megaphone className="mr-2 inline h-5 w-5 align-[-3px]" aria-hidden="true" />On the TV until {clock(d.message.until)}: {d.message.kind === "welcome" ? `Welcome, ${d.message.text}` : `“${d.message.text}”`}</p>
          <button type="button" disabled={busy} onClick={tap(() => onMessage?.(d, { clear: true }))} className={BUTTON}>Take it down</button>
        </div>
      )}
      <div className={cn("grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4", wall && "xl:grid-cols-5", off && "pointer-events-none opacity-50")} aria-disabled={off || undefined}>
        {tiles.map((t) => {
          const timed = hasTimetable && d.auto_on !== false;
          const rotating = d.rotate && (d.rotate_layouts || []).length >= 2;
          const on = t.layout === "auto" ? timed : !timed && (rotating ? (d.rotate_layouts || []).includes(t.layout) : d.layout === t.layout);
          const Icon = t.icon;
          return (
            <button key={t.label} type="button" disabled={busy} aria-pressed={on || undefined}
              onClick={tap(() => onShow(d, t.layout))}
              className={cn(
                // The wall iPad shows every tile and every button on one screen
                // (1180 x 820 on an iPad Air): its tiles are shorter, and the
                // one-line description is kept for screen readers only.
                "flex flex-col items-start justify-between rounded-2xl border text-left transition-colors active:scale-[0.98]",
                wall ? "min-h-[4.5rem] gap-1.5 p-3" : "min-h-[6rem] gap-2 p-3.5",
                on ? "border-primary bg-primary/10" : "border-border bg-background hover:bg-accent",
              )}>
              <Icon className={cn(wall ? "h-6 w-6" : "h-7 w-7", on ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
              <span className="min-w-0 max-w-full">
                <span className={cn("block font-bold leading-tight", wall ? "text-base" : "text-lg")}>{t.label}</span>
                <span className={cn("block text-body-sm text-muted-foreground", wall && "sr-only")}>{t.detail}</span>
              </span>
            </button>
          );
        })}
      </div>
      {!off && (
        <div role="group" aria-label="Scenes" className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-body-sm font-semibold text-muted-foreground">Scenes</span>
          {SCENES.filter((x) => x.layout || onRotation).map((x) => (
            <button key={x.label} type="button" disabled={busy} className={cn(CHIP, "border-border hover:bg-accent")}
              onClick={tap(() => (x.layouts ? onRotation(d, { layouts: x.layouts, seconds: x.seconds }) : onShow(d, x.layout)))}>{x.label}</button>
          ))}
        </div>
      )}
      <div className={cn("mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3", wall ? "lg:grid-cols-4" : "lg:grid-cols-5")}>
        <button type="button" disabled={busy || off} onClick={tap(() => onCommand(d, "previous"))} className={BUTTON}><ChevronLeft className="h-5 w-5" aria-hidden="true" /> Back</button>
        <button type="button" disabled={busy || off} onClick={tap(() => onCommand(d, "next"))} className={BUTTON}>Next <ChevronRight className="h-5 w-5" aria-hidden="true" /></button>
        {onRotation && <button type="button" disabled={busy || off} aria-expanded={panel === "rotate"} onClick={tap(() => toggle("rotate"))} className={cn(BUTTON, panel === "rotate" && "border-primary")}><Repeat className="h-5 w-5" aria-hidden="true" /> Take turns</button>}
        {onVideo && <button type="button" disabled={busy} aria-expanded={panel === "video"} onClick={tap(() => toggle("video"))} className={cn(BUTTON, panel === "video" && "border-primary")}><Youtube className="h-5 w-5" aria-hidden="true" /> YouTube</button>}
        {onMessage && <button type="button" disabled={busy} aria-expanded={panel === "message"} onClick={tap(() => toggle("message"))} className={cn(BUTTON, panel === "message" && "border-primary")}><Megaphone className="h-5 w-5" aria-hidden="true" /> Message</button>}
        <button type="button" disabled={busy || off} onClick={tap(() => onCommand(d, "refresh"))} className={BUTTON}><RotateCw className="h-5 w-5" aria-hidden="true" /> Refresh TV</button>
        <button type="button" disabled={busy} onClick={tap(() => onCommand(d, "front"))} className={BUTTON} title="Brings the McSween TV app back to the front of the TV"><MonitorUp className="h-5 w-5" aria-hidden="true" /> Show on TV</button>
        <button type="button" disabled={busy} onClick={tap(() => onCommand(d, "home"))} className={BUTTON} title="Leaves the office screen for the TV's home screen (McSween TV app)"><House className="h-5 w-5" aria-hidden="true" /> TV home</button>
        {!off && <button type="button" disabled={busy} onClick={tap(() => onBlank(d, true))} className={BUTTON}><Power className="h-5 w-5" aria-hidden="true" /> Screen off</button>}
        {speechSupported() && (
          <button type="button" onClick={listen} aria-pressed={listening} className={cn(BUTTON, listening && "border-primary bg-primary text-primary-foreground hover:bg-primary")}>
            {listening ? <MicOff className="h-5 w-5" aria-hidden="true" /> : <Mic className="h-5 w-5" aria-hidden="true" />}
            {listening ? "Listening…" : "Speak"}
          </button>
        )}
      </div>
      {apps.length > 0 && (
        <div role="group" aria-label="Apps on the TV" className="mt-3 rounded-2xl border border-border bg-background p-3">
          <p className="mb-2 flex items-center gap-2 text-body-sm font-semibold"><AppWindow className="h-4 w-4" aria-hidden="true" />Open on the TV</p>
          <div className="flex flex-wrap gap-2">
            {apps.map((a) => (
              <button key={a.package} type="button" disabled={busy} onClick={tap(() => onCommand(d, "open_app", { app: a.package, label: a.label }))}
                className={cn(CHIP, "border-border bg-card hover:bg-accent")}>{a.label}</button>
            ))}
          </div>
        </div>
      )}
      {panel === "rotate" && onRotation && <RotationPanel d={d} busy={busy} onRotation={onRotation} onDone={() => setPanel("")} />}
      {panel === "message" && onMessage && <MessagePanel d={d} busy={busy} onMessage={onMessage} onDone={() => setPanel("")} />}
      {panel === "video" && onVideo && <VideoPanel d={d} busy={busy} onVideo={onVideo} onDone={() => setPanel("")} />}
      {speechSupported() && <p className="mt-2 text-body-sm text-muted-foreground">Tap Speak and say, for example, "show the pickups", "next screen", "message the bus is late" or "turn the screen off".</p>}
    </section>
  );
}

// "7:00 AM" today, or "Mon 7:00 AM" another day.
function dayClock(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const day = new Intl.DateTimeFormat("en-US", { timeZone: "America/Grenada", weekday: "short" });
  return day.format(t) === day.format(Date.now()) ? clock(iso) : `${day.format(t)} ${clock(iso)}`;
}

function RotationPanel({ d, busy, onRotation, onDone }) {
  const [picked, setPicked] = useState(() => (d.rotate && (d.rotate_layouts || []).length >= 2 ? d.rotate_layouts : [d.layout].filter((l) => ROTATING.some((t) => t.layout === l))));
  const [seconds, setSeconds] = useState(SECONDS.includes(d.rotate_seconds) ? d.rotate_seconds : 60);
  const flip = (l) => setPicked((p) => (p.includes(l) ? p.filter((x) => x !== l) : [...p, l]));
  return (
    <div role="group" aria-label="Screens that take turns" className="mt-3 rounded-2xl border border-border bg-background p-4">
      <p className="mb-3 font-semibold">Pick the screens the TV shows in turn</p>
      <div className="flex flex-wrap gap-2">
        {ROTATING.map((t) => (
          <button key={t.layout} type="button" aria-pressed={picked.includes(t.layout)} onClick={() => flip(t.layout)}
            className={cn(CHIP, picked.includes(t.layout) ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent")}>{t.label}</button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-body-sm text-muted-foreground">Each one for</span>
        {SECONDS.map((s) => (
          <button key={s} type="button" aria-pressed={seconds === s} onClick={() => setSeconds(s)}
            className={cn(CHIP, seconds === s ? "border-primary bg-primary/10" : "border-border hover:bg-accent")}>{s < 60 ? `${s} sec` : `${s / 60} min`}</button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" disabled={busy || picked.length < 2} onClick={async () => { haptics.tap?.(); if (await onRotation(d, { layouts: picked, seconds })) onDone(); }}
          className={cn(BUTTON, "border-primary bg-primary text-primary-foreground hover:bg-primary/90")}>
          {picked.length < 2 ? "Pick at least two" : `Take turns (${picked.length})`}
        </button>
        {d.rotate && <button type="button" disabled={busy} onClick={async () => { haptics.tap?.(); if (await onRotation(d, { on: false })) onDone(); }} className={BUTTON}>Stop taking turns</button>}
      </div>
    </div>
  );
}

function MessagePanel({ d, busy, onMessage, onDone }) {
  const [text, setText] = useState("");
  const [minutes, setMinutes] = useState(15);
  const [welcome, setWelcome] = useState(false);
  const [listening, setListening] = useState(false);
  const listen = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    const r = new SR();
    r.lang = navigator.language || "en-US";
    r.interimResults = false;
    r.onresult = (ev) => setText(String(ev.results?.[0]?.[0]?.transcript || "").slice(0, 160));
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    setListening(true);
    try { r.start(); } catch { setListening(false); }
  };
  const send = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    haptics.tap?.();
    if (await onMessage(d, { text: text.trim(), minutes, ...(welcome ? { kind: "welcome" } : {}) })) { setText(""); onDone(); }
  };
  return (
    <form onSubmit={send} aria-label="Message on the TV" className="mt-3 rounded-2xl border border-border bg-background p-4">
      <div role="group" aria-label="What to show" className="mb-3 flex flex-wrap gap-2">
        <button type="button" aria-pressed={!welcome} onClick={() => { setWelcome(false); setMinutes(15); }} className={cn(CHIP, !welcome ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent")}><Megaphone className="mr-1.5 inline h-4 w-4 align-[-2px]" aria-hidden="true" />Message</button>
        <button type="button" aria-pressed={welcome} onClick={() => { setWelcome(true); setMinutes(60); }} className={cn(CHIP, welcome ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent")}><PartyPopper className="mr-1.5 inline h-4 w-4 align-[-2px]" aria-hidden="true" />Welcome a visitor</button>
      </div>
      <label htmlFor="tv-message" className="mb-2 block font-semibold">{welcome ? `Who to welcome on ${d.name}` : `Message to show big on ${d.name}`}</label>
      <div className="flex gap-2">
        <textarea id="tv-message" value={text} onChange={(e) => setText(e.target.value.slice(0, 160))} rows={2} maxLength={160}
          placeholder={welcome ? "The Coyaba Resort team" : "Bus 4 is running 20 minutes late"} className="min-h-[3.5rem] w-full resize-none rounded-xl border border-input bg-background px-3 py-2 text-base" />
        {speechSupported() && (
          <button type="button" onClick={listen} aria-pressed={listening} aria-label={listening ? "Listening" : "Say the message"} className={cn(BUTTON, "w-14 shrink-0 px-0", listening && "border-primary bg-primary text-primary-foreground")}>
            {listening ? <MicOff className="h-5 w-5" aria-hidden="true" /> : <Mic className="h-5 w-5" aria-hidden="true" />}
          </button>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-body-sm text-muted-foreground">For</span>
        {MINUTES.map((m) => (
          <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)}
            className={cn(CHIP, minutes === m ? "border-primary bg-primary/10" : "border-border hover:bg-accent")}>{m < 60 ? `${m} min` : "1 hour"}</button>
        ))}
        <button type="submit" disabled={busy || !text.trim()} className={cn(BUTTON, "ml-auto border-primary bg-primary text-primary-foreground hover:bg-primary/90")}>{welcome ? "Show the welcome" : "Show on the TV"}</button>
      </div>
    </form>
  );
}

// A YouTube link (a song, a playlist, a clip) to play on the office screen.
function VideoPanel({ d, busy, onVideo, onDone }) {
  const [url, setUrl] = useState("");
  const [hours, setHours] = useState(2);
  const paste = async () => { try { const t = await navigator.clipboard.readText(); if (t) setUrl(t.trim().slice(0, 300)); } catch { /* not allowed */ } };
  return (
    <form aria-label="YouTube on the TV" className="mt-3 rounded-2xl border border-border bg-background p-4" onSubmit={async (e) => {
      e.preventDefault();
      if (!url.trim()) return;
      haptics.tap?.();
      if (await onVideo(d, { url: url.trim(), hours })) { setUrl(""); onDone(); }
    }}>
      <label htmlFor="tv-video" className="mb-2 block font-semibold">YouTube link: a song, a playlist or a video</label>
      <div className="flex gap-2">
        <input id="tv-video" value={url} onChange={(e) => setUrl(e.target.value.slice(0, 300))} inputMode="url" placeholder="https://youtube.com/watch?v=…" className="min-h-[3.5rem] w-full rounded-xl border border-input bg-background px-3 text-base" />
        <button type="button" onClick={paste} className={cn(BUTTON, "shrink-0")}>Paste</button>
      </div>
      <p className="mt-1 text-caption text-muted-foreground">In YouTube or YouTube Music on this iPad: Share → Copy link, then Paste here. It plays over the office screen, with sound in the McSween TV app.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-body-sm text-muted-foreground">For up to</span>
        {[1, 2, 4, 8].map((h) => (
          <button key={h} type="button" aria-pressed={hours === h} onClick={() => setHours(h)} className={cn(CHIP, hours === h ? "border-primary bg-primary/10" : "border-border hover:bg-accent")}>{h} {h === 1 ? "hour" : "hours"}</button>
        ))}
        <button type="submit" disabled={busy || !url.trim()} className={cn(BUTTON, "ml-auto border-primary bg-primary text-primary-foreground hover:bg-primary/90")}>Play on the TV</button>
      </div>
    </form>
  );
}
