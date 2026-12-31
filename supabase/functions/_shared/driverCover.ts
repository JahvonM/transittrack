// Cover for a driver's day off: what their bus has to do each day they are
// off (staff runs and jobs), and which other drivers of the same company are
// free then: not off themselves, and their own bus has nothing at those times.
// Only a suggestion for the office; nothing is reassigned.

export const COVER_BUFFER_MIN = 15;
export const COVER_MAX_DAYS = 14;
const GRENADA_OFFSET_MS = -4 * 60 * 60 * 1000;

// Minutes after midnight, Grenada time, of an ISO time on that date; null when
// it falls on another day.
export function grenadaMinute(iso: any, date: string) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const local = new Date(t + GRENADA_OFFSET_MS);
  if (local.toISOString().slice(0, 10) !== date) return null;
  return local.getUTCHours() * 60 + local.getUTCMinutes();
}

export const coverDates = (start: string, end: string) => {
  const out: string[] = [];
  let t = Date.parse(`${start}T12:00:00Z`);
  const stop = Date.parse(`${(end || start)}T12:00:00Z`);
  while (Number.isFinite(t) && t <= stop && out.length < COVER_MAX_DAYS) {
    out.push(new Date(t).toISOString().slice(0, 10));
    t += 86_400_000;
  }
  return out;
};

export function windowsOverlap(a: { start: number; end: number }, b: { start: number; end: number }, buffer = COVER_BUFFER_MIN) {
  return a.start < b.end + buffer && b.start < a.end + buffer;
}

// work: the off driver's bus work that day [{ label, start, end }].
// drivers: [{ id, name, phone, off: bool, work: [{ label, start, end }] }].
// -> { free: [...], busy: [{ ..., reason }] }, free first by least work.
export function coverChoices(work: any[], drivers: any[]) {
  const free: any[] = [], busy: any[] = [];
  for (const d of drivers) {
    if (d.off) { busy.push({ id: d.id, name: d.name, reason: 'Off that day' }); continue; }
    const clash = (d.work || []).find((w: any) => work.some((x) => windowsOverlap(x, w)));
    if (clash) busy.push({ id: d.id, name: d.name, reason: `Busy: ${clash.label}` });
    else free.push({ id: d.id, name: d.name, phone: d.phone || '', own_work: (d.work || []).length });
  }
  free.sort((a, b) => a.own_work - b.own_work || String(a.name).localeCompare(String(b.name)));
  return { free, busy };
}
