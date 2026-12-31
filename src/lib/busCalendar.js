// Staff "My bus times" → Add to calendar: the next days' pickups and home
// buses as a calendar file (.ics) the phone's calendar opens. Times in the
// schedule are minutes after midnight in Grenada (UTC-4 all year), written
// here in UTC so every calendar app shows them right. Each event has a fixed
// id per day and direction, so adding the file again after a change updates
// the events instead of doubling them.

const GRENADA_OFFSET_MIN = 4 * 60;
const pad = (n) => String(n).padStart(2, "0");

// "2026-12-14" + 380 minutes → "20261214T102000Z".
export function icsTime(date, minute) {
  const t = Date.parse(`${date}T00:00:00Z`) + (minute + GRENADA_OFFSET_MIN) * 60000;
  const d = new Date(t);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
}

const esc = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
// Lines longer than 75 characters are folded, as the format asks.
const fold = (line) => {
  const out = [];
  for (let i = 0; i < line.length; i += 73) out.push((i ? " " : "") + line.slice(i, i + 73));
  return out.join("\r\n");
};

export function busCalendar(days = [], { now = Date.now() } = {}) {
  const stamp = new Date(now).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const events = [];
  for (const d of days) {
    if (!d?.shift) continue;
    if (d.pickup) {
      const start = d.pickup.minute ?? d.pickup.leaves;
      if (start != null) {
        const end = d.pickup.arrive != null && d.pickup.arrive > start ? d.pickup.arrive : start + 30;
        events.push({ uid: `${d.date}-pickup`, start: icsTime(d.date, start), end: icsTime(d.date, end),
          summary: `Bus to work · ${d.pickup.bus_name}`, where: d.pickup.stop_name,
          detail: `${d.shift.name}. ${d.pickup.minute != null ? "Planned time at your stop" : "Time the bus leaves"}; it can be a few minutes early or late.`, alarm: true });
      }
    }
    if (d.dropoff?.leaves != null) {
      events.push({ uid: `${d.date}-home`, start: icsTime(d.date, d.dropoff.leaves), end: icsTime(d.date, d.dropoff.leaves + 30),
        summary: `Bus home · ${d.dropoff.bus_name}`, where: "", detail: `${d.shift.name}. Time the bus leaves work.`, alarm: false });
    }
  }
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//TransitTrack//My bus times//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:My bus times"];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${e.uid}@transittrack-bus-times`, `DTSTAMP:${stamp}`, `DTSTART:${e.start}`, `DTEND:${e.end}`,
      fold(`SUMMARY:${esc(e.summary)}`), ...(e.where ? [fold(`LOCATION:${esc(e.where)}`)] : []), fold(`DESCRIPTION:${esc(e.detail)}`));
    if (e.alarm) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Your bus is coming soon", "TRIGGER:-PT15M", "END:VALARM");
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return { text: lines.join("\r\n") + "\r\n", count: events.length };
}

// Hand the file to the phone: its calendar offers to add the events.
export function downloadBusCalendar(days) {
  const { text, count } = busCalendar(days);
  if (!count) return 0;
  const url = URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "my-bus-times.ics";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return count;
}
