// The admin dashboard (Admin → Overview) as each operator lays it out
// (TransportOperator.dashboard), and as each admin rearranges their own copy
// (User.dashboard_layout). A layout is the sections in order, each shown or
// hidden, half or full width. The banner at the top always stays first.

export const DASHBOARD_SECTIONS = [
  { id: 'map', label: 'Live fleet map', wide: true },
  { id: 'attention', label: 'Needs attention', wide: false },
  { id: 'by_status', label: 'Fleet by status', wide: false },
  { id: 'fleet_status', label: 'Fleet status table', wide: true },
  { id: 'tablets', label: 'Tablet health', wide: false },
  { id: 'activity', label: 'Recent activity', wide: false },
  // Extra sections, off until an admin adds them.
  { id: 'runs', label: "Today's staff runs", wide: false, extra: true },
  { id: 'jobs', label: 'Upcoming jobs', wide: false, extra: true },
  { id: 'incidents', label: 'SOS and problems', wide: false, extra: true },
  { id: 'links', label: 'Quick links', wide: false, extra: true },
] as const;
const IDS = new Set<string>(DASHBOARD_SECTIONS.map((s) => s.id));

export const DEFAULT_DASHBOARD = DASHBOARD_SECTIONS.map((s) => ({ id: s.id, hidden: !!(s as any).extra, wide: s.wide }));

// Quick links: admin pages an operator can pin (ids as Admin's tabs).
export const QUICK_LINKS = ['fleet', 'trips', 'staff-schedule', 'messaging', 'vehicles', 'drivers', 'directory', 'route-planner', 'plan-pickups', 'kiosks', 'health', 'faults', 'schedule', 'incident-reports', 'shifts', 'companies', 'support', 'master-report'];
const LINK_IDS = new Set(QUICK_LINKS);
export const DEFAULT_LINKS = ['fleet', 'staff-schedule', 'trips', 'messaging'];

// A layout as saved: known sections once each, in the given order, then any
// section the layout doesn't mention (added to the app since) with its
// default. null when there's nothing usable.
export function cleanDashboard(input: any) {
  const list = Array.isArray(input?.sections) ? input.sections : Array.isArray(input) ? input : null;
  if (!list) return null;
  const seen = new Set<string>();
  const sections: { id: string; hidden: boolean; wide: boolean }[] = [];
  for (const s of list.slice(0, 50)) {
    const id = typeof s?.id === 'string' ? s.id : '';
    if (!IDS.has(id) || seen.has(id)) continue;
    seen.add(id);
    sections.push({ id, hidden: s.hidden === true, wide: s.wide === true });
  }
  for (const d of DEFAULT_DASHBOARD) if (!seen.has(d.id)) sections.push({ ...d });
  const links = Array.isArray(input?.links) ? [...new Set(input.links.filter((l: unknown) => typeof l === 'string' && LINK_IDS.has(l)))].slice(0, 8) : DEFAULT_LINKS;
  return { sections, links };
}

// The operator's colour: '#rrggbb' or '' for the app's own.
export function cleanAccent(value: unknown) {
  const v = String(value ?? '').trim().toLowerCase();
  if (!v) return '';
  if (!/^#[0-9a-f]{6}$/.test(v)) throw Object.assign(new Error('Pick a colour like #1f8a70'), { status: 400 });
  return v;
}

// The operator's whole-app theme (docs/operators.md): one of these, or '' to
// let each person pick their own light/dark mode and colour.
export const APP_THEMES = ['sea', 'midnight', 'daylight', 'sand'];
export function cleanTheme(value: unknown) {
  const v = String(value ?? '').trim().toLowerCase();
  if (!v) return '';
  if (!APP_THEMES.includes(v)) throw Object.assign(new Error('Choose Sea, Midnight, Daylight or Sand'), { status: 400 });
  return v;
}

// The dashboard picture: an https link (an uploaded picture) or ''.
export function cleanPicture(value: unknown) {
  const url = String(value ?? '').trim();
  if (!url) return '';
  if (url.length > 1000 || !/^https:\/\/[^\s"'<>()]+$/i.test(url)) throw Object.assign(new Error('Upload a picture'), { status: 400 });
  return url;
}
