import React, { useEffect, useRef, useState } from "react";
import { Bus, CalendarDays, ChevronLeft, ChevronRight, ClipboardList, Clock, FileText, House, Inbox, IdCard, Mic, MicOff, MonitorUp, NotebookPen, Power, RotateCw, Users, Video, Wand2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { haptics } from "@/lib/haptics";
import { useToast } from "@/components/ui/use-toast";
import { speechSupported } from "@/lib/officeNotes";
import { describeTvAction, parseTvCommand } from "@/lib/tvVoice";

// The iPad's "Home" for the TV: big tiles, one tap changes what the screen
// shows. The TV itself only displays (see /display); the choice is saved on
// the server and the screen follows within a few seconds. Below the tiles:
// Back / Next, Refresh, Show on TV (brings the McSween TV app to the front),
// TV home (the McSween TV app opens the TV's home screen),
// Screen off/on, and a mic ("show the cameras", "next screen").

const TILES = [
  { layout: "fleet", label: "Fleet", detail: "Live map of the buses", icon: Bus },
  { layout: "calendar", label: "Calendar", detail: "Today's jobs in time order", icon: CalendarDays },
  { layout: "bookings", label: "Bookings", detail: "Requests waiting for an answer", icon: Inbox },
  { layout: "staff", label: "Staff", detail: "Who works today", icon: Users },
  { layout: "drivers", label: "Drivers", detail: "Who drives which bus", icon: IdCard },
  { layout: "clock", label: "Clock", detail: "Next three pickups", icon: Clock },
  { layout: "report", label: "Day report", detail: "The day so far", icon: FileText },
  { layout: "cameras", label: "Bus cameras", detail: "Map and live camera views", icon: Video },
  { layout: "notes", label: "Notes", detail: "Your notes, big on the TV", icon: NotebookPen },
  { layout: "todo", label: "To-do", detail: "Your list, tick things off", icon: ClipboardList },
  { layout: "auto", label: "Auto", detail: "Follow the timetable", icon: Wand2, needsTimetable: true },
];

const BUTTON = "flex min-h-[3.5rem] items-center justify-center gap-2 rounded-2xl border border-border bg-background px-4 text-base font-semibold hover:bg-accent disabled:opacity-50 active:scale-[0.98]";

export default function TvRemote({ displays, busyId, onShow, onCommand, onBlank }) {
  const { toast } = useToast();
  const usable = displays.filter((d) => d.connected && d.status !== "revoked");
  const [listening, setListening] = useState(false);
  const rec = useRef(null);
  const [pick, setPick] = useState(usable[0]?.id || "");
  useEffect(() => { if (!usable.some((d) => d.id === pick)) setPick(usable[0]?.id || ""); }, [usable.map((d) => d.id).join(), pick]);
  const d = usable.find((x) => x.id === pick);
  if (!d) return null;
  const busy = busyId === d.id;
  const labels = Object.fromEntries(TILES.map((t) => [t.layout, t.label]));
  const hasCameras = (d.camera_device_ids || []).length > 0;
  const hasTimetable = (d.auto_schedule || []).length > 0;

  const run = (a) => {
    if (a.type === "layout") return onShow(d, a.layout);
    if (a.type === "blank") return onBlank(d, a.blanked);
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
      const action = heard.map((h) => parseTvCommand(h, { hasCameras, hasTimetable })).find(Boolean);
      if (!action) { toast({ title: "Didn't catch that", description: `Heard "${heard[0] || ""}". Try "show the cameras" or "next screen".` }); return; }
      if (d.blanked && !(action.type === "blank")) { toast({ title: "The screen is off", description: 'Say "turn the screen on" first.' }); return; }
      toast({ title: describeTvAction(action, labels), description: `Heard "${heard[0]}"` });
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
  return (
    <section aria-label="TV remote" className="mb-6 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">TV remote</h2>
          <p className="text-body-sm text-muted-foreground">Tap to change what {d.name} shows. It follows within a few seconds.</p>
        </div>
        {usable.length > 1 && (
          <div role="group" aria-label="Which screen" className="flex flex-wrap gap-2">
            {usable.map((x) => (
              <button key={x.id} type="button" aria-pressed={x.id === d.id} onClick={() => setPick(x.id)}
                className={cn("min-h-[44px] rounded-full border px-4 text-sm font-semibold", x.id === d.id ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent")}>{x.name}</button>
            ))}
          </div>
        )}
      </div>
      {d.blanked && (
        <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4">
          <p className="font-semibold">{d.name} is turned off: it shows nothing.</p>
          <button type="button" disabled={busy} onClick={() => { haptics.tap?.(); onBlank(d, false); }} className={BUTTON}>
            <Power className="h-5 w-5" aria-hidden="true" /> Turn screen on
          </button>
        </div>
      )}
      <div className={cn("grid grid-cols-2 gap-3 md:grid-cols-3", d.blanked && "pointer-events-none opacity-50")} aria-disabled={d.blanked || undefined}>
        {TILES.filter((t) => !t.needsTimetable || (d.auto_schedule || []).length > 0).map((t) => {
          const timed = (d.auto_schedule || []).length > 0 && d.auto_on !== false;
          const on = t.layout === "auto" ? timed : !timed && d.layout === t.layout;
          const Icon = t.icon;
          return (
            <button key={t.label} type="button" disabled={!t.layout || busy} aria-pressed={on || undefined}
              onClick={() => { haptics.tap?.(); onShow(d, t.layout); }}
              className={cn(
                "flex min-h-[7rem] flex-col items-start justify-between rounded-2xl border p-4 text-left transition-colors active:scale-[0.98]",
                on ? "border-primary bg-primary/10" : "border-border bg-background hover:bg-accent",
                !t.layout && "opacity-50",
              )}>
              <Icon className={cn("h-7 w-7", on ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
              <span>
                <span className="block text-lg font-bold leading-tight">{t.label}</span>
                <span className="block text-body-sm text-muted-foreground">{t.detail}</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <button type="button" disabled={busy || d.blanked} onClick={() => { haptics.tap?.(); onCommand(d, "previous"); }} className={BUTTON}><ChevronLeft className="h-5 w-5" aria-hidden="true" /> Back</button>
        <button type="button" disabled={busy || d.blanked} onClick={() => { haptics.tap?.(); onCommand(d, "next"); }} className={BUTTON}>Next <ChevronRight className="h-5 w-5" aria-hidden="true" /></button>
        <button type="button" disabled={busy || d.blanked} onClick={() => { haptics.tap?.(); onCommand(d, "refresh"); }} className={BUTTON}><RotateCw className="h-5 w-5" aria-hidden="true" /> Refresh TV</button>
        <button type="button" disabled={busy} onClick={() => { haptics.tap?.(); onCommand(d, "front"); }} className={BUTTON} title="Brings the McSween TV app back to the front of the TV"><MonitorUp className="h-5 w-5" aria-hidden="true" /> Show on TV</button>
        <button type="button" disabled={busy} onClick={() => { haptics.tap?.(); onCommand(d, "home"); }} className={BUTTON} title="Leaves the office screen for the TV's home screen (McSween TV app)"><House className="h-5 w-5" aria-hidden="true" /> TV home</button>
        {!d.blanked && <button type="button" disabled={busy} onClick={() => { haptics.tap?.(); onBlank(d, true); }} className={BUTTON}><Power className="h-5 w-5" aria-hidden="true" /> Screen off</button>}
        {speechSupported() && (
          <button type="button" onClick={listen} aria-pressed={listening} className={cn(BUTTON, listening && "border-primary bg-primary text-primary-foreground hover:bg-primary")}>
            {listening ? <MicOff className="h-5 w-5" aria-hidden="true" /> : <Mic className="h-5 w-5" aria-hidden="true" />}
            {listening ? "Listening…" : "Speak"}
          </button>
        )}
      </div>
      {speechSupported() && <p className="mt-2 text-body-sm text-muted-foreground">Tap Speak and say, for example, "show the cameras", "next screen" or "turn the screen off".</p>}
    </section>
  );
}
