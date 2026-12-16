import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";

// The ride's date and time, in the site's own look (the browser's date-time
// box looked different on every device). Works in Grenada time, as strings
// like the form keeps: "2026-12-04T14:30". `min` is the earliest allowed.
// A row of the next two weeks' days, "Later date" for a month calendar, then
// hour, minute and AM/PM.

const DAY = 86_400_000;
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const fromYmd = (s) => new Date(`${s}T00:00:00Z`);
const addDays = (s, n) => ymd(new Date(fromYmd(s).getTime() + n * DAY));
const fullDay = (s) => fromYmd(s).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const MINUTES = Array.from({ length: 12 }, (_, i) => pad(i * 5));
const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);

// "2026-12-04T14:30" -> { date, hour: 2, minute: "30", half: "PM" }
export function splitWhen(value) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(String(value || ""));
  if (!m) return { date: "", hour: "", minute: "", half: "" };
  const h = Number(m[2]);
  return { date: m[1], hour: String(h % 12 === 0 ? 12 : h % 12), minute: m[3], half: h >= 12 ? "PM" : "AM" };
}
export function joinWhen({ date, hour, minute, half }) {
  if (!date || !hour || !half) return "";
  const h = (Number(hour) % 12) + (half === "PM" ? 12 : 0);
  return `${date}T${pad(h)}:${minute || "00"}`;
}

function MonthCalendar({ month, setMonth, selected, first, onPick }) {
  const start = fromYmd(`${month}-01`);
  const lead = start.getUTCDay();
  const days = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${pad(i + 1)}`)];
  const shift = (n) => { const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + n, 1)); setMonth(ymd(d).slice(0, 7)); };
  const canBack = month > first.slice(0, 7);
  return (
    <div className="mcs-cal" role="group" aria-label="Choose a date">
      <div className="mcs-cal-head">
        <button type="button" onClick={() => shift(-1)} disabled={!canBack} aria-label="Earlier month"><ChevronLeft aria-hidden="true" /></button>
        <p aria-live="polite">{start.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</p>
        <button type="button" onClick={() => shift(1)} aria-label="Later month"><ChevronRight aria-hidden="true" /></button>
      </div>
      <div className="mcs-cal-grid">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <span key={i} className="mcs-cal-dow" aria-hidden="true">{d}</span>)}
        {cells.map((d, i) => d === null ? <span key={`x${i}`} /> : (
          <button key={d} type="button" disabled={d < first} aria-pressed={d === selected} aria-label={fullDay(d)} onClick={() => onPick(d)}>{Number(d.slice(8))}</button>
        ))}
      </div>
    </div>
  );
}

export default function WhenPicker({ id, value, onChange, min, describedBy, invalid }) {
  const parts = splitWhen(value);
  const first = String(min || "").slice(0, 10) || ymd(new Date());
  const strip = useMemo(() => Array.from({ length: 14 }, (_, i) => addDays(first, i)), [first]);
  const [calOpen, setCalOpen] = useState(false);
  const [month, setMonth] = useState((parts.date || first).slice(0, 7));
  const box = useRef(null);
  const uid = useId();
  // Kept here until there's a whole time to hand on (a day and an hour).
  const [draft, setDraft] = useState(parts);
  useEffect(() => { setDraft((d) => (value ? splitWhen(value) : d)); }, [value]);
  const set = (patch) => {
    const next = { ...draft, ...patch };
    if (next.hour && !next.half) next.half = Number(next.hour) >= 6 && Number(next.hour) <= 11 ? "AM" : "PM";
    setDraft(next);
    onChange(joinWhen(next));
  };
  useEffect(() => {
    if (!calOpen) return undefined;
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setCalOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setCalOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [calOpen]);
  const later = draft.date && !strip.includes(draft.date);

  return (
    <div className="mcs-when" ref={box} role="group" aria-labelledby={`${id}-label`} aria-describedby={describedBy} data-invalid={invalid ? "true" : undefined}>
      <div className="mcs-days" role="group" aria-label="Day">
        {strip.map((d, i) => {
          const dt = fromYmd(d);
          const top = i === 0 && d === ymd(new Date(Date.now() - 4 * 3600_000)) ? "Today" : i <= 1 && d === addDays(ymd(new Date(Date.now() - 4 * 3600_000)), 1) ? "Tomorrow" : dt.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
          return (
            <button key={d} type="button" id={i === 0 ? id : undefined} aria-invalid={i === 0 && invalid ? "true" : undefined} className="mcs-day" aria-pressed={draft.date === d} aria-label={fullDay(d)} onClick={() => set({ date: d })}>
              <small>{top}</small>
              <b>{dt.getUTCDate()}</b>
              <small>{dt.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}</small>
            </button>
          );
        })}
        <button type="button" className="mcs-day mcs-day-more" aria-pressed={later} aria-expanded={calOpen} onClick={() => { setMonth((draft.date || addDays(first, 14)).slice(0, 7)); setCalOpen((o) => !o); }}>
          <CalendarDays aria-hidden="true" />
          <small>{later ? fromYmd(draft.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "Later date"}</small>
        </button>
      </div>
      {calOpen && <MonthCalendar month={month} setMonth={setMonth} selected={draft.date} first={first} onPick={(d) => { set({ date: d }); setCalOpen(false); }} />}
      <div className="mcs-time" role="group" aria-label="Time">
        <label className="mcs-sr" htmlFor={`${uid}-h`}>Hour</label>
        <select id={`${uid}-h`} value={draft.hour} onChange={(e) => set({ hour: e.target.value })}>
          <option value="" disabled>Hour</option>
          {HOURS.map((h) => <option key={h} value={String(h)}>{h}</option>)}
        </select>
        <span aria-hidden="true" className="mcs-colon">:</span>
        <label className="mcs-sr" htmlFor={`${uid}-m`}>Minutes</label>
        <select id={`${uid}-m`} value={draft.minute || "00"} onChange={(e) => set({ minute: e.target.value })}>
          {MINUTES.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <div className="mcs-half" role="group" aria-label="Morning or afternoon">
          {["AM", "PM"].map((h) => <button key={h} type="button" aria-pressed={draft.half === h} onClick={() => set({ half: h })}>{h}</button>)}
        </div>
      </div>
    </div>
  );
}
