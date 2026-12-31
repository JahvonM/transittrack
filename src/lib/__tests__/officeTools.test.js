import { describe, expect, it } from "vitest";
import { briefingEmail, briefingNow, cleanFuel, cleanMessage, displaySettings, feedBriefing, feedCheckins, feedExpiry, feedFuel, cleanPartUse, feedScoreboard, feedStock, feedTimeOff, feedWeek, lateJobs, cleanVideo, activeVideo, overlayActive, overlayLines, queueKey, remoteCommand, remoteKeys, remoteWaitMs, upcomingDates } from "../../../base44/shared/officeDisplay.ts";

// Monday 21 December 2026, 11:00 in Grenada (UTC-4).
const NOW = Date.parse("2026-12-21T15:00:00Z");
const D = { company_ids: ["a"], vehicle_ids: [], show_driver_names: true };
const MIN = 60_000;
const iso = (offsetMin) => new Date(NOW + offsetMin * MIN).toISOString();

describe("late buses", () => {
  it("lists jobs 10+ minutes past their time and not started, latest first", () => {
    const jobs = [
      { id: "a", status: "scheduled", scheduled_time: iso(-25), client_name: "Coyaba", vehicle_name: "Bus 1", driver_name: "Kevin", pickup_name: "Airport" },
      { id: "b", status: "scheduled", scheduled_time: iso(-5), vehicle_name: "Bus 2" },
      { id: "c", status: "on_the_way", scheduled_time: iso(-40), vehicle_name: "Bus 3" },
      { id: "d", status: "scheduled", scheduled_time: iso(-12), kind: "Staff run", vehicle_name: "Bus 4" },
    ];
    expect(lateJobs(D, jobs, NOW).map((j) => [j.id, j.minutes_late])).toEqual([["a", 25], ["d", 12]]);
    expect(lateJobs(D, jobs, NOW)[0]).toMatchObject({ title: "Coyaba", from: "Airport", bus: "Bus 1", driver: "Kevin" });
    expect(lateJobs({ ...D, show_driver_names: false }, jobs, NOW)[0].driver).toBe("");
  });
});

describe("driver check-ins", () => {
  const drivers = [
    { id: "d1", full_name: "Kevin Charles", email: "kevin@x", company_id: "a" },
    { id: "d2", full_name: "Ann Joseph", email: "ann@x", company_id: "a" },
    { id: "d3", full_name: "Mark Paul", email: "mark@x", company_id: "a" },
    { id: "d4", full_name: "Off Today", email: "off@x", company_id: "a" },
    { id: "d5", full_name: "Other Co", email: "o@x", company_id: "b" },
  ];
  const shifts = [
    { driver_id: "d1", company_id: "a", vehicle_id: "v1", vehicle_name: "Bus 1", started_at: iso(-180) },
    { driver_email: "mark@x", company_id: "a", vehicle_id: "v3", vehicle_name: "Bus 3", started_at: iso(-300), ended_at: iso(-30) },
  ];
  const trips = [
    { id: "t1", company_id: "a", driver_email: "ANN@x", status: "scheduled", scheduled_time: iso(20), vehicle_name: "Bus 2" },
    { id: "t2", company_id: "a", driver_email: "kevin@x", status: "scheduled", scheduled_time: iso(60) },
  ];
  const vehicles = [{ id: "v1", name: "Bus 1", company_id: "a" }, { id: "v2", name: "Bus 2", company_id: "a" }, { id: "v9", name: "Bus 9", company_id: "a", in_service: false }];
  it("shows who is in, late, expected and finished, and buses with no driver", () => {
    const c = feedCheckins(D, { drivers, shifts, trips, vehicles }, NOW);
    expect(c.drivers.map((r) => [r.name, r.status])).toEqual([["Ann Joseph", "late"], ["Kevin Charles", "in"], ["Mark Paul", "finished"]]);
    expect(c.counts).toEqual({ in: 1, late: 1, expected: 0, finished: 1 });
    expect(c.drivers[1]).toMatchObject({ bus: "Bus 1", since: iso(-180), jobs: 1 });
    expect(c.buses_without_driver).toEqual(["Bus 2"]);
    expect(feedCheckins({ ...D, show_driver_names: false }, { drivers, shifts, trips, vehicles }, NOW).drivers.every((r) => r.name === "Driver")).toBe(true);
  });
});

