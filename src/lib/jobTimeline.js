// The Jobs day timeline (src/components/jobs/DayTimeline.jsx): which hours it
// shows, where each job sits, and how jobs that overlap on one bus stack.

import { jobWindow } from "@/lib/jobs";

const HOUR = 3_600_000;

// Local midnight at the start of a day key (YYYY-MM-DD).
export function dayStart(day) {
  return new Date(`${day}T00:00:00`).getTime();
}

// The hours shown: 6 am to 10 pm, widened to fit the day's jobs (and now,
// when it's today), whole hours, never past midnight either side.
export function timelineHours(jobs, day, now = Date.now()) {
  const start = dayStart(day);
  let first = 6;
  let last = 22;
  for (const job of jobs) {
    const w = jobWindow(job);
    if (!w) continue;
    first = Math.min(first, Math.floor((w.start - start) / HOUR));
    last = Math.max(last, Math.ceil((w.end - start) / HOUR));
  }
  if (now >= start && now < start + 24 * HOUR) {
    const h = (now - start) / HOUR;
    first = Math.min(first, Math.floor(h));
    last = Math.max(last, Math.ceil(h));
  }
  first = Math.max(0, first);
  last = Math.min(24, Math.max(last, first + 1));
  return { first, last };
}

// One bus's jobs placed on rows: a job goes on the first row where it
// doesn't overlap the one before, so overlapping jobs sit one above the other.
export function placeJobs(jobs) {
  const timed = jobs
    .map((job) => ({ job, w: jobWindow(job) }))
    .filter((x) => x.w)
    .sort((a, b) => a.w.start - b.w.start || a.w.end - b.w.end);
  const rowEnds = [];
  const placed = timed.map(({ job, w }) => {
    let row = rowEnds.findIndex((end) => end <= w.start);
    if (row === -1) { row = rowEnds.length; rowEnds.push(0); }
    rowEnds[row] = w.end;
    return { job, start: w.start, end: w.end, row };
  });
  return { placed, rows: Math.max(1, rowEnds.length) };
}

// Left edge and width in pixels for a time span on the day.
export function span(start, end, day, hours, pxPerHour) {
  const origin = dayStart(day) + hours.first * HOUR;
  const max = (hours.last - hours.first) * pxPerHour;
  const left = Math.max(0, Math.min(max, ((start - origin) / HOUR) * pxPerHour));
  const right = Math.max(0, Math.min(max, ((end - origin) / HOUR) * pxPerHour));
  return { left, width: Math.max(0, right - left) };
}
