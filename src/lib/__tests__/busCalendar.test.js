import { describe, it, expect } from "vitest";
import { busCalendar, icsTime } from "../busCalendar";

const days = [
  { date: "2026-12-14", shift: { name: "Morning" }, pickup: { bus_name: "St.George", stop_name: "Grand Roy, junction", minute: 290, leaves: 285, arrive: 330 }, dropoff: { bus_name: "St.George", leaves: 1170 } },
  { date: "2026-12-15", shift: null, special: "off" },
  { date: "2026-12-16", shift: { name: "Late" }, pickup: { bus_name: "Grenville", stop_name: "", minute: null, leaves: 840, arrive: null }, dropoff: null },
];

describe("bus times calendar", () => {
  it("writes Grenada times in UTC", () => {
    expect(icsTime("2026-12-14", 290)).toBe("20261214T085000Z");
    expect(icsTime("2026-12-14", 1230)).toBe("20261215T003000Z");
  });
  it("has an event for each pickup and home bus, with a reminder before pickup", () => {
    const { text, count } = busCalendar(days, { now: Date.parse("2026-12-13T12:00:00Z") });
    expect(count).toBe(3);
    expect(text.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(text).toContain("UID:2026-12-14-pickup@transittrack-bus-times");
    expect(text).toContain("DTSTART:20261214T085000Z\r\nDTEND:20261214T093000Z");
    expect(text).toContain("SUMMARY:Bus to work · St.George");
    expect(text).toContain("LOCATION:Grand Roy\\, junction");
    expect(text).toContain("TRIGGER:-PT15M");
    expect(text).toContain("SUMMARY:Bus home · St.George");
    // No stop time: the event is when the bus leaves, for half an hour.
    expect(text).toContain("DTSTART:20261216T180000Z\r\nDTEND:20261216T183000Z");
    expect(text).not.toContain("2026-12-15");
    expect(text.trim().split("\r\n").every((l) => l.length <= 75)).toBe(true);
  });
  it("is empty without shifts", () => {
    expect(busCalendar([{ date: "2026-12-15", shift: null }]).count).toBe(0);
  });
});
