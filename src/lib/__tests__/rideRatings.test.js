import { describe, it, expect } from "vitest";
import { mock, load, request } from "../../../security-tests/helpers.js";
import { driverAt, ratingSummary } from "../../../base44/shared/rideRatings.ts";
import { hotelMonth } from "../../../base44/shared/hotelReport.ts";
import { hotelReportEmail } from "../../../base44/shared/accountEmails.ts";

// Passengers' ride ratings in the reports (shared/rideRatings.ts).
const t = (iso) => Date.parse(iso);
const shifts = [
  { vehicle_id: "bus-a", driver_name: "Dana", started_at: "2026-11-02T09:00:00Z", ended_at: "2026-11-02T20:00:00Z" },
  { vehicle_id: "bus-a", driver_name: "Eli", started_at: "2026-11-03T09:00:00Z" }, // never ended
  { vehicle_id: "bus-b", driver_name: "Fay", started_at: "2026-11-02T09:00:00Z", ended_at: "2026-11-02T12:00:00Z" },
];
const rating = (n, extra = {}) => ({ kind: "feedback", rating: n, vehicle_id: "bus-a", vehicle_name: "Bus A", ride_boarded_at: "2026-11-02T10:00:00Z", created_date: "2026-11-02T11:00:00Z", ...extra });

describe("ride ratings", () => {
  it("finds the driver who was on shift on that bus", () => {
    expect(driverAt(shifts, "bus-a", t("2026-11-02T10:00:00Z"))).toBe("Dana");
    expect(driverAt(shifts, "bus-a", t("2026-11-03T15:00:00Z"))).toBe("Eli");
    // Rated after the shift ended the same day: still that shift's driver.
    expect(driverAt(shifts, "bus-b", t("2026-11-02T13:00:00Z"))).toBe("Fay");
    expect(driverAt(shifts, "bus-b", t("2026-11-04T13:00:00Z"))).toBe("");
    expect(driverAt(shifts, "", t("2026-11-02T10:00:00Z"))).toBe("");
  });

  it("averages, counts each star, ranks buses and drivers lowest first, and keeps comments without names", () => {
    const s = ratingSummary([
      rating(5), rating(4, { details: "Very friendly driver", user_name: "Ann Lee" }),
      rating(2, { vehicle_id: "bus-b", vehicle_name: "Bus B", details: "Late again" }),
      rating(4, { ride_boarded_at: "2026-11-03T10:00:00Z", created_date: "2026-11-03T11:00:00Z" }),
      { kind: "time_change", rating: 1 }, { kind: "feedback", rating: 9 },
    ], shifts);
    expect(s).toMatchObject({ count: 4, average: 3.8, stars: [0, 1, 0, 2, 1] });
    expect(s.buses).toEqual([{ name: "Bus B", count: 1, average: 2 }, { name: "Bus A", count: 3, average: 4.3 }]);
    expect(s.drivers.map((d) => d.name)).toEqual(["Fay", "Eli", "Dana"]);
    expect(s.comments).toHaveLength(2);
    expect(JSON.stringify(s.comments)).not.toContain("Ann Lee");
    expect(s.comments.map((c) => c.text)).toEqual(expect.arrayContaining(["Very friendly driver", "Late again"]));
  });

  it("belongs in the hotel's month and its email", () => {
    const r = hotelMonth({ month: "2026-11", buses: [{ id: "bus-a", name: "Bus A" }], cases: [rating(5), rating(3), rating(4, { created_date: "2026-12-02T11:00:00Z", ride_boarded_at: "2026-12-02T10:00:00Z" })], driverShifts: shifts });
    expect(r.totals).toMatchObject({ rating_avg: 4, rating_count: 2 });
    expect(r.ratings.buses).toEqual([{ name: "Bus A", count: 2, average: 4 }]);
    expect(hotelReportEmail({ hotel: "Spice Bay", report: r }).body).toContain("4 of 5 from 2 ratings");
  });
});

describe("passengerCases ratings", () => {
  const setup = (role) => {
    const sdk = mock(role);
    sdk.tables.PassengerCase = [rating(5, { id: "c1", company_id: "a", created_date: new Date().toISOString(), ride_boarded_at: new Date().toISOString() }), rating(2, { id: "c2", company_id: "a", created_date: "2020-01-01T00:00:00Z" })];
    sdk.tables.DriverShift = [];
    const handler = load("passengerCases", sdk).default;
    return async (body) => { const res = await handler(request(body)); return { status: res.status, body: await res.json() }; };
  };
  it("sums up the chosen period for admins", async () => {
    const r = await setup("admin")({ action: "ratings", days: 90 });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ days: 90, summary: { count: 1, average: 5 } });
  });
  it("is for admins only", async () => {
    expect((await setup("company")({ action: "ratings" })).status).toBe(403);
    expect((await setup("staff")({ action: "ratings" })).status).toBe(403);
  });
});
