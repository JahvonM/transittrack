import { describe, expect, it } from "vitest";
import { asleep, cleanMessage, activeMessage, cleanOfficeHours, feedPickups, inOfficeHours, nextWake } from "../../../base44/shared/officeDisplay.ts";

// Grenada is UTC-4: local 07:00 is 11:00Z. 2026-12-21 is a Monday.
const at = (iso) => Date.parse(iso);

describe("office hours", () => {
  const weekdays = { on: true, days: [1, 2, 3, 4, 5], start: "07:00", end: "17:00" };
  it("is on inside the hours on open days, off outside and on closed days", () => {
    expect(inOfficeHours(weekdays, at("2026-12-21T11:00:00Z"))).toBe(true); // Mon 07:00
    expect(inOfficeHours(weekdays, at("2026-12-21T10:59:00Z"))).toBe(false); // Mon 06:59
    expect(inOfficeHours(weekdays, at("2026-12-21T21:00:00Z"))).toBe(false); // Mon 17:00
    expect(inOfficeHours(weekdays, at("2026-12-26T15:00:00Z"))).toBe(false); // Sat 11:00
    expect(inOfficeHours({ ...weekdays, on: false }, at("2026-12-26T15:00:00Z"))).toBe(true);
  });
  it("handles hours that run past midnight", () => {
    const nights = { on: true, days: [5], start: "18:00", end: "02:00" }; // Friday night
    expect(inOfficeHours(nights, at("2026-12-26T04:30:00Z"))).toBe(true); // Sat 00:30, still Friday's
    expect(inOfficeHours(nights, at("2026-12-26T06:30:00Z"))).toBe(false); // Sat 02:30
    expect(inOfficeHours(nights, at("2026-12-25T22:30:00Z"))).toBe(true); // Fri 18:30
  });
  it("knows when the screen next comes on, and a hand-turned-on screen stays on", () => {
    expect(new Date(nextWake(weekdays, at("2026-12-25T22:00:00Z"))).toISOString()).toBe("2026-12-28T11:00:00.000Z"); // Fri 18:00 → Mon 07:00
    expect(asleep({ office_hours: weekdays }, at("2026-12-21T11:30:00Z"))).toBeNull();
    expect(asleep({ office_hours: weekdays }, at("2026-12-21T22:00:00Z"))).toEqual({ until: "2026-12-22T11:00:00.000Z" });
    expect(asleep({ office_hours: weekdays, hours_skip_until: "2026-12-22T11:00:00.000Z" }, at("2026-12-21T22:00:00Z"))).toBeNull();
  });
  it("cleans what is saved", () => {
    expect(cleanOfficeHours({ on: true, days: [9, 1, 1, "2"], start: "7am", end: "18:00" })).toEqual({ on: true, days: [1], start: "06:00", end: "18:00" });
    expect(cleanOfficeHours({ on: true, days: [], start: "07:00", end: "17:00" }).on).toBe(false);
    expect(cleanOfficeHours(null)).toEqual({ on: false, days: [1, 2, 3, 4, 5, 6], start: "06:00", end: "19:00" });
  });
});

describe("messages and the pickups board", () => {
  const NOW = at("2026-12-21T15:00:00Z"); // Mon 11:00
  it("a message is plain text, lasts the minutes chosen, then disappears", () => {
    const m = cleanMessage({ text: " Bus 4 <late> ", minutes: 5 }, NOW);
    expect(m.text).toBe("Bus 4 late");
    expect(m.until).toBe("2026-12-21T15:05:00.000Z");
    expect(cleanMessage({ text: "x", minutes: 999 }, NOW).until).toBe("2026-12-21T15:15:00.000Z");
    expect(() => cleanMessage({ text: "   " }, NOW)).toThrow(/Type or say/);
    expect(activeMessage({ message: m }, NOW + 4 * 60_000)?.text).toBe("Bus 4 late");
    expect(activeMessage({ message: m }, NOW + 6 * 60_000)).toBeNull();
  });
  it("lists jobs and shift pickups from 30 minutes ago to 12 hours ahead, soonest first", () => {
    const jobs = [
      { id: "a", kind: "Transfer", client_name: "Coyaba", pickup_name: "Coyaba", vehicle_name: "Bus 1", driver_name: "Kevin", status: "scheduled", scheduled_time: "2026-12-21T15:20:00Z", guests: 4 },
      { id: "b", kind: "Tour", status: "completed", scheduled_time: "2026-12-21T15:30:00Z" },
      { id: "c", kind: "Tour", status: "scheduled", scheduled_time: "2026-12-21T13:00:00Z" },
      { id: "d", kind: "Airport pickup", status: "on_the_way", scheduled_time: "2026-12-21T13:00:00Z", vehicle_name: "Bus 5" },
    ];
    const staff = { shifts: [{ id: "s1", name: "Afternoon", workplace_name: "Sandals", pickup_min: 14 * 60, buses: ["Bus 2"], count: 18 }, { id: "s2", name: "Morning", pickup_min: 6 * 60, buses: [], count: 9 }] };
    const rows = feedPickups({}, jobs, staff, NOW);
    expect(rows.map((r) => r.id)).toEqual(["job:d", "job:a", "shift:s1"]);
    expect(rows[1]).toMatchObject({ title: "Coyaba", detail: "Coyaba", bus: "Bus 1", driver: "Kevin", guests: 4 });
    expect(rows[2]).toMatchObject({ kind: "shift", title: "Afternoon", detail: "Sandals", bus: "Bus 2", guests: 18, at: "2026-12-21T18:00:00.000Z" });
  });
});

// The database only accepts what the entity files list (gen-schema turns
// enums into checks). A screen added to LAYOUTS but not there fails to save.
describe("stored lists match the code", () => {
  it("every screen and note kind is allowed by the database", async () => {
    const { readFileSync } = await import("node:fs");
    const { LAYOUTS, NOTE_KINDS } = await import("../../../base44/shared/officeDisplay.ts");
    const read = (name) => JSON.parse(readFileSync(new URL(`../../../base44/entities/${name}.jsonc`, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, ""));
    expect([...read("OfficeDisplay").properties.layout.enum].sort()).toEqual([...LAYOUTS].sort());
    expect([...read("OfficeNote").properties.kind.enum].sort()).toEqual([...NOTE_KINDS].sort());
  });
});
