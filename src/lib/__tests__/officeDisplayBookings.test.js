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

import { feedAlerts, feedStaff } from "../../../base44/shared/officeDisplay.ts";
import { bannerItems } from "../officeDisplay";

describe("office display: alerts banner", () => {
  const vehicles = [{ id: "v1", name: "Bus 1", in_service: true }, { id: "v2", name: "Bus 2", in_service: false }];
  it("counts late jobs, buses out and waiting bookings, and can be switched off", () => {
    const a = feedAlerts({}, { vehicles, jobs: [{ past_time_not_started: true }, { past_time_not_started: false }], bookings: [{ waiting_ms: 600_000 }, { waiting_ms: 60_000 }] });
    expect(a).toEqual({ late_jobs: 1, buses_out: ["Bus 2"], buses_out_count: 1, bookings_waiting: 2, newest_booking_ms: 60_000,
      maintenance_overdue: [], maintenance_overdue_count: 0, inspections_failed: [], inspections_failed_count: 0, late: [] });
    expect(feedAlerts({ show_alerts: false }, { vehicles, jobs: [], bookings: [] })).toBeNull();
  });
  it("turns the counts into short sentences, and says nothing when all is well", () => {
    const items = bannerItems({ late_jobs: 1, buses_out: ["Bus 2"], buses_out_count: 3, bookings_waiting: 1, newest_booking_ms: 30 * 60_000 });
    expect(items.map((i) => i.text)).toEqual(["1 job is past its time and not started", "Bus 2 and 2 more out of service", "1 booking request waiting"]);
    expect(bannerItems({ late_jobs: 0, buses_out: [], buses_out_count: 0, bookings_waiting: 0, newest_booking_ms: null })).toEqual([]);
    expect(bannerItems(null)).toEqual([]);
  });
  it("names buses overdue for service and with a failed inspection this week", () => {
    const now = Date.parse("2026-12-22T15:00:00.000Z");
    const a = feedAlerts({ company_ids: ["a"] }, {
      schedules: [{ company_id: "a", vehicle_name: "Bus 4", status: "overdue" }, { company_id: "a", vehicle_name: "Bus 1", status: "due" }, { company_id: "b", vehicle_name: "Other", status: "overdue" }],
      inspections: [{ company_id: "a", vehicle_name: "Bus 3", status: "failed", date: "2026-12-21T12:00:00.000Z" }, { company_id: "a", vehicle_name: "Bus 9", status: "failed", date: "2026-11-01T12:00:00.000Z" }],
    }, now);
    expect(a).toMatchObject({ maintenance_overdue: ["Bus 4"], maintenance_overdue_count: 1, inspections_failed: ["Bus 3"], inspections_failed_count: 1 });
    expect(bannerItems(a).map((i) => i.text)).toEqual(["Service overdue: Bus 4", "Failed inspection: Bus 3"]);
  });
});

describe("office display: staff on shift", () => {
  const NOW = Date.parse("2026-12-22T15:00:00.000Z"); // a Tuesday in Grenada
  const shift = { id: "s1", name: "Morning", active: true, times: { weekday: { pickup: "06:30", dropoff: "15:00" } }, runs: { to_work: { vehicle_id: "v1" } } };
  const rows = [{ company_id: "a", company_name: "Coyaba", shifts: [shift, { ...shift, id: "s2", active: false }], changes: [],
    assignments: [
      { person_name: "Ann Guest", days: { 2: "s1" } },
      { person_name: "Bo Guest", days: { 2: "s1" }, dates: { "2026-12-22": "off" } },
      { person_name: "Cy Guest", days: { 3: "s1" }, dates: { "2026-12-22": "s1" } },
    ] }];
  it("counts who works today, honours one-day changes, and hides names unless allowed", () => {
    const out = feedStaff({ company_ids: ["a"] }, rows, [{ id: "v1", name: "Bus 1" }], NOW);
    expect(out.shifts).toHaveLength(1);
    expect(out.shifts[0]).toMatchObject({ name: "Morning", pickup: "6:30 AM", dropoff: "3:00 PM", buses: ["Bus 1"], count: 2, people: [] });
    const named = feedStaff({ company_ids: ["a"], show_guest_names: true }, rows, [{ id: "v1", name: "Bus 1" }], NOW);
    expect(named.shifts[0].people).toEqual(["Ann Guest", "Cy Guest"]);
  });
});

import { cleanTimetable } from "../../../base44/shared/officeDisplay.ts";
import { timetableLayout, nextPickups, untilText } from "../officeDisplay";

