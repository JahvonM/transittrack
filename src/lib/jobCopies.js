// New jobs made from a saved one: the return trip, a copy on another day, and
// repeats on chosen weekdays. Copies are built only from what the job form
// holds, so nothing about how the original went (status, signatures, tracking
// links, times reached) comes along.

import { ACTIVE_JOB_STATUSES, fromLocalInput, jobTypeOf, toLocalInput } from "@/lib/jobs";
import { shiftDayKey } from "@/lib/localDay";

// A datetime-local value ("2026-12-01T09:00") moved by whole days, keeping the
// time of day.
export function shiftInputDays(value, days) {
  if (!value) return "";
  const [day, time] = String(value).split("T");
  return time ? `${shiftDayKey(day, days)}T${time}` : "";
}

// An arrival's return is a departure and the other way round; a staff run or
// transfer comes back as the same kind. A hotel tour already ends back where
// it started, so it has no return trip.
const RETURN_TYPE = { airport_pickup: "airport_dropoff", airport_dropoff: "airport_pickup" };
export const hasReturnTrip = (job) => jobTypeOf(job) !== "hotel_tour";

// The job form for the return trip: the two ends swapped, the same people,
// bus and price. The time, flight and driver notes belong to the first leg,
// so they start empty.
export function returnTripForm(form) {
  return {
    ...form,
    job_type: RETURN_TYPE[form.job_type] || form.job_type,
    pickup: form.dropoff ? { ...form.dropoff } : null,
    // A bus route's stop is a pickup point; as a drop-off it is just a place.
    dropoff: form.pickup ? (({ route_id: _r, route_name: _n, ...place }) => place)(form.pickup) : null,
    stops: [],
    start: "", end: "", startTouched: false, endTouched: false,
    flight_number: "", flight_time: "", notes: "",
  };
}

// The job form for the same job another day (the next day to start with).
export function copyForm(form, days = 1) {
  return {
    ...form,
    stops: (form.stops || []).map(({ reached_at: _reached, ...s }) => ({ ...s })),
    start: shiftInputDays(form.start, days),
    end: shiftInputDays(form.end, days),
    flight_time: shiftInputDays(form.flight_time, days),
    startTouched: true,
  };
}

// Repeats: the days after the job's own day, up to and including `until`,
// that fall on the chosen weekdays (0 = Sunday … 6 = Saturday).
export const MAX_REPEATS = 100;
export const MAX_REPEAT_DAYS = 92;
export function repeatDays(firstDay, weekdays, until) {
  const days = [];
  if (!firstDay || !until || !weekdays?.size) return { days, capped: false };
  const last = shiftDayKey(firstDay, MAX_REPEAT_DAYS) < until ? shiftDayKey(firstDay, MAX_REPEAT_DAYS) : until;
  for (let day = shiftDayKey(firstDay, 1); day <= last; day = shiftDayKey(day, 1)) {
    if (!weekdays.has(new Date(`${day}T12:00:00`).getDay())) continue;
    if (days.length === MAX_REPEATS) return { days, capped: true };
    days.push(day);
  }
  return { days, capped: last < until };
}

// A saved job's data moved to another day, same times of day.
function onDay(data, day) {
  const firstDay = toLocalInput(data.scheduled_time).split("T")[0];
  const by = Math.round((Date.parse(`${day}T12:00:00`) - Date.parse(`${firstDay}T12:00:00`)) / 86_400_000);
  const move = (iso) => (iso ? fromLocalInput(shiftInputDays(toLocalInput(iso), by)) : iso ?? null);
  return {
    ...data,
    scheduled_time: move(data.scheduled_time),
    end_time: move(data.end_time),
    flight_time: move(data.flight_time),
    stops: (data.stops || []).map(({ reached_at: _reached, ...s }) => s),
  };
}

// Is this job already booked: an open job on the same bus, at the same time,
// between the same places? Repeating twice then adds nothing the second time.
export function alreadyBooked(copy, trips) {
  const at = Date.parse(copy.scheduled_time);
  return (trips || []).some((t) => ACTIVE_JOB_STATUSES.includes(t.status)
    && (t.vehicle_id || "") === (copy.vehicle_id || "")
    && Date.parse(t.scheduled_time) === at
    && t.pickup_name === copy.pickup_name && t.dropoff_name === copy.dropoff_name);
}

// The copies to make for the chosen days, and the days skipped because the
// job is already there.
export function repeatCopies(data, days, trips) {
  const copies = [];
  const skipped = [];
  for (const day of days) {
    const copy = onDay(data, day);
    if (alreadyBooked(copy, trips)) skipped.push(day);
    else copies.push(copy);
  }
  return { copies, skipped };
}
