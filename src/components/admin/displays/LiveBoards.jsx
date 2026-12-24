import React from "react";
import { ExternalLink, Plane } from "lucide-react";
import { LIVE_BOARDS } from "@/lib/liveBoards";

// Links to public airport boards, opened in a new tab on the iPad or PC.
// The TV does not show them; the Flights screen uses the times entered on jobs.
export default function LiveBoards() {
  return (
    <section aria-label="Live airport boards" className="mb-6 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="mb-3 flex items-center gap-2">
        <Plane className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        <div>
          <h2 className="text-lg font-bold">Live airport boards</h2>
          <p className="text-body-sm text-muted-foreground">Check if a flight is delayed or landed. These open other websites; the Flights screen on the TV shows only the times you entered.</p>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {LIVE_BOARDS.map((b) => (
          <a key={b.id} href={b.url} target="_blank" rel="noopener noreferrer"
            className="flex min-h-[4.5rem] items-center justify-between gap-3 rounded-2xl border border-border bg-background p-4 transition-colors hover:bg-accent active:scale-[0.98]">
            <span>
              <span className="block text-base font-bold leading-tight">{b.name}</span>
              <span className="block text-body-sm text-muted-foreground">{b.detail}</span>
            </span>
            <ExternalLink className="h-5 w-5 shrink-0 text-muted-foreground" aria-label="opens in a new tab" />
          </a>
        ))}
      </div>
    </section>
  );
}