describe("dates, documents, the week, the month and fuel", () => {
  it("brings yearly dates round again and adds holidays", () => {
    const events = [
      { id: "e1", kind: "event", date: "1990-12-24", repeat_yearly: true, text: "Kevin's birthday" },
      { id: "e2", kind: "event", date: "2026-11-01", repeat_yearly: false, text: "Past notice" },
      { id: "e3", kind: "event", date: "1985-12-20", repeat_yearly: true, text: "Next year's" },
    ];
    const out = upcomingDates({ events, holidays: [{ id: "h1", date: "2026-12-25", name: "Christmas Day" }] }, NOW, 30);
    expect(out.map((x) => [x.date, x.text])).toEqual([["2026-12-24", "Kevin's birthday"], ["2026-12-25", "Christmas Day"]]);
    expect(upcomingDates({ events }, NOW, 365).find((x) => x.id === "e3").date).toBe("2027-12-20");
  });
  it("lists documents expired or due within 30 days, soonest first", () => {
    const docs = [
      { id: "x1", company_id: "a", driver_name: "Kevin", kind: "licence", expiry_date: "2026-12-30" },
      { id: "x2", company_id: "a", driver_name: "Ann", kind: "permit", expiry_date: "2026-12-01" },
      { id: "x3", company_id: "a", driver_name: "Mark", kind: "licence", expiry_date: "2027-06-01" },
      { id: "x4", company_id: "b", driver_name: "Other", kind: "licence", expiry_date: "2026-12-22" },
    ];
    const e = feedExpiry(D, { docs, schedules: [{ company_id: "a", vehicle_name: "Bus 4", status: "overdue" }] }, NOW);
    expect(e.documents.map((x) => [x.who, x.what, x.expired, x.days])).toEqual([["Ann", "Permit", true, -20], ["Kevin", "Driving licence", false, 9]]);
    expect(e).toMatchObject({ documents_expired: 1, services_overdue: 1 });
  });
  it("splits the next 7 days", () => {
    const trips = [
      { id: "w1", company_id: "a", scheduled_time: iso(120), status: "scheduled", client_name: "Coyaba", vehicle_id: "v1", vehicle_name: "Bus 1", guests: 4 },
      { id: "w2", company_id: "a", scheduled_time: iso(24 * 60), status: "scheduled", job_type: "transfer", vehicle_id: "v2", guests: 2 },
      { id: "w3", company_id: "a", scheduled_time: iso(24 * 60 + 30), status: "cancelled" },
    ];
    const w = feedWeek(D, { trips, dates: [{ date: "2026-12-22", text: "Staff party", kind: "event" }] }, NOW);
    expect(w.days).toHaveLength(7);
    expect(w.days.map((x) => x.jobs).slice(0, 3)).toEqual([1, 1, 0]);
    expect(w.days[1]).toMatchObject({ date: "2026-12-22", guests: 2, dates: [{ text: "Staff party", kind: "event" }] });
    expect(w.days[1].first[0].title).toBe("Transfer");
  });
  it("scores the month: jobs done, guests, on time, top drivers and buses", () => {
    const t = (id, at, arrived, extra = {}) => ({ id, company_id: "a", scheduled_time: at, pickup_arrived_at: arrived, status: "completed", guests: 2, driver_name: "Kevin", vehicle_name: "Bus 1", ...extra });
    const trips = [
      t("m1", "2026-12-02T12:00:00Z", "2026-12-02T12:03:00Z"),
      t("m2", "2026-12-03T12:00:00Z", "2026-12-03T12:20:00Z", { driver_name: "Ann", vehicle_name: "Bus 2" }),
      t("m3", "2026-12-04T12:00:00Z", "2026-12-04T11:55:00Z"),
      { id: "m4", company_id: "a", scheduled_time: "2026-12-05T12:00:00Z", status: "cancelled" },
      t("m5", "2026-11-30T12:00:00Z", "2026-11-30T12:00:00Z"),
    ];
    const s = feedScoreboard(D, trips, NOW);
    expect(s).toMatchObject({ month: "2026-12", jobs_done: 3, jobs_cancelled: 1, guests: 6, on_time_pct: 67, on_time_of: 3 });
    expect(s.top_drivers).toEqual([{ name: "Kevin", jobs: 2 }, { name: "Ann", jobs: 1 }]);
    expect(feedScoreboard({ ...D, show_driver_names: false }, trips, NOW).top_drivers).toEqual([]);
  });
  it("works out fuel per 100 km and flags a thirsty bus", () => {
    const fill = (id, v, l, odo, daysAgo) => ({ id, company_id: "a", vehicle_id: v, litres: l, cost: l * 7, odometer: odo, filled_at: iso(-daysAgo * 24 * 60) });
    const entries = [fill("f1", "v1", 50, 10_000, 20), fill("f2", "v1", 40, 10_400, 10), fill("f3", "v2", 50, 5000, 20), fill("f4", "v2", 80, 5400, 10), fill("f5", "v3", 60, 1000, 20), fill("f6", "v3", 40, 1400, 5)];
    const vehicles = [{ id: "v1", name: "Bus 1", company_id: "a" }, { id: "v2", name: "Bus 2", company_id: "a" }, { id: "v3", name: "Bus 3", company_id: "a" }];
    const f = feedFuel(D, { entries, vehicles }, NOW);
    const v2 = f.buses.find((b) => b.id === "v2");
    expect(v2).toMatchObject({ litres: 130, km: 400, per_100km: 20, high: true });
    expect(f.buses.find((b) => b.id === "v1")).toMatchObject({ per_100km: 10, high: false });
    expect(f.average_per_100km).toBe(13.3);
  });
  it("checks fuel entries", () => {
    const buses = [{ id: "v1", name: "Bus 1", company_id: "a" }];
    expect(cleanFuel({ vehicle_id: "v1", litres: "45.5", cost: "320", odometer: "10500" }, buses, NOW)).toMatchObject({ vehicle_id: "v1", litres: 45.5, cost: 320, odometer: 10500, currency: "XCD" });
    expect(() => cleanFuel({ vehicle_id: "v9", litres: 10 }, buses, NOW)).toThrow(/Choose the bus/);
    expect(() => cleanFuel({ vehicle_id: "v1", litres: 0 }, buses, NOW)).toThrow(/litres/);
    expect(() => cleanFuel({ vehicle_id: "v1", litres: 10, odometer: -5 }, buses, NOW)).toThrow(/odometer/);
  });
});

