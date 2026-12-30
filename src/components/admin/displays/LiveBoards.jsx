import React from "react";
import { ExternalLink, Plane, Tv } from "lucide-react";
import { LIVE_BOARDS } from "@/lib/liveBoards";

// Links to public airport boards, opened in a new tab on the iPad or PC.
// The TV does not show them; the Flights screen uses the times entered on jobs.
export default function LiveBoards({ displays = [], busyId = "", onShow = null }) {
  // Only a TV running the McSween TV app can show a board full screen.
  const tv = displays.find((x) => x.connected && x.online) || displays.find((x) => x.connected);
  return (
    <section aria-label="Live airport boards" className="mb-6 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="mb-3 flex items-center gap-2">
        <Plane className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        <div>
          <h2 className="text-lg font-bold">Live airport boards</h2>
          <p className="text-body-sm text-muted-foreground">Check if a flight is delayed or landed. Open one here, or put it on the TV. The Flights screen on the TV shows only the times you entered.</p>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {LIVE_BOARDS.map((b) => (
          <div key={b.id} className="flex min-h-[4.5rem] items-center justify-between gap-3 rounded-2xl border border-border bg-background p-4">
            <span>
              <span className="block text-base font-bold leading-tight">{b.name}</span>
              <span className="block text-body-sm text-muted-foreground">{b.detail}</span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              {onShow && tv && (
                <button type="button" disabled={busyId === tv.id} onClick={() => onShow(tv, b)} aria-label={`Show ${b.name} on the TV`}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary px-3 text-body-sm font-semibold text-primary-foreground active:scale-[0.97] disabled:opacity-60">
                  <Tv className="h-4 w-4" aria-hidden="true" />Show on TV
                </button>
              )}
              <a href={b.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${b.name} in a new tab`}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-border hover:bg-accent active:scale-[0.97]">
                <ExternalLink className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              </a>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
