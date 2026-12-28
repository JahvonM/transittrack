// Papers with an expiry date: drivers' licences, badges and insurance
// (DriverDocument) and buses' insurance, licence, fitness and hire permit
// (VehicleDocument). Admin → Vehicles & drivers → Documents lists them all;
// each morning (maintenanceAlerts, the daily job) the operator's admins get
// one email listing what reaches 30 days, 7 days or its date, each paper
// once per stage per expiry date (alert_stage / alert_for), so a renewed
// paper with a new date starts again.

export const DRIVER_DOCS = [
  { id: 'license', label: "Driver's licence" },
  { id: 'badge', label: 'Taxi / PSV badge' },
  { id: 'insurance', label: 'Insurance' },
];
export const VEHICLE_DOCS = [
  { id: 'insurance', label: 'Insurance' },
  { id: 'road_licence', label: 'Vehicle licence' },
  { id: 'fitness', label: 'Certificate of fitness' },
  { id: 'hire_permit', label: 'Hire permit' },
];
export const docLabel = (subject: 'driver' | 'vehicle', kind: string) =>
  (subject === 'driver' ? DRIVER_DOCS : VEHICLE_DOCS).find((k) => k.id === kind)?.label || 'Document';

export const SOON_DAYS = 30;
export const URGENT_DAYS = 7;
const DOC_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const grenadaDay = (at = Date.now()) => new Date(at).toLocaleDateString('en-CA', { timeZone: 'America/Grenada' });
// Whole days from today to a date (0 = today, negative = past).
export function daysUntil(date: unknown, today = grenadaDay()) {
  const d = String(date || '').slice(0, 10);
  if (!DOC_DATE.test(d)) return null;
  return Math.round((Date.parse(d + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 86400_000);
}
// expired (past its date) | urgent (7 days or fewer) | soon (30 or fewer) | ok | none (no date)
export function expiryState(date: unknown, today = grenadaDay()) {
  const n = daysUntil(date, today);
  if (n == null) return 'none';
  if (n < 0) return 'expired';
  if (n <= URGENT_DAYS) return 'urgent';
  if (n <= SOON_DAYS) return 'soon';
  return 'ok';
}
const DOC_STAGE: Record<string, string> = { expired: 'expired', urgent: '7', soon: '30' };
const DOC_RANK: Record<string, number> = { '': 0, '30': 1, '7': 2, expired: 3 };
// The warning a paper is due today, or '' (already told at this stage or worse).
export function warningDue(doc: any, today = grenadaDay()) {
  const stage = DOC_STAGE[expiryState(doc?.expiry_date, today)] || '';
  if (!stage) return '';
  const told = doc?.alert_for === String(doc?.expiry_date || '').slice(0, 10) ? String(doc?.alert_stage || '') : '';
  return DOC_RANK[stage] > (DOC_RANK[told] ?? 0) ? stage : '';
}

// The words a driver sees: "Bus insurance expired 3 Jan".
export function paperWarningText(w: { who: string; label: string; state: string; expiry_date: string }) {
  const day = new Date(w.expiry_date + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${w.who === 'bus' ? 'Bus' : 'Your'} ${w.label.charAt(0).toLowerCase() + w.label.slice(1)} ${w.state === 'expired' ? 'expired' : 'expires'} ${day}`;
}