describe("morning briefing and visitor welcome", () => {
  const d = { ...D, layout: "fleet", briefing_minutes: 30, office_hours: { on: true, days: [1, 2, 3, 4, 5], start: "07:00", end: "17:00" } };
  it("takes over for its minutes after opening on open days", () => {
    expect(briefingNow(d, Date.parse("2026-12-21T11:10:00Z"))).toEqual({ until: "2026-12-21T11:30:00.000Z" }); // Mon 07:10
    expect(briefingNow(d, Date.parse("2026-12-21T11:31:00Z"))).toBeNull();
    expect(briefingNow(d, Date.parse("2026-12-26T11:10:00Z"))).toBeNull(); // Saturday
    expect(briefingNow({ ...d, briefing_minutes: 0 }, Date.parse("2026-12-21T11:10:00Z"))).toBeNull();
    expect(displaySettings(d, Date.parse("2026-12-21T11:10:00Z"))).toMatchObject({ layout: "briefing", rotate: false, auto_on: false });
    expect(displaySettings(d, Date.parse("2026-12-21T12:10:00Z")).layout).toBe("fleet");
  });
  it("sums up the day", () => {
    const jobs = [{ status: "completed", guests: 3 }, { status: "scheduled", scheduled_time: iso(30), client_name: "Coyaba", vehicle_name: "Bus 1", vehicle_id: "v1", guests: 2 }, { status: "cancelled" }];
    const b = feedBriefing({ jobs, checkins: { counts: { in: 2, late: 1, expected: 0, finished: 0 } }, dates: [{ date: "2026-12-21", text: "Kevin's birthday", kind: "event" }], expiry: { documents: [{ days: 3 }, { days: 20 }], services_overdue: 1 }, todos: 4 }, NOW);
    expect(b).toMatchObject({ jobs_today: 2, jobs_left: 1, guests_today: 5, buses_working: 1, documents_soon: 1, services_overdue: 1, open_todos: 4, today: [{ text: "Kevin's birthday", kind: "event" }] });
    expect(b.first_pickup).toMatchObject({ title: "Coyaba", bus: "Bus 1" });
  });
  it("a welcome is its own kind of message and lasts an hour by default", () => {
    const m = cleanMessage({ kind: "welcome", text: "Coyaba Resort team" }, NOW);
    expect(m).toMatchObject({ kind: "welcome", text: "Coyaba Resort team", until: iso(60) });
    expect(() => cleanMessage({ kind: "welcome", text: "" }, NOW)).toThrow(/who to welcome/);
  });
});

