import React, { useEffect, useState } from "react";
import {
  AppWindow, BellRing, ChevronLeft, ChevronRight, FastForward, Home as HomeIcon, House, LayoutGrid, Megaphone, Mic, MicOff, Moon, MonitorUp, Pause, Play,
  ExternalLink, Plane, Power, Repeat, Rewind, RotateCw, SkipBack, SkipForward, SlidersHorizontal, Sunrise, Radio, Volume1, Volume2, VolumeX, Wand2, Youtube, Briefcase,
} from "lucide-react";
import { favourites } from "@/lib/tvCatalogue";
import { LIVE_BOARDS } from "@/lib/liveBoards";
import { cn } from "@/lib/utils";
import { haptics } from "@/lib/haptics";
import { useToast } from "@/components/ui/use-toast";
import { speechSupported } from "@/lib/officeNotes";
import { clock } from "@/lib/officeDisplay";
import { TILES, SCENES, MessagePanel, RotationPanel, VideoPanel } from "@/components/admin/displays/TvRemote";
import { SpeakRemote } from "@/components/admin/displays/useSpeakRemote";

// The wall iPad's remote, laid out like a smart-home app: four sections in a
// bar along the bottom (Home, Screens, Remote, Office), big rounded tiles that
// light up when they are on, scenes at the top, and a playback pad for the
// apps on the TV. Same actions as the admin's TV remote (TvRemote); this is
// only another way of laying them out, tuned for a 9.7-inch iPad (1024 x 768
// or 768 x 1024).

// The screens, grouped by what they are about.
const GROUPS = [
  ["Operations", ["dispatch", "pickups", "fleet", "calendar", "checkins", "bookings", "clock", "week"]],
  ["People", ["staff", "drivers", "timeoff", "notices"]],
  ["Workshop", ["maintenance", "expiry", "fuel", "stock"]],
  ["Reports", ["briefing", "report", "scoreboard", "flights"]],
  ["Office", ["notes", "todo"]],
];
const SCENE_ICONS = { Opening: Sunrise, "Busy day": Radio, Closing: Moon };
const SCENE_DETAIL = { Opening: "Morning briefing", "Busy day": "Jobs, pickups and the map in turn", Closing: "The day's report" };

const TABS = [
  ["home", "Home", HomeIcon],
  ["screens", "Screens", LayoutGrid],
  ["remote", "Remote", SlidersHorizontal],
  ["office", "Office", Briefcase],
];

// A round button (the playback pad): big enough for a thumb, pressed it dips.
function Round({ label, onPress, icon: Icon, size = "md", primary = false, disabled = false }) {
  return (
    <button type="button" aria-label={label} disabled={disabled} onClick={() => { haptics.tap?.(); onPress(); }}
      className={cn(
        "grid shrink-0 place-items-center rounded-full border transition-[transform,background-color] duration-150 active:scale-90 disabled:opacity-50",
        size === "lg" ? "h-24 w-24" : size === "sm" ? "h-14 w-14" : "h-[4.5rem] w-[4.5rem]",
        primary ? "border-primary bg-primary text-primary-foreground shadow-md" : "border-border bg-background hover:bg-accent",
      )}>
      <Icon className={size === "lg" ? "h-10 w-10" : size === "sm" ? "h-6 w-6" : "h-8 w-8"} aria-hidden="true" />
    </button>
  );
}

// A tile that lights up when on, like a switch in a smart-home app.
function Tile({ label, detail, icon: Icon, on = false, onPress, disabled = false, pressed, className }) {
  return (
    <button type="button" disabled={disabled} aria-pressed={pressed ?? (on || undefined)} onClick={() => { haptics.tap?.(); onPress(); }}
      className={cn(
        "flex min-h-[5.5rem] flex-col justify-between rounded-3xl border p-4 text-left transition-[transform,background-color,border-color] duration-150 active:scale-[0.97] disabled:opacity-50",
        on ? "border-primary bg-primary text-primary-foreground shadow-md" : "border-border bg-card hover:bg-accent",
        className,
      )}>
      <span className={cn("grid h-10 w-10 place-items-center rounded-full", on ? "bg-primary-foreground/20" : "bg-muted")}>
        <Icon className={cn("h-5 w-5", on ? "text-primary-foreground" : "text-muted-foreground")} aria-hidden="true" />
      </span>
      <span className="mt-3 block min-w-0">
        <span className="block text-base font-bold leading-tight">{label}</span>
        {detail && <span className={cn("block text-caption leading-tight", on ? "text-primary-foreground/80" : "text-muted-foreground")}>{detail}</span>}
      </span>
    </button>
  );
}

