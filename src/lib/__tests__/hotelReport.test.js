import { describe, it, expect } from "vitest";
import { mock, load, request } from "../../../security-tests/helpers.js";
import { hotelMonth, monthDays, monthRange, previousMonth } from "../../../base44/shared/hotelReport.ts";
import { hotelReportEmail } from "../../../base44/shared/accountEmails.ts";

// A hotel's month of staff transport: rides, runs against the timetable,
// no-shows and problems (shared/hotelReport.ts, functions staffSchedule).
const shift = { id: "early", name: "Early", times: { weekday: { pickup: "05:00", dropoff: "15:00" }, holiday: { pickup: "05:00", dropoff: "15:00" } },
  runs: { to_work: { vehicle_id: "bus-a" }, to_home: { vehicle_id: "bus-a" } } };
// Grenada is UTC-4 all year: 05:00 there is 09:00Z.
const at = (date, hhmm) => { const [h, m] = hhmm.split(":").map(Number); return new Date(Date.parse(`${date}T00:00:00Z`) + ((h + 4) * 60 + m) * 60000).toISOString(); };
const tap = (date, hhmm, who, extra = {}) => ({ vehicle_id: "bus-a", vehicle_name: "Bus A", company_id: "a", boarded_at: at(date, hhmm), person_key: who, status: "boarded", ...extra });

describe("a hotel's month", () => {
  it("knows the month's days and its edges on Grenada's clock", () => {
    expect(monthDays("2026-02")).toHaveLength(28);
    expect(monthRange("2026-11")).toEqual({ from: "2026-11-01T04:00:00.000Z", to: "2026-12-01T04:00:00.000Z" });
    expect(previousMonth("2027-01-01")).toBe("2026-12");
    expect(previousMonth("2026-12-25")).toBe("2026-11");
  });

  it("counts rides and staff, and times each run from the taps", () => {
    const r = hotelMonth({
      month: "2026-11", buses: [{ id: "bus-a", name: "Bus A" }], shifts: [shift],
      taps: [
        tap("2026-11-02", "05:04", "user:1"), tap("2026-11-02", "05:12", "user:2"), // left 4 min late: on time
        tap("2026-11-03", "05:25", "user:1"),                                       // 25 min late
        tap("2026-11-02", "14:50", "user:1"), tap("2026-11-02", "15:06", "user:2"), // drop-off left after the last tap: 6 min
        tap("2026-11-02", "15:07", "user:2", { status: "off_board" }),             // getting off isn't a ride
        tap("2026-10-31", "05:00", "user:3"),                                       // another month
      ],
      exceptions: [{ kind: "no_show", person_ref: "user:9", person_name: "Dee", at: at("2026-11-04", "05:01") }, { kind: "no_show", person_ref: "user:9", person_name: "Dee", at: at("2026-11-05", "05:01"), undone_at: "x" }],
      incidents: [{ type: "emergency", vehicle_name: "Bus A", occurred_at: at("2026-11-10", "06:00"), details: "SOS from the driver phone app." }, { type: "speeding", occurred_at: at("2026-11-10", "06:00") }],
    });
    expect(r.totals).toMatchObject({ rides: 5, riders: 2, service_days: 2, runs_timed: 3, on_time_pct: 67, no_shows: 1, problems: 1, sos: 1 });
    // Mon–Sat and Sundays both have runs: 30 days × 2 runs.
    expect(r.totals.runs_planned).toBe(60);
    expect(r.buses[0]).toMatchObject({ name: "Bus A", rides: 5, riders: 2, runs_timed: 3, on_time_pct: 67, avg_late_min: 12 });
    const pickup = r.runs.find((x) => x.direction === "to_work");
    expect(pickup).toMatchObject({ time: "5:00 AM", shift_name: "Early", planned: 30, ran: 2, avg_riders: 1.5, on_time_pct: 50 });
    expect(r.no_shows).toEqual([{ name: "Dee", count: 1 }]);
    expect(r.problems).toEqual([expect.objectContaining({ date: "2026-11-10", type: "emergency", bus: "Bus A" })]);
    expect(r.days.find((d) => d.date === "2026-11-02").rides).toBe(4);
  });

  it("makes an email the hotel can read", () => {
    const r = hotelMonth({ month: "2026-11", buses: [{ id: "bus-a", name: "Bus A" }], shifts: [shift], taps: [tap("2026-11-02", "05:04", "user:1")] });
    const email = hotelReportEmail({ hotel: "Six <b>Senses</b>", report: r });
    expect(email.subject).toBe("Staff transport for Six Senses: November 2026");
    expect(email.body).toContain("Runs left on time");
    expect(email.body).not.toContain("<b>Senses");
  });
});

