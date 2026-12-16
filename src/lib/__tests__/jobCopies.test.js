import { describe, expect, it } from "vitest";
import { busAvailability, fromLocalInput, pickupFromFlight } from "@/lib/jobs";
import { alreadyBooked, copyForm, hasReturnTrip, repeatCopies, repeatDays, returnTripForm, shiftInputDays } from "@/lib/jobCopies";

const iso = (local) => fromLocalInput(local);
const form = {
  job_type: "airport_pickup", client_id: "c1", vehicle_id: "bus", start: "2026-12-01T14:30", startTouched: true, end: "2026-12-01T16:00", endTouched: true,
  flight_number: "AA 1234", flight_time: "2026-12-01T14:00",
  pickup: { name: "Maurice Bishop Airport", address: "", lat: 12.0, lng: -61.8, route_id: "r1", route_name: "Airport" },
  dropoff: { name: "Grand Hotel", address: "Grand Anse", lat: 12.03, lng: -61.76 },
  stops: [], guests: 3, luggage: 4, passenger_name: "Mr and Mrs Smith", passenger_phone: "+1 473 555 0100",
  notes: "Hold a sign", price: 60, currency: "USD", shared: true,
};

describe("flight time sets the pickup time", () => {
  it("is 30 minutes after an arrival lands and 3 hours before a departure leaves", () => {
    expect(pickupFromFlight("airport_pickup", "2026-12-01T14:05")).toBe("2026-12-01T14:35");
    expect(pickupFromFlight("airport_dropoff", "2026-12-01T14:05")).toBe("2026-12-01T11:05");
    expect(pickupFromFlight("airport_dropoff", "2026-12-02T01:30")).toBe("2026-12-01T22:30");
    expect(pickupFromFlight("transfer", "2026-12-01T14:05")).toBe("");
    expect(pickupFromFlight("airport_pickup", "")).toBe("");
  });
});

describe("which buses are free", () => {
  const vehicles = [{ id: "bus" }, { id: "bus2" }];
  const trips = [
    { id: "j1", vehicle_id: "bus", status: "scheduled", job_type: "transfer", scheduled_time: iso("2026-12-01T10:00") },
    { id: "j2", vehicle_id: "bus2", status: "completed", job_type: "transfer", scheduled_time: iso("2026-12-01T10:00") },
  ];
  it("lists each bus with the open jobs it already has then", () => {
    const a = busAvailability({ job_type: "transfer", scheduled_time: iso("2026-12-01T10:30") }, vehicles, trips);
    expect(a.map((x) => [x.vehicle.id, x.clashes.map((c) => c.id)])).toEqual([["bus", ["j1"]], ["bus2", []]]);
  });
  it("leaves out the job being edited, and knows nothing without a time", () => {
    const a = busAvailability({ id: "j1", job_type: "transfer", scheduled_time: iso("2026-12-01T10:30") }, vehicles, trips);
    expect(a[0].clashes).toEqual([]);
    expect(busAvailability({ job_type: "transfer", scheduled_time: null }, vehicles, trips)).toBeNull();
  });
});

describe("return trip and copy", () => {
  it("the return trip swaps the places and turns an arrival into a departure, with no time, flight or notes", () => {
    const back = returnTripForm(form);
    expect(back.job_type).toBe("airport_dropoff");
    expect(back.pickup.name).toBe("Grand Hotel");
    expect(back.dropoff).toEqual({ name: "Maurice Bishop Airport", address: "", lat: 12.0, lng: -61.8 });
    expect([back.start, back.end, back.flight_number, back.flight_time, back.notes]).toEqual(["", "", "", "", ""]);
    expect(back.startTouched).toBe(false);
    expect([back.client_id, back.vehicle_id, back.guests, back.passenger_name, back.price, back.currency, back.shared]).toEqual(["c1", "bus", 3, "Mr and Mrs Smith", 60, "USD", true]);
    expect(returnTripForm({ ...form, job_type: "staff_run" }).job_type).toBe("staff_run");
    expect(hasReturnTrip({ job_type: "hotel_tour" })).toBe(false);
    expect(hasReturnTrip({ job_type: "transfer" })).toBe(true);
  });
  it("a copy is the same job the next day, keeping the times of day; tour stops lose 'reached'", () => {
    const copy = copyForm({ ...form, stops: [{ name: "Fort", reached_at: "2026-12-01T15:00:00Z" }] });
    expect([copy.start, copy.end, copy.flight_time]).toEqual(["2026-12-02T14:30", "2026-12-02T16:00", "2026-12-02T14:00"]);
    expect(copy.stops).toEqual([{ name: "Fort" }]);
    expect(copy.notes).toBe("Hold a sign");
    expect(shiftInputDays("2026-12-31T23:45", 1)).toBe("2027-01-01T23:45");
    expect(shiftInputDays("", 1)).toBe("");
  });
});

describe("repeat on weekdays", () => {
  it("picks the chosen weekdays after the job's day, up to and including the end date", () => {
    // 1 Dec 2026 is a Tuesday. Mondays and Wednesdays until Wed 9 Dec.
    expect(repeatDays("2026-12-01", new Set([1, 3]), "2026-12-09").days).toEqual(["2026-12-02", "2026-12-07", "2026-12-09"]);
    expect(repeatDays("2026-12-01", new Set(), "2026-12-09").days).toEqual([]);
    expect(repeatDays("2026-12-01", new Set([2]), "2026-12-01").days).toEqual([]);
  });
  it("stops at 3 months", () => {
    const { days, capped } = repeatDays("2026-12-01", new Set([0, 1, 2, 3, 4, 5, 6]), "2027-12-01");
    expect(days.length).toBe(92);
    expect(days.at(-1)).toBe("2027-03-03");
    expect(capped).toBe(true);
    expect(repeatDays("2026-12-01", new Set([1]), "2026-12-31").capped).toBe(false);
  });
  it("copies keep the times of day and skip days that already have the job", () => {
    const data = {
      job_type: "staff_run", vehicle_id: "bus", pickup_name: "Grand Hotel", dropoff_name: "Grenville",
      scheduled_time: iso("2026-12-01T06:30"), end_time: iso("2026-12-01T07:30"), flight_time: null, stops: [],
    };
    const trips = [{ id: "x", status: "scheduled", vehicle_id: "bus", pickup_name: "Grand Hotel", dropoff_name: "Grenville", scheduled_time: iso("2026-12-03T06:30") }];
    const { copies, skipped } = repeatCopies(data, ["2026-12-02", "2026-12-03", "2026-12-04"], trips);
    expect(skipped).toEqual(["2026-12-03"]);
    expect(copies.map((c) => [c.scheduled_time, c.end_time])).toEqual([
      [iso("2026-12-02T06:30"), iso("2026-12-02T07:30")],
      [iso("2026-12-04T06:30"), iso("2026-12-04T07:30")],
    ]);
    // A cancelled or finished job there doesn't count, nor one on another bus.
    expect(alreadyBooked(copies[0], [{ ...trips[0], scheduled_time: iso("2026-12-02T06:30"), status: "cancelled" }])).toBe(false);
    expect(alreadyBooked(copies[0], [{ ...trips[0], scheduled_time: iso("2026-12-02T06:30"), vehicle_id: "bus2" }])).toBe(false);
  });
});