describe("time off and swaps", () => {
  const req = (over) => ({ id: "r", company_id: "a", kind: "day_off", status: "approved", driver_name: "Kevin Charles", start_date: "2026-12-21", end_date: "2026-12-21", note: "Dentist appointment", decision_note: "OK, cover is Andre", ...over });
  const rows = [
    req({ id: "today" }),
    req({ id: "span", driver_name: "Andre Mitchell", start_date: "2026-12-20", end_date: "2026-12-23" }),
    req({ id: "swap", kind: "swap", driver_name: "Ann Joseph", swap_with_name: "Bo Charles", start_date: "2026-12-24", end_date: "" }),
    req({ id: "pending", status: "pending" }),
    req({ id: "declined", status: "declined" }),
    req({ id: "past", start_date: "2026-12-10", end_date: "2026-12-12" }),
    req({ id: "far", start_date: "2027-01-20", end_date: "2027-01-21" }),
    req({ id: "other", company_id: "zzz" }),
  ];
  it("shows approved requests on today or in the next 7 days, in this display's companies only", () => {
    const t = feedTimeOff(D, rows, NOW);
    expect(t.today.map((r) => r.id)).toEqual(["span", "today"]);
    expect(t.upcoming.map((r) => r.id)).toEqual(["swap"]);
    expect(t.upcoming[0]).toMatchObject({ kind: "swap", who: "Ann Joseph", with: "Bo Charles", from: "2026-12-24", until: "2026-12-24" });
  });
  it("never sends the reason or the administrator's note", () => {
    expect(JSON.stringify(feedTimeOff(D, rows, NOW))).not.toMatch(/Dentist|cover is|note/i);
  });
  it("hides every name when driver names are off", () => {
    const t = feedTimeOff({ ...D, show_driver_names: false }, rows, NOW);
    const text = JSON.stringify(t);
    expect(text).not.toMatch(/Kevin|Andre|Ann|Bo Charles/);
    expect(t.upcoming[0]).toMatchObject({ who: "A driver", with: "" });
  });
});

describe("the morning briefing email", () => {
  const brief = { jobs_today: 3, jobs_left: 3, guests_today: 16, buses_working: 2, first_pickup: { at: iso(90), title: "Coyaba", bus: "Bus 1" },
    drivers: { in: 1, late: 0, expected: 2, finished: 0 }, today: [{ text: "Kevin's birthday", kind: "event" }], documents_soon: 1, services_overdue: 1, open_todos: 2,
    alerts: { late: [], late_jobs: 0, buses_out: ["Bus 7"], buses_out_count: 1, bookings_waiting: 2, inspections_failed: [], inspections_failed_count: 0 } };
  const jobs = [
    { status: "scheduled", scheduled_time: iso(90), client_name: "Coyaba", pickup_name: "Coyaba Beach Resort", dropoff_name: "St. George's", vehicle_name: "Bus 1", driver_name: "Kevin Charles", guests: 12 },
    { status: "scheduled", scheduled_time: iso(150), kind: "Airport pickup", pickup_name: "Airport", vehicle_name: "", guests: 4 },
    { status: "completed", scheduled_time: iso(-60), client_name: "Done already" },
  ];
  it("gives the day's figures, what needs attention and the jobs in order", () => {
    const { subject, text } = briefingEmail(brief, jobs, NOW);
    expect(subject).toBe("Morning briefing · Monday 21 December");
    expect(text).toContain("Jobs today: 3 (16 guests)");
    expect(text).toContain("First pickup: 12:30 pm · Coyaba · Bus 1");
    expect(text).toContain("Drivers due: 3 (1 in already)");
    expect(text).toContain("• Bus 7 out of service");
    expect(text).toContain("• 2 booking requests waiting for an answer");
    expect(text).toContain("• Kevin's birthday");
    expect(text).toContain("• 12:30 pm Coyaba: Coyaba Beach Resort to St. George's (Bus 1, Kevin Charles, 12 guests)");
    expect(text).toContain("(No bus yet, 4 guests)");
    expect(text).not.toContain("Done already");
    expect(text).toContain("Admin → Jobs");
  });
  it("says so on a quiet day", () => {
    const { text } = briefingEmail({ jobs_today: 0, jobs_left: 0, guests_today: 0, buses_working: 0, first_pickup: null, drivers: null, today: [], documents_soon: 0, services_overdue: 0, open_todos: 0, alerts: {} }, [], NOW);
    const full = briefingEmail({ jobs_today: 0, jobs_left: 0, guests_today: 0, buses_working: 0, first_pickup: null, drivers: null, today: [], documents_soon: 0, services_overdue: 0, open_todos: 0, alerts: {}, full_runs: ["St.George 4:45 AM pickup run: 32 booked, 30 seats"] }, [], NOW);
    expect(full.text).toContain("• Full bus: St.George 4:45 AM pickup run: 32 booked, 30 seats");
    expect(text).toContain("Jobs today: 0");
    expect(text).toContain("Nothing waiting. A quiet start.");
    expect(text).not.toContain("TODAY'S JOBS");
  });
});

