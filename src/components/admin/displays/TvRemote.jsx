import React, { useEffect, useState } from "react";
import { Bus, CalendarDays, ClipboardList, Clock, FileText, Inbox, IdCard, NotebookPen, Plane, Users, Video, Wand2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { haptics } from "@/lib/haptics";

// The iPad's "Home" for the TV: big tiles, one tap changes what the screen
// shows. The TV itself only displays (see /display); the choice is saved on
// the server and the screen follows within a few seconds.

const TILES = [
  { layout: "fleet", label: "Fleet", detail: "Live map of the buses", icon: Bus },
  { layout: "calendar", label: "Calendar", detail: "Today's jobs in time order", icon: CalendarDays },
  { layout: "bookings", label: "Bookings", detail: "Requests waiting for an answer", icon: Inbox },
  { layout: "staff", label: "Staff", detail: "Who works today", icon: Users },
  { layout: "drivers", label: "Drivers", detail: "Who drives which bus", icon: IdCard },
  { layout: "clock", label: "Clock", detail: "Next three pickups", icon: Clock },
  { layout: "report", label: "Day report", detail: "The day so far", icon: FileText },
  { layout: "flights", label: "Flights", detail: "Landings and departures today", icon: Plane },
  { layout: "cameras", label: "Bus cameras", detail: "Map and live camera views", icon: Video },
  { layout: "notes", label: "Notes", detail: "Your notes, big on the TV", icon: NotebookPen },
  { layout: "todo", label: "To-do", detail: "Your list, tick things off", icon: ClipboardList },
  { layout: "auto", label: "Auto", detail: "Follow the timetable", icon: Wand2, needsTimetable: true },
];

export default function TvRemote({ displays, busyId, onShow }) {
  const usable = displays.filter((d) => d.connected && d.status !== "revoked" && !d.blanked);
  const [pick, setPick] = useState(usable[0]?.id || "");
  useEffect(() => { if (!usable.some((d) => d.id === pick)) setPick(usable[0]?.id || ""); }, [usable.map((d) => d.id).join(), pick]);
  const d = usable.find((x) => x.id === pick);
  if (!d) return null;
  const busy = busyId === d.id;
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
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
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
    </section>
  );
}
