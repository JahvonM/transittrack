import React, { useEffect, useState } from "react";
import { Bus, CalendarPlus, Clock } from "lucide-react";
import { downloadBusCalendar } from "@/lib/busCalendar";
import { Button } from "@/components/ui/button";
import { base44 } from "@/api/base44Client";
import { clockText } from "../../../base44/shared/staffSchedule.ts";

// Staff "My bus times" (My rides): the next 7 days from the company's staff
// schedule: their shift, when the bus reaches their stop, and when it leaves
// work. Hidden until the company has put them on a shift.
const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const dayText = (date, i) => (i === 0 ? "Today" : i === 1 ? "Tomorrow" : DAY.format(new Date(date + "T12:00:00Z")));

// The next 7 days from the server (null while loading, [] when none).
export function useMyBusTimes() {
  const [days, setDays] = useState(null);
  useEffect(() => {
    let live = true;
    base44.functions.invoke("staffSchedule", { action: "mine" })
      .then(({ data }) => { if (live) setDays(Array.isArray(data?.days) ? data.days : []); })
      .catch(() => { if (live) setDays([]); });
    return () => { live = false; };
  }, []);
  return days;
}

// Today's planned times for the Today card: { pickup, leaves } as clock text.
export function plannedToday(days, today) {
  const d = days?.find((x) => x.date === today);
  if (!d?.shift) return null;
  return {
    pickup: d.pickup?.minute != null ? clockText(d.pickup.minute) : "",
    leaves: d.dropoff ? clockText(d.dropoff.leaves) : "",
  };
}

export default function MyBusTimes({ days }) {
  if (!days || !days.some((d) => d.shift)) return null;
  return (
    <section className="px-panel px-bus-times" aria-labelledby="px-bus-times-title">
      <h2 id="px-bus-times-title"><Clock aria-hidden="true" />My bus times</h2>
      <ol>
        {days.map((d, i) => (
          <li key={d.date} aria-current={i === 0 ? "date" : undefined}>
            <span className="px-bus-day"><strong>{dayText(d.date, i)}</strong>{d.holiday && <small>{d.holiday}</small>}{d.special === "changed" && <small className="px-bus-special">Changed shift</small>}</span>
            {d.shift ? (
              <span className="px-bus-runs">
                <span className="px-bus-shift">{d.shift.name}</span>
                {d.pickup && <span><Bus aria-hidden="true" />{d.pickup.minute != null
                  ? <>Pickup <b>{clockText(d.pickup.minute)}</b>{d.pickup.stop_name ? ` at ${d.pickup.stop_name}` : ""}</>
                  : <>Pickup bus leaves <b>{clockText(d.pickup.leaves)}</b></>} · {d.pickup.bus_name}</span>}
                {d.dropoff && <span><Bus aria-hidden="true" />Home bus leaves work <b>{clockText(d.dropoff.leaves)}</b>{d.dropoff.minute != null && d.dropoff.stop_name ? ` · your stop about ${clockText(d.dropoff.minute)}` : ""}</span>}
              </span>
            ) : <span className="px-bus-off">{d.special === "off" ? "Day off" : "No shift"}</span>}
          </li>
        ))}
      </ol>
      <Button type="button" variant="outline" className="mt-3 w-full" onClick={() => downloadBusCalendar(days)}><CalendarPlus className="mr-2 h-4 w-4" aria-hidden="true" />Add to my calendar</Button>
      <p className="px-ride-note">Times are planned; the bus can be a few minutes early or late. Your company sets your shifts. If your times change, add them again: the events update, they don't double.</p>
    </section>
  );
}