describe("workshop stock", () => {
  const parts = [
    { id: "1", company_id: "a", part_name: "Brake pads", quantity_in_stock: 0, min_stock: 4, bin_location: "B2", supplier: "Island Parts", unit_price: 80 },
    { id: "2", company_id: "a", part_name: "Oil filter", quantity_in_stock: 2, min_stock: 5 },
    { id: "3", company_id: "a", part_name: "Wiper blades", quantity_in_stock: 9, min_stock: 4 },
    { id: "4", company_id: "a", part_name: "No minimum set", quantity_in_stock: 0 },
    { id: "5", company_id: "zzz", part_name: "Another company", quantity_in_stock: 0, min_stock: 3 },
    { id: "6", part_name: "Shared with the whole operator", quantity_in_stock: 1, min_stock: 3 },
  ];
  it("lists parts at or under their minimum, empty first, and counts the rest", () => {
    const s = feedStock(D, parts);
    expect(s.items.map((p) => p.name)).toEqual(["Brake pads", "Shared with the whole operator", "Oil filter"]);
    expect(s).toMatchObject({ low: 3, out: 1, tracked: 4 });
    expect(s.items[0]).toMatchObject({ out: true, qty: 0, min: 4, bin: "B2", supplier: "Island Parts" });
  });
  it("never sends prices, and keeps the list short", () => {
    expect(JSON.stringify(feedStock(D, parts))).not.toMatch(/unit_price|"price"|80/);
    const many = Array.from({ length: 80 }, (_, i) => ({ id: String(i), company_id: "a", part_name: "P" + i, quantity_in_stock: 0, min_stock: 2 }));
    expect(feedStock(D, many).items).toHaveLength(40);
    expect(feedStock(D, many).low).toBe(80);
  });
  it("is empty and honest when no part has a minimum", () => {
    expect(feedStock(D, [{ id: "1", company_id: "a", part_name: "x", quantity_in_stock: 0 }])).toEqual({ items: [], low: 0, out: 0, tracked: 0 });
  });
});

describe("marking a part used", () => {
  const part = { id: "p1", company_id: "a", part_name: "Brake pads", quantity_in_stock: 5 };
  const buses = [{ id: "v1", company_id: "a", name: "Bus 1" }];
  const fails = (fn, status) => { try { fn(); } catch (e) { expect(e.status).toBe(status); return; } throw new Error("did not fail"); };
  it("takes the quantity off the shelf and writes down the bus and the reason", () => {
    const r = cleanPartUse({ qty: 2, vehicle_id: "v1", note: "  Front brakes " }, part, buses, NOW);
    expect(r.left).toBe(3);
    expect(r.entry).toMatchObject({ part_id: "p1", part_name: "Brake pads", qty: 2, vehicle_id: "v1", vehicle_name: "Bus 1", note: "Front brakes", company_id: "a" });
  });
  it("works with no bus, and refuses a bus that isn't yours", () => {
    expect(cleanPartUse({ qty: 1 }, part, buses, NOW).entry.vehicle_id).toBe("");
    fails(() => cleanPartUse({ qty: 1, vehicle_id: "other" }, part, buses, NOW), 400);
  });
  it("refuses zero, fractions, huge numbers and more than is in stock", () => {
    for (const qty of [0, -1, 1.5, "x", 1000]) fails(() => cleanPartUse({ qty }, part, buses, NOW), 400);
    fails(() => cleanPartUse({ qty: 6 }, part, buses, NOW), 409);
    fails(() => cleanPartUse({ qty: 1 }, { ...part, quantity_in_stock: 0 }, buses, NOW), 409);
  });
});