describe("office display: timetable", () => {
  it("keeps valid rows in time order, drops cameras and repeats, and caps the list", () => {
    expect(cleanTimetable([{ from: "13:00", layout: "fleet" }, { from: "07:30", layout: "calendar" }, { from: "07:30", layout: "notes" }, { from: "9:00", layout: "fleet" }, { from: "10:00", layout: "cameras" }, null]))
      .toEqual([{ from: "07:30", layout: "calendar" }, { from: "13:00", layout: "fleet" }]);
    expect(cleanTimetable(Array.from({ length: 20 }, (_, i) => ({ from: `${String(i).padStart(2, "0")}:00`, layout: "fleet" })))).toHaveLength(8);
    expect(cleanTimetable("x")).toEqual([]);
  });
  it("the feed fetches what the timetable needs while it is on", () => {
    const d = { layout: "fleet", auto_schedule: [{ from: "07:00", layout: "calendar" }] };
    expect([...layoutsInUse(d)].sort()).toEqual(["calendar", "fleet"]);
    expect([...layoutsInUse({ ...d, auto_on: false })]).toEqual(["fleet"]);
  });
  it("picks the layout in force at the office's time, wrapping past midnight", () => {
    const display = { auto_schedule: [{ from: "07:00", layout: "calendar" }, { from: "12:00", layout: "fleet" }] };
    const at = (h, m = 0) => Date.parse(`2026-12-22T${String(h + 4).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`); // Grenada is UTC-4
    expect(timetableLayout(display, at(8))).toBe("calendar");
    expect(timetableLayout(display, at(12))).toBe("fleet");
    expect(timetableLayout(display, at(3))).toBe("fleet");
    expect(timetableLayout({ ...display, auto_on: false }, at(8))).toBe("");
    expect(timetableLayout({}, at(8))).toBe("");
  });
  it("lists the next three pickups and says how long until each", () => {
    const now = Date.parse("2026-12-22T14:00:00Z");
    const at = (m) => new Date(now + m * 60_000).toISOString();
    const jobs = [{ status: "scheduled", scheduled_time: at(50) }, { status: "scheduled", scheduled_time: at(10) }, { status: "completed", scheduled_time: at(5) }, { status: "scheduled", scheduled_time: at(-30) }, { status: "scheduled", scheduled_time: at(70) }, { status: "scheduled", scheduled_time: at(120) }];
    expect(nextPickups(jobs, now).map((j) => j.scheduled_time)).toEqual([at(10), at(50), at(70)]);
    expect([untilText(at(0), now), untilText(at(12), now), untilText(at(65), now)]).toEqual(["Now", "In 12 min", "In 1 h 5 min"]);
  });
});

import { flightRows } from "../officeDisplay";
import { readWeather, conditionFor, weatherUrl } from "../weather";

describe("office display: weather and flights", () => {
  it("reads Open-Meteo's answer into a few plain facts, and ignores a bad one", () => {
    expect(readWeather({ current: { temperature_2m: 29.6, weather_code: 61, wind_speed_10m: 18.4 }, hourly: { precipitation_probability: [5, 70, 20] } }))
      .toEqual({ temp: 30, wind: 18, rainChance: 70, label: "Rain", icon: "rain" });
    expect(readWeather({ current: { temperature_2m: 28, weather_code: 0 } })).toMatchObject({ wind: null, rainChance: null, label: "Clear" });
    expect(readWeather(null)).toBeNull();
    expect(readWeather({ current: {} })).toBeNull();
    expect(conditionFor(96).label).toBe("Thunderstorm");
  });
  it("sends only the office's coordinates", () => {
    const url = weatherUrl();
    expect(url).toMatch(/^https:\/\/api\.open-meteo\.com\//);
    expect(url).toMatch(/latitude=12\.0561&longitude=-61\.7488/);
    expect(url).not.toMatch(/token|email|name/i);
  });
  it("lists only jobs with a flight, by flight time, and says landing or departure", () => {
    const rows = flightRows([
      { id: "a", kind: "Airport drop-off", flight_number: "VS 113", flight_time: "2026-12-22T18:00:00Z", scheduled_time: "2026-12-22T15:00:00Z" },
      { id: "b", kind: "Airport pickup", flight_number: "BA 2157", flight_time: "2026-12-22T16:00:00Z", scheduled_time: "2026-12-22T16:30:00Z" },
      { id: "c", kind: "Transfer", flight_number: "" },
    ]);
    expect(rows.map((r) => [r.id, r.arriving])).toEqual([["b", true], ["a", false]]);
  });
});
