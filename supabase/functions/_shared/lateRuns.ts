// Late-bus alerts to waiting passengers (functions lateBusAlerts). A staff
// run counts as late only when it is certain: 10+ minutes after the run was
// due to leave, the bus has no driver shift open (it hasn't set off), and the
// run isn't over. Each run is told once a day (the function keeps that).
export const LATE_RUN_AFTER_MIN = 10;
// After this long past its time a run is left alone: the day has moved on.
export const LATE_RUN_GIVE_UP_MIN = 60;

// The minute of the day in Grenada (UTC-4, no daylight saving).
export const grenadaMinute = (now = Date.now()) => {
  const d = new Date(now - 4 * 3_600_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};

export function lateRuns(runs: any[], { busOnRoad, now = Date.now() }: { busOnRoad: boolean; now?: number }) {
  if (busOnRoad) return [];
  const m = grenadaMinute(now);
  return (runs || []).filter((r: any) => {
    const leaves = Number(r?.depart);
    if (!Number.isFinite(leaves)) return false;
    const end = r?.arrive != null && Number.isFinite(Number(r.arrive)) ? Math.min(Number(r.arrive), leaves + LATE_RUN_GIVE_UP_MIN) : leaves + LATE_RUN_GIVE_UP_MIN;
    return m >= leaves + LATE_RUN_AFTER_MIN && m <= end;
  });
}

const lateClock = (m: number) => {
  const h = Math.floor(m / 60) % 24, mm = String(m % 60).padStart(2, '0');
  return `${h % 12 || 12}:${mm} ${h < 12 ? 'am' : 'pm'}`;
};

export function lateRunMessage(busName: unknown, run: any) {
  const bus = String(busName ?? '').replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 30) || 'Your bus';
  const when = Number.isFinite(Number(run?.depart)) ? lateClock(Number(run.depart)) : '';
  return {
    title: 'Your bus is running late',
    body: `${bus} hasn't set off for the ${when ? when + ' ' : ''}run yet. Open the app to follow it once it's on the way.`,
    data: { type: 'bus_late' },
  };
}