describe("the iPad remote's playback buttons and airport boards", () => {
  const now = Date.parse("2026-12-30T12:00:00Z");
  it("queues buttons in order, keeps twelve, and asks the TV to check every second for a while", () => {
    let d = {};
    for (let i = 0; i < 14; i += 1) d = { ...d, ...queueKey(d, i % 2 ? "volume_up" : "volume_down", now + i) };
    expect(d.remote_keys).toHaveLength(12);
    expect(d.remote_keys.map((k) => k.n)).toEqual([...d.remote_keys.map((k) => k.n)].sort((a, b) => a - b));
    expect(new Set(d.remote_keys.map((k) => k.n)).size).toBe(12);
    expect(remoteWaitMs(d, now + 100)).toBe(1000);
    expect(remoteWaitMs(d, now + 3 * 60_000)).toBe(4000);
    expect(remoteWaitMs({}, now)).toBe(4000);
  });
  it("hands over only new, known, recent buttons", () => {
    const d = { remote_keys: [{ n: 1, k: "mute", t: now - 60_000 }, { n: 2, k: "reboot", t: now }, { n: 3, k: "next", t: now }, { n: 4, k: "play_pause", t: now }] };
    expect(remoteKeys(d, 0, now)).toEqual([{ n: 3, k: "next" }, { n: 4, k: "play_pause" }]);
    expect(remoteKeys(d, 3, now)).toEqual([{ n: 4, k: "play_pause" }]);
    expect(remoteKeys(d, "junk", now).map((k) => k.n)).toEqual([3, 4]);
    expect(remoteKeys({}, 0, now)).toEqual([]);
  });
  it("shows an airport board only if it is one of ours", () => {
    const at = new Date(now).toISOString();
    expect(remoteCommand({ remote_command: { id: "a", name: "web", board: "fr24", at } }, now)).toEqual({ id: "a", name: "web", at, board: "fr24" });
    expect(remoteCommand({ remote_command: { id: "a", name: "web", board: "https://evil.example", at } }, now)).toBeNull();
    expect(remoteCommand({ remote_command: { id: "a", name: "web", at } }, now)).toBeNull();
  });
});

describe("how a YouTube video sits with the screen", () => {
  const now = Date.parse("2026-12-30T12:00:00Z");
  it("keeps only a known mode, and full screen when none is given", () => {
    const url = "https://youtu.be/dQw4w9WgXcQ";
    expect(cleanVideo({ url }, now).mode).toBe("full");
    for (const mode of ["full", "sound", "corner", "backdrop"]) expect(activeVideo({ video: cleanVideo({ url, mode }, now) }, now).mode).toBe(mode);
    expect(cleanVideo({ url, mode: "<script>" }, now).mode).toBe("full");
    expect(activeVideo({ video: { ...cleanVideo({ url }, now), mode: "huge" } }, now).mode).toBe("full");
  });
});

describe("alerts floated over other apps on the TV", () => {
  const now = Date.parse("2026-12-31T12:00:00Z");
  it("is on only until its time", () => {
    expect(overlayActive({ overlay_until: new Date(now + 60_000).toISOString() }, now)).toBe(true);
    expect(overlayActive({ overlay_until: new Date(now - 60_000).toISOString() }, now)).toBe(false);
    expect(overlayActive({}, now)).toBe(false);
  });
  it("makes a few short lines from the alerts, most urgent first, and nothing when there are none", () => {
    expect(overlayLines(null)).toEqual([]);
    expect(overlayLines({ late: [], late_jobs: 0, buses_out_count: 0, bookings_waiting: 0, maintenance_overdue_count: 0, inspections_failed_count: 0 })).toEqual([]);
    const lines = overlayLines({ late: [{ bus: "Bus 3", minutes_late: 20 }], buses_out_count: 2, bookings_waiting: 1, maintenance_overdue: ["Bus 4"], maintenance_overdue_count: 1, inspections_failed: ["Bus 5"], inspections_failed_count: 1 });
    expect(lines).toHaveLength(4);
    expect(lines[0]).toEqual({ tone: "danger", text: "Bus 3 is 20 min late" });
    expect(lines.map((l) => l.text)).toContain("2 buses out of service");
    expect(overlayLines({ late: [{ bus: "", minutes_late: 12 }, {}], late_jobs: 0 })[0].text).toBe("2 buses late for pickup");
  });
});
