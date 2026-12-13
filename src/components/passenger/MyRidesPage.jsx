import React, { useState } from "react";
import {
  CalendarDays,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CaseList, RequestForm } from "./PassengerRequests";
import { RIDE_STATE_TEXT, TODAY_STATE_TEXT, calendarMonthDays, groupRides, shiftCalendarMonth, todayRides, upcomingAndCancelled } from "@/lib/myRides";
import { clock } from "./passengerState";
import { Skeleton } from "@/components/ui/skeleton";
import { patternText } from "../../../base44/shared/ridePattern.ts";
import MyBusTimes, { plannedToday, useMyBusTimes } from "./MyBusTimes";

const DAY_NAMES = ["S", "M", "T", "W", "T", "F", "S"];
const transitDayKey = (timestamp) => new Date(timestamp).toLocaleDateString("en-CA", { timeZone: "America/Grenada" });
const monthForDay = (day) => day.slice(0, 7);
const fullDay = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString([], {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const monthLabel = (month) => new Date(`${month}-01T12:00:00Z`).toLocaleDateString([], {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const itemDate = (item) => {
  if (item.kind === "trip" && item.at) {
    const timestamp = Date.parse(item.at);
    return Number.isFinite(timestamp)
      ? new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
      : "";
  }
  return "";
};

function RideTabs({ value, onChange }) {
  const tabs = [
    ["today", "Today"],
    ["upcoming", "Upcoming"],
    ["history", "History"],
  ];
  return (
    <div className="px-rides-tabs" role="group" aria-label="My rides sections">
      {tabs.map(([key, label]) => (
        <button
          key={key}
          id={`px-rides-tab-${key}`}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function RideCalendar({ month, selectedDay, ridesByDay, onMonthChange, onDaySelect, today }) {
  const days = calendarMonthDays(month);
  return (
    <section className="px-panel px-ride-calendar" aria-label="Upcoming ride calendar">
      <div className="px-ride-calendar-head">
        <h2><CalendarDays aria-hidden="true" />Calendar</h2>
        <div>
          <button type="button" onClick={() => onMonthChange(-1)} aria-label="Previous month">
            <ChevronLeft aria-hidden="true" />
          </button>
          <button type="button" onClick={() => onMonthChange(1)} aria-label="Next month">
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
      </div>
      <p className="px-ride-calendar-month" aria-live="polite">{monthLabel(month)}</p>
      <div className="px-ride-calendar-grid" role="group" aria-label={monthLabel(month)}>
        {DAY_NAMES.map((day, index) => (
          <span key={`${day}-${index}`} aria-hidden="true">
            {day}
          </span>
        ))}
        {days.map(({ day, date, inMonth }) => {
          const count = ridesByDay.get(day)?.length || 0;
          return (
            <button
              key={day}
              type="button"
              className={!inMonth ? "outside-month" : ""}
              aria-label={`${fullDay(day)}${count ? `, ${count} scheduled ${count === 1 ? "ride" : "rides"}` : ""}${day === today ? ", today" : ""}`}
              aria-pressed={selectedDay === day}
              onClick={() => onDaySelect(day)}
            >
              <span>{date}</span>
              {count > 0 && <i aria-hidden="true">{count > 1 ? count : ""}</i>}
            </button>
          );
        })}
      </div>
      <p className="px-ride-calendar-hint">Select a day to see its scheduled rides. Dots mark booked rides or confirmed changes.</p>
    </section>
  );
}

// The Today card's time: the live arrival when there is one, else the staff
// schedule's planned time, else what the card always said.
function rideTime(ride, { pickupTime, planned }) {
  const pickup = (value) => ({ label: "Pickup time", value });
  if (ride.key === "return") {
    if (ride.current && pickupTime) return pickup(pickupTime);
    if (planned?.leaves) return { label: "Bus leaves work", value: `${planned.leaves} (planned)` };
    return pickup(ride.current ? "To be confirmed" : "Later today");
  }
  if (!ride.current) return pickup("Later today");
  return pickup(pickupTime || (planned?.pickup ? `${planned.pickup} (planned)` : "To be confirmed"));
}

export default function MyRidesPage({
  now,
  bus,
  pickup,
  destination,
  returning,
  skip,
  late,
  lateUntil,
  daysOff,
  pickupTime,
  pickupStop,
  currentStatus,
  flagsPanel,
  bookedTrips,
  cancelledTrips,
  cases,
  rides,
  openCase,
  onRideAgain,
}) {
  const [tab, setTab] = useState("today");
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [selectedDay, setSelectedDay] = useState(null);
  const today = transitDayKey(now);
  const [calendarMonth, setCalendarMonth] = useState(monthForDay(today));
  const busDays = useMyBusTimes();
  const planned = plannedToday(busDays, today);
  const todayList = todayRides({ bus, pickup, destination, returning, skip, late, lateUntil, daysOff });
  const lists = upcomingAndCancelled({ trips: bookedTrips || [], cancelledTrips, cases: cases.cases, now });
  const ridesByDay = new Map();
  for (const ride of lists.upcoming) {
    if (!ride.day) continue;
    ridesByDay.set(ride.day, [...(ridesByDay.get(ride.day) || []), ride]);
  }
  const undated = lists.upcoming.filter((ride) => !ride.day);
  const allGroups = [...ridesByDay.entries()].sort(([a], [b]) => a.localeCompare(b));
  if (undated.length) allGroups.unshift(["undated", undated]);
  const groups = selectedDay ? allGroups.filter(([day]) => day === selectedDay) : allGroups;
  const activePattern = cases.pattern;
  const changeMonth = (amount) => {
    setCalendarMonth((month) => shiftCalendarMonth(month, amount));
    setSelectedDay(null);
  };
  const selectDay = (day) => {
    setSelectedDay((current) => current === day ? null : day);
    if (monthForDay(day) !== calendarMonth) setCalendarMonth(monthForDay(day));
  };

  return (
    <>
      <header className="px-page-title px-rides-title">
        <div>
          <h1>My rides</h1>
          <p>Your regular transport and the rides you’ve taken</p>
        </div>
        <button
          className="px-my-schedule-button"
          type="button"
          aria-expanded={scheduleOpen}
          aria-controls="px-my-schedule"
          onClick={() => setScheduleOpen((open) => !open)}
        >
          <CalendarClock aria-hidden="true" />My schedule
        </button>
      </header>

      {scheduleOpen && (
        <section className="px-panel px-my-schedule" id="px-my-schedule" aria-labelledby="px-my-schedule-title">
          <h2 id="px-my-schedule-title">My schedule</h2>
          <p>Your regular rides follow your company’s transport schedule. No booking is needed.</p>
          {activePattern ? (
            <>
              <p className="px-positive">{patternText(activePattern)}</p>
              <p className="px-ride-note">Approved by the office{activePattern.reference ? ` · ${activePattern.reference}` : ""}.</p>
              <Button variant="outline" disabled={cases.sending} onClick={onRideAgain}>Ride on these days again</Button>
            </>
          ) : (
            <p className="px-ride-note">No regular days off are recorded.</p>
          )}
          <details className="px-schedule-request">
            <summary>Ask for regular days off</summary>
            <RequestForm
              kinds={["regular_days"]}
              send={cases.send}
              sending={cases.sending}
              onSent={openCase}
            />
          </details>
        </section>
      )}

      <MyBusTimes days={busDays} />

      <RideTabs value={tab} onChange={setTab} />

      {tab === "today" && (
        <section id="px-rides-panel-today" aria-labelledby="px-rides-tab-today" className="px-rides-content">
          <section className="px-panel" aria-labelledby="px-rides-today">
            <h2 id="px-rides-today"><CalendarClock aria-hidden="true" />Today</h2>
            <div className="px-today-rides">
              {todayList.map((ride) => (
                <details
                  key={ride.key}
                  className={`px-today-ride${ride.current ? " is-next" : ""}`}
                  open={ride.current}
                >
                  <summary>
                    <span>
                      <strong>{ride.label}{ride.current ? <em>Next ride</em> : null}</strong>
                      <small>{ride.from || "Your pickup"} to {ride.to || "your destination"}{ride.bus ? ` · ${ride.bus}` : ""}</small>
                    </span>
                    <b className={`px-ride-state ${ride.state}`}>{TODAY_STATE_TEXT[ride.state]}{ride.lateUntil ? ` · until ${clock(ride.lateUntil)}` : ""}</b>
                  </summary>
                  <div className="px-today-ride-details">
                    {(() => { const t = rideTime(ride, { pickupTime, planned }); return <p><Clock aria-hidden="true" /><span><strong>{t.label}</strong><small>{t.value}</small></span></p>; })()}
                    <p><MapPin aria-hidden="true" /><span><strong>Pickup stop</strong><small>{ride.current ? pickupStop || "Your saved pickup" : ride.from || "Your pickup"}</small></span></p>
                    {ride.current && <p className="px-today-status"><span>Status</span><strong>{currentStatus || TODAY_STATE_TEXT[ride.state]}</strong></p>}
                    {ride.current && <div className="px-today-actions">{flagsPanel}</div>}
                  </div>
                </details>
              ))}
            </div>
            <p className="px-ride-note">Tell your driver inside the next ride’s details if you’re running late or not travelling.</p>
          </section>
        </section>
      )}

      {tab === "upcoming" && (
        <section id="px-rides-panel-upcoming" aria-labelledby="px-rides-tab-upcoming" className="px-rides-content">
          <RideCalendar
            month={calendarMonth}
            selectedDay={selectedDay}
            ridesByDay={ridesByDay}
            onMonthChange={changeMonth}
            onDaySelect={selectDay}
            today={today}
          />
          <section className="px-panel" aria-labelledby="px-rides-upcoming">
            <h2 id="px-rides-upcoming"><CalendarClock aria-hidden="true" />{selectedDay ? fullDay(selectedDay) : "Upcoming rides"}</h2>
            {groups.length ? groups.map(([day, items]) => (
              <section className="px-upcoming-day" key={day}>
                {!selectedDay && <h3>{day === "undated" ? "Date to be confirmed" : fullDay(day)}</h3>}
                <ul className="px-ride-list">
                  {items.map((item) => (
                    <li key={item.key}>
                      <span>
                        <strong>{item.title}</strong>
                        <small>{[itemDate(item), item.ref].filter(Boolean).join(" · ") || item.note}</small>
                      </span>
                      <b className="px-ride-state scheduled">{item.note}</b>
                    </li>
                  ))}
                </ul>
              </section>
            )) : (
              <>
                <p className="px-ride-note">{selectedDay ? "No booked rides or confirmed changes on this day." : "Nothing booked yet. Your regular rides follow your company’s schedule."}</p>
                {selectedDay && allGroups.length > 0 && <Button variant="outline" onClick={() => setSelectedDay(null)}>Show all upcoming rides</Button>}
              </>
            )}
          </section>
          {lists.cancelled.length > 0 && (
            <section className="px-panel" aria-labelledby="px-rides-cancelled">
              <h2 id="px-rides-cancelled"><X aria-hidden="true" />Cancelled</h2>
              <ul className="px-ride-list">
                {lists.cancelled.map((item) => (
                  <li key={item.key}>
                    <span><strong>{item.title}</strong><small>{[item.day ? fullDay(item.day) : "", item.ref].filter(Boolean).join(" · ")}</small></span>
                    <b className={`px-ride-state ${item.kind === "asked" ? "running_late" : "not_travelling"}`}>{item.note}</b>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="px-panel" aria-labelledby="px-rides-change">
            <h2 id="px-rides-change"><Clock aria-hidden="true" />Change a ride</h2>
            <p>Ask for a different time or pickup on one day, or say you won’t need the bus. The office confirms your request.</p>
            <RequestForm kinds={["time_change", "pickup_change", "cancel_ride"]} send={cases.send} sending={cases.sending} bookedTrips={bookedTrips} onSent={openCase} />
          </section>
          <section className="px-panel px-settings-list" aria-labelledby="px-rides-requests">
            <h2 id="px-rides-requests" className="px-list-title">My requests{cases.unread > 0 && <b className="px-count">{cases.unread}</b>}</h2>
            <CaseList cases={cases.cases} loading={cases.loading} error={cases.error} retry={cases.retry} onOpen={openCase} empty="No requests yet." />
          </section>
        </section>
      )}

      {tab === "history" && (
        <section id="px-rides-panel-history" aria-labelledby="px-rides-tab-history" className="px-rides-content">
          <section className="px-panel" aria-labelledby="px-rides-history">
            <h2 id="px-rides-history"><Clock aria-hidden="true" />Ride history</h2>
            {rides.loading ? <div role="status" aria-label="Loading your rides" className="space-y-3"><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div> : rides.error ? (
              <><p role="alert">{rides.error}</p><Button variant="outline" onClick={() => rides.retry()}>Try again</Button></>
            ) : (() => {
              const history = groupRides(rides.events);
              return history.length ? (
                <ul className="px-history">
                  {history.map((ride) => (
                    <li key={ride.id}>
                      <span className="px-history-dot" />
                      <span>
                        <strong>{ride.bus}</strong>
                        <small>{new Date(ride.boardedAt || ride.exitedAt).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })} · {ride.boardedAt ? clock(ride.boardedAt) : "—"}{ride.exitedAt ? ` to ${clock(ride.exitedAt)}` : ""} · {RIDE_STATE_TEXT[ride.state]}</small>
                      </span>
                      <b className="px-ride-state">{RIDE_STATE_TEXT[ride.state]}</b>
                    </li>
                  ))}
                </ul>
              ) : <p>No rides in the last 60 days. Rides appear here after you tap your card or show your pass on the bus.</p>;
            })()}
          </section>
        </section>
      )}
    </>
  );
}