describe("staffSchedule month_report", () => {
  const setup = (role) => {
    const sdk = mock(role);
    sdk.tables.StaffShift = [{ ...shift, company_id: "a" }];
    sdk.tables.StaffCheckIn = [tap("2026-11-02", "05:04", "user:1"), { ...tap("2026-11-02", "05:04", "user:x"), company_id: "b", vehicle_id: "bus-b" }];
    sdk.tables.RideException = [];
    sdk.tables.Incident = [];
    const handler = load("staffSchedule", sdk).default;
    return { sdk, send: async (body) => { const r = await handler(request(body)); return { status: r.status, body: await r.json() }; } };
  };
  it("gives a company manager their own hotel's month, never another's", async () => {
    const { send } = setup("company");
    const r = await send({ action: "month_report", month: "2026-11" });
    expect(r.status).toBe(200);
    expect(r.body.report.totals.rides).toBe(1);
    expect((await send({ action: "month_report", company_id: "b", month: "2026-11" })).status).toBe(403);
    expect((await send({ action: "month_report", month: "2026-13" })).status).toBe(400);
    expect((await send({ action: "month_report", month: "2099-01" })).status).toBe(400);
  });
  it("is not for staff", async () => {
    expect((await setup("staff").send({ action: "month_report", month: "2026-11" })).status).toBe(403);
  });
  it("emails the report", async () => {
    const { sdk, send } = setup("admin");
    expect((await send({ action: "email_month_report", company_id: "a", month: "2026-11", to: "not-an-email" })).status).toBe(400);
    const r = await send({ action: "email_month_report", company_id: "a", month: "2026-11", to: "Manager@Hotel.test" });
    expect(r.status).toBe(200);
    expect(sdk.emails.at(-1)).toMatchObject({ to: "manager@hotel.test", subject: expect.stringContaining("November 2026") });
  });
});

describe("sending the report every month", () => {
  const setup = (role) => {
    const sdk = mock(role);
    sdk.tables.StaffShift = [{ ...shift, company_id: "a" }];
    sdk.tables.StaffCheckIn = [];
    sdk.tables.RideException = [];
    sdk.tables.Incident = [];
    const run = (fn) => async (body) => { const r = await load(fn, sdk).default(request(body)); return { status: r.status, body: await r.json() }; };
    return { sdk, schedule: run("staffSchedule"), monthly: run("hotelReports") };
  };
  it("a hotel's manager turns it on for their hotel, with a real address", async () => {
    const { sdk, schedule } = setup("company");
    expect((await schedule({ action: "report_settings", email: "nope", auto: true })).status).toBe(400);
    expect((await schedule({ action: "report_settings", email: "", auto: true })).status).toBe(400);
    const r = await schedule({ action: "report_settings", email: "GM@Hotel.test", auto: true });
    expect(r.body.settings).toEqual({ email: "gm@hotel.test", auto: true, last_sent: "" });
    expect(sdk.tables.Company.find((c) => c.id === "a")).toMatchObject({ report_email: "gm@hotel.test", report_auto: true });
    expect((await schedule({ action: "report_settings", company_id: "b", email: "x@hotel.test", auto: true })).status).toBe(403);
    expect((await schedule({ action: "month_report", month: "2026-11" })).body.settings.auto).toBe(true);
  });
  it("a hotel's manager lays out their staff app home", async () => {
    const { sdk, schedule } = setup("company");
    expect((await schedule({ action: "home_layout" })).status).toBe(400);
    const all = ["notice", "map", "journey", "flags", "alerts", "quick", "message"].map((id) => ({ id, hidden: true }));
    expect((await schedule({ action: "home_layout", sections: all })).status).toBe(400);
    const r = await schedule({ action: "home_layout", sections: [{ id: "message" }, { id: "map", hidden: true }] });
    expect(r.body.staff_home.slice(0, 3)).toEqual([{ id: "notice", hidden: false }, { id: "message", hidden: false }, { id: "map", hidden: true }]);
    expect(sdk.tables.Company.find((c) => c.id === "a").staff_home).toEqual(r.body.staff_home);
    expect((await schedule({ action: "home_layout", company_id: "b", sections: [] })).status).toBe(403);
    expect((await schedule({ action: "load" })).body.company.staff_home).toEqual(r.body.staff_home);
  });
  it("sends last month's report once to each hotel that asked", async () => {
    const { sdk, monthly } = setup("admin");
    const a = sdk.tables.Company.find((c) => c.id === "a");
    Object.assign(a, { report_email: "gm@hotel.test", report_auto: true });
    const b = sdk.tables.Company.find((c) => c.id === "b");
    Object.assign(b, { report_email: "other@hotel.test", report_auto: false });
    const first = await monthly({});
    expect(first.status).toBe(200);
    expect(first.body.results).toEqual([expect.objectContaining({ company_id: "a", sent: true })]);
    expect(sdk.emails.filter((e) => e.to === "gm@hotel.test")).toHaveLength(1);
    expect(sdk.emails.some((e) => e.to === "other@hotel.test")).toBe(false);
    expect(a.report_sent_month).toBe(first.body.month);
    // The next day's run sends nothing new.
    expect((await monthly({})).body.results).toEqual([]);
    expect(sdk.emails.filter((e) => e.to === "gm@hotel.test")).toHaveLength(1);
  });
  it("is only for admins and the scheduler", async () => {
    expect((await setup("company").monthly({})).status).toBe(401);
    expect((await setup(null).monthly({})).status).toBe(401);
  });
});
