import { describe, expect, it } from "vitest";
import { LAYOUTS, cleanSettings, feedBookings, layoutsInUse } from "../../../base44/shared/officeDisplay.ts";

const NOW = Date.parse("2026-12-22T10:00:00.000Z");
const display = { company_ids: ["a"], vehicle_ids: [] };
const row = (over = {}) => ({
  id: "r1", company_id: "a", status: "new", service: "airport_pickup", requested_time: "2026-12-22T14:00:00.000Z",
  pickup: "Airport", dropoff: "Hotel", guests: 3, name: "Ann Guest", phone: "555-0100", email: "ann@example.com",
  created_date: "2026-12-22T09:00:00.000Z", ...over,
});

describe("office display: calendar and bookings layouts", () => {
  it("accepts the two new layouts and nothing else new", () => {
    expect(LAYOUTS).toEqual(expect.arrayContaining(["calendar", "bookings"]));
    expect(cleanSettings({ name: "TV", kind: "paired", company_ids: ["a"], layout: "bookings" }, { companies: [{ id: "a" }], creating: true }).layout).toBe("bookings");
    expect(cleanSettings({ name: "TV", kind: "paired", company_ids: ["a"], layout: "calendar" }, { companies: [{ id: "a" }], creating: true }).layout).toBe("calendar");
    expect(cleanSettings({ name: "TV", kind: "paired", company_ids: ["a"], layout: "nonsense" }, { companies: [{ id: "a" }], creating: true }).layout).toBe("fleet");
    expect(layoutsInUse({ layout: "bookings" }).has("bookings")).toBe(true);
  });

  it("lists only new requests in the display's companies, soonest first, with no contact details", () => {
    const rows = [
      row({ id: "late", requested_time: "2026-12-22T18:00:00.000Z" }),
      row({ id: "early", requested_time: "2026-12-22T12:00:00.000Z" }),
      row({ id: "done", status: "confirmed" }),
      row({ id: "other", company_id: "zzz" }),
    ];
    const out = feedBookings(display, rows, NOW);
    expect(out.map((b) => b.id)).toEqual(["early", "late"]);
    expect(JSON.stringify(out)).not.toMatch(/555-0100|ann@example\.com/);
    expect(out[0].kind).toBe("Airport pickup");
    expect(out[0].waiting_ms).toBe(3_600_000);
  });

  it("shows a guest's name only when the display allows guest names", () => {
    expect(feedBookings(display, [row()], NOW)[0].name).toBe("");
    expect(feedBookings({ ...display, show_guest_names: true }, [row()], NOW)[0].name).toBe("Ann Guest");
  });
});

import { NOTE_MAX, feedNotes } from "../../../base44/shared/officeDisplay.ts";

describe("office display: notes and to-do", () => {
  it("allows the two list layouts", () => {
    expect(LAYOUTS).toEqual(expect.arrayContaining(["notes", "todo"]));
  });
  it("sends only text and state, strips markup, trims length, and ticks only to-dos", () => {
    const out = feedNotes([
      { id: "1", kind: "todo", text: "Wash <b>bus</b> 3", done: true, operator_id: "secret-op" },
      { id: "2", kind: "note", text: "x".repeat(NOTE_MAX + 50), done: true },
      { id: "3", kind: "other", text: "dropped" },
    ]);
    expect(out.map((n) => n.id)).toEqual(["1", "2"]);
    expect(out[0].text).not.toMatch(/[<>]/);
    expect(out[0].done).toBe(true);
    expect(out[1].done).toBe(false);
    expect(out[1].text.length).toBe(NOTE_MAX);
    expect(JSON.stringify(out)).not.toContain("secret-op");
  });
});