const Section = ({ title, children, className }) => (
  <section aria-label={title} className={cn("mt-6", className)}>
    <h2 className="mb-2.5 px-1 text-lg font-bold">{title}</h2>
    {children}
  </section>
);

export default function HomeRemote({ d, busy, onShow, onCommand, onBlank, onRotation, onMessage, onVideo, onKey, onOverlay, office, onTab }) {
  const { toast } = useToast();
  const [tab, setTab] = useState("home");
  const [panel, setPanel] = useState("");
  useEffect(() => { onTab?.(tab); }, [tab]);
  const off = d.blanked || !!d.asleep;
  const overlayOn = Date.parse(d.overlay_until || "") > Date.now();
  const hasTimetable = (d.auto_schedule || []).length > 0;
  const timed = hasTimetable && d.auto_on !== false;
  const rotating = d.rotate && (d.rotate_layouts || []).length >= 2;
  const labels = Object.fromEntries(TILES.map((t) => [t.layout, t.label]));
  const byLayout = Object.fromEntries(TILES.map((t) => [t.layout, t]));
  const apps = favourites(d.tv_apps || [], 12);
  const showing = timed ? "Following the timetable" : rotating ? `Taking turns: ${(d.rotate_layouts || []).map((l) => labels[l] || l).join(", ")}` : labels[d.layout] || "The office screen";
  const run = (a) => {
    if (a.type === "app") return onCommand(d, "open_app", { app: a.app.package, label: a.app.label });
    if (a.type === "layout") return onShow(d, a.layout);
    if (a.type === "blank") return onBlank(d, a.blanked);
    if (a.type === "message") return onMessage?.(d, { text: a.text, minutes: 15 });
    return onCommand(d, a.command);
  };
  const isOn = (layout) => (layout === "auto" ? timed : !timed && (rotating ? (d.rotate_layouts || []).includes(layout) : d.layout === layout));
  const togglePanel = (name) => setPanel((p) => (p === name ? "" : name));
  const sceneOn = (x) => (x.layouts ? rotating && x.layouts.length === (d.rotate_layouts || []).length && x.layouts.every((l) => (d.rotate_layouts || []).includes(l)) : !timed && !rotating && d.layout === x.layout);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 pb-28">
        {off && (
          <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-warning/40 bg-warning/10 p-4">
            <p className="flex items-center gap-2 font-semibold">
              {d.asleep && !d.blanked ? <Moon className="h-5 w-5" aria-hidden="true" /> : <Power className="h-5 w-5" aria-hidden="true" />}
              {d.blanked ? `${d.name} is turned off: it shows nothing.` : `${d.name} is off outside office hours${d.asleep?.until ? ` until ${clock(d.asleep.until)}` : ""}.`}
            </p>
            <button type="button" disabled={busy} onClick={() => onBlank(d, false)} className="min-h-12 rounded-2xl border border-border bg-background px-4 font-semibold active:scale-95">Turn screen on</button>
          </div>
        )}

        {tab === "home" && (
          <>
            <section aria-label="On the TV now" className="rounded-[2rem] border border-border bg-card p-5 shadow-sm">
              <p className="text-body-sm font-semibold text-muted-foreground">On the TV now</p>
              <p className="mt-1 text-3xl font-bold leading-tight">{off ? "Off" : showing}</p>
              <div className="mt-4 flex items-center gap-3">
                <Round label="Back" icon={ChevronLeft} disabled={busy || off} onPress={() => onCommand(d, "previous")} />
                <Round label="Next" icon={ChevronRight} disabled={busy || off} onPress={() => onCommand(d, "next")} />
                <span className="flex-1" />
                <Round label={off ? "Power on" : "Screen off"} icon={Power} primary={!off} disabled={busy} onPress={() => onBlank(d, !off)} />
              </div>
              {d.video && (
                <div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-primary/10 p-3">
                  <p className="min-w-0 flex-1 font-semibold"><Youtube className="mr-2 inline h-5 w-5 align-[-3px]" aria-hidden="true" />YouTube is playing on the TV until {clock(d.video.until)}</p>
                  <button type="button" disabled={busy} onClick={() => onVideo?.(d, { clear: true })} className="min-h-11 rounded-xl border border-border bg-background px-4 font-semibold active:scale-95">Stop the video</button>
                </div>
              )}
              {d.message && (
                <div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-primary/10 p-3">
                  <p className="min-w-0 flex-1 break-words font-semibold"><Megaphone className="mr-2 inline h-5 w-5 align-[-3px]" aria-hidden="true" />On the TV until {clock(d.message.until)}: {d.message.kind === "welcome" ? `Welcome, ${d.message.text}` : `“${d.message.text}”`}</p>
                  <button type="button" disabled={busy} onClick={() => onMessage?.(d, { clear: true })} className="min-h-11 rounded-xl border border-border bg-background px-4 font-semibold active:scale-95">Take it down</button>
                </div>
              )}
            </section>

            {!off && (
              <Section title="Scenes">
                <div role="group" aria-label="Scenes" className="grid grid-cols-3 gap-3">
                  {SCENES.filter((x) => x.layout || onRotation).map((x) => (
                    <Tile key={x.label} label={x.label} detail={SCENE_DETAIL[x.label]} icon={SCENE_ICONS[x.label] || Wand2} on={sceneOn(x)} pressed={sceneOn(x)} disabled={busy}
                      onPress={() => (x.layouts ? onRotation(d, { layouts: x.layouts, seconds: x.seconds }) : onShow(d, x.layout))} />
                  ))}
                </div>
              </Section>
            )}

            <Section title="Quick controls">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Tile label="Show on TV" detail="Bring McSween TV forward" icon={MonitorUp} disabled={busy} onPress={() => onCommand(d, "front")} />
                <Tile label="TV home" detail="The TV's own home screen" icon={House} disabled={busy} onPress={() => onCommand(d, "home")} />
                {onOverlay && (
                  <Tile label="Alerts over YouTube" detail={overlayOn ? `On until ${clock(d.overlay_until)}` : "Late buses over other apps"} icon={BellRing} on={overlayOn} pressed={overlayOn} disabled={busy}
                    onPress={() => onOverlay(d, overlayOn ? { on: false } : { on: true, hours: 4 })} />
                )}
                <Tile label="Refresh TV" detail="Reload the office screen" icon={RotateCw} disabled={busy || off} onPress={() => onCommand(d, "refresh")} />
                {speechSupported() && (
                  <SpeakRemote d={d} run={run} off={off} labels={labels} hasCameras={false} hasTimetable={hasTimetable} toast={toast}>
                    {({ listening, listen }) => (
                      <Tile label={listening ? "Listening…" : "Speak"} detail='Say "show the pickups"' icon={listening ? MicOff : Mic} on={listening} pressed={listening} onPress={listen} />
                    )}
                  </SpeakRemote>
                )}
              </div>
            </Section>
          </>
        )}

        {tab === "screens" && (
          <>
            {hasTimetable && (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Tile label="Auto" detail="Follow the timetable" icon={Wand2} on={isOn("auto")} pressed={isOn("auto")} disabled={busy || off} onPress={() => onShow(d, "auto")} />
              </div>
            )}
            {GROUPS.map(([title, layouts]) => (
              <Section key={title} title={title} className={cn("first:mt-0", hasTimetable && "first:mt-6")}>
                <div role="group" aria-label={title} className={cn("grid grid-cols-3 gap-3 md:grid-cols-4", off && "pointer-events-none opacity-50")}>
                  {layouts.map((l) => byLayout[l]).filter(Boolean).map((t) => (
                    <Tile key={t.layout} label={t.label} detail={t.detail} icon={t.icon} on={isOn(t.layout)} pressed={isOn(t.layout)} disabled={busy || off} onPress={() => onShow(d, t.layout)} />
                  ))}
                </div>
              </Section>
            ))}
            {onRotation && (
              <Section title="Take turns">
                <button type="button" disabled={busy || off} aria-expanded={panel === "rotate"} onClick={() => togglePanel("rotate")}
                  className="flex min-h-14 items-center gap-2 rounded-2xl border border-border bg-card px-4 font-semibold active:scale-[0.98] disabled:opacity-50"><Repeat className="h-5 w-5" aria-hidden="true" />Pick screens to show in turn</button>
                {panel === "rotate" && <RotationPanel d={d} busy={busy} onRotation={onRotation} onDone={() => setPanel("")} />}
              </Section>
            )}
          </>
        )}

        {tab === "remote" && (
          <>
            <section aria-label="Playback" className="rounded-[2rem] border border-border bg-card p-5 shadow-sm">
              <h2 className="text-lg font-bold">Playback and volume</h2>
              <p className="text-body-sm text-muted-foreground">For YouTube, music and the other apps on the TV. It can take a second to reach the TV.</p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-5">
                <div role="group" aria-label="Play" className="flex items-center gap-3">
                  <Round label="Previous" size="sm" icon={SkipBack} onPress={() => onKey("previous")} />
                  <Round label="Rewind" icon={Rewind} onPress={() => onKey("rewind")} />
                  <Round label="Play or pause" size="lg" primary icon={Play} onPress={() => onKey("play_pause")} />
                  <Round label="Fast-forward" icon={FastForward} onPress={() => onKey("forward")} />
                  <Round label="Next" size="sm" icon={SkipForward} onPress={() => onKey("next")} />
                </div>
                <div role="group" aria-label="Volume" className="flex items-center gap-3 rounded-full border border-border bg-background p-2">
                  <Round label="Volume down" size="sm" icon={Volume1} onPress={() => onKey("volume_down")} />
                  <Round label="Mute" size="sm" icon={VolumeX} onPress={() => onKey("mute")} />
                  <Round label="Volume up" size="sm" icon={Volume2} onPress={() => onKey("volume_up")} />
                </div>
              </div>
              <p className="mt-4 flex items-start gap-2 text-caption text-muted-foreground"><Pause className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />These press the TV's media keys. Moving around a menu inside YouTube needs the TV's own remote.</p>
            </section>

            {apps.length > 0 && (
              <Section title="Open on the TV">
                <div role="group" aria-label="Apps on the TV" className="grid grid-cols-3 gap-3 md:grid-cols-4">
                  {apps.map((a) => (
                    <Tile key={a.package} label={a.label} icon={/youtube/i.test(a.label) ? Youtube : AppWindow} disabled={busy} onPress={() => onCommand(d, "open_app", { app: a.package, label: a.label })} />
                  ))}
                </div>
              </Section>
            )}

            <Section title="Show on the TV">
              <div className="grid grid-cols-3 gap-3 md:grid-cols-4">
                {onVideo && <Tile label="YouTube link" detail="Play a song or video" icon={Youtube} on={panel === "video"} pressed={panel === "video"} onPress={() => togglePanel("video")} />}
                {onMessage && <Tile label="Message" detail="Big words across the TV" icon={Megaphone} on={panel === "message"} pressed={panel === "message"} onPress={() => togglePanel("message")} />}
              </div>
              {panel === "video" && onVideo && <VideoPanel d={d} busy={busy} onVideo={onVideo} onDone={() => setPanel("")} />}
              {panel === "message" && onMessage && <MessagePanel d={d} busy={busy} onMessage={onMessage} onDone={() => setPanel("")} />}
            </Section>

            <Section title="Airport boards">
              <div role="group" aria-label="Airport boards on the TV" className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {LIVE_BOARDS.map((b) => (
                  <div key={b.id} className="flex flex-col gap-2">
                    <Tile label={b.name} detail={b.detail} icon={Plane} disabled={busy} className="flex-1" onPress={() => onCommand(d, "web", { board: b.id, label: b.name })} />
                    <a href={b.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${b.name} on this iPad`}
                      className="flex min-h-11 items-center justify-center gap-1.5 rounded-2xl border border-border bg-card px-3 text-body-sm font-semibold active:scale-[0.97]">
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />Open here
                    </a>
                  </div>
                ))}
              </div>
              <p className="mt-2 px-1 text-caption text-muted-foreground">The tile shows the live board full screen on the TV (Back on the TV's own remote closes it). Open here opens it on this iPad.</p>
            </Section>
          </>
        )}

        {tab === "office" && <div className="min-h-0">{office}</div>}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div role="tablist" aria-label="Sections" className="flex gap-1 rounded-full border border-border bg-card/95 p-1.5 shadow-lg backdrop-blur">
          {TABS.map(([k, label, Icon]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { haptics.tap?.(); setTab(k); }}
              className={cn("flex min-h-12 min-w-[5.5rem] items-center justify-center gap-2 rounded-full px-5 text-base font-semibold transition-colors active:scale-95", tab === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent")}>
              <Icon className="h-5 w-5" aria-hidden="true" />{label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
