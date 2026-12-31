// How long the app keeps logs and other records that pile up (Admin →
// Settings → Keep records, main admins only). Every day at 7:45 UTC the
// database removes rows older than the chosen time (tt_ops.prune_old_records,
// migration *_data_retention_schedule.sql). "Keep" (0) never removes
// anything, and each kind has a shortest time that can be chosen.
// GPS positions were already removed after 90 days; that stays the default.

export const RETENTION_KINDS = [
  { id: 'gps', label: 'GPS positions', detail: 'Where buses were, for replays and learning travel times.', table: 'location_ping', fallback: 90, min: 7 },
  { id: 'chat', label: 'Chat messages', detail: 'Bus chats between passengers, drivers and dispatch.', table: 'group_message', fallback: 0, min: 30 },
  { id: 'driving_events', label: 'Driving events', detail: 'Speeding and harsh braking records in the driver report.', table: 'driving_event', fallback: 0, min: 90 },
  { id: 'notifications', label: 'Sent notifications log', detail: 'Admin → Notifications history of what was sent to whom.', table: 'notification_log', fallback: 0, min: 30 },
  { id: 'app_errors', label: 'App errors', detail: 'Crash reports from Admin → App errors.', table: 'client_error', fallback: 0, min: 30 },
  { id: 'job_runs', label: 'Background job log', detail: 'When the daily reminders and reports last ran.', table: 'job_run', fallback: 0, min: 30 },
  { id: 'audit', label: 'Change history', detail: 'Every create, edit and delete in Admin → Change history.', table: 'audit_log', fallback: 0, min: 365 },
] as const;
export const RETENTION_CHOICES = [0, 7, 30, 90, 180, 365, 730, 1095];
const DR_IDS = new Set<string>(RETENTION_KINDS.map((k) => k.id));

// One kind's choice, checked: a listed number of days no shorter than its
// minimum, or 0 to keep everything. null when it can't be used.
export function cleanKeepDays(kind: string, days: any) {
  const k = RETENTION_KINDS.find((x) => x.id === kind);
  const n = Number(days);
  if (!k || !RETENTION_CHOICES.includes(n)) return null;
  if (n !== 0 && n < k.min) return null;
  return n;
}

// The saved rows as one setting per kind (unsaved kinds use their fallback).
export function retentionView(rows: any[] = []) {
  const saved = new Map(rows.filter((r) => DR_IDS.has(r?.kind)).map((r) => [r.kind, r]));
  return RETENTION_KINDS.map((k) => {
    const row = saved.get(k.id);
    const keep = row && cleanKeepDays(k.id, row.keep_days) != null ? row.keep_days : k.fallback;
    return { kind: k.id, label: k.label, detail: k.detail, min: k.min, keep_days: keep, updated_by: row?.updated_by || '', updated_at: row?.updated_date || null };
  });
}
