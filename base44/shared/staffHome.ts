// The staff app's home screen as each hotel lays it out (Company.staff_home):
// the cards under "Your next bus", in order, each shown or hidden. The company
// update stays above the next bus card (it can be hidden, not moved). The ride
// rating, pickup prompts and sponsor line keep their places: they only show
// when they matter.

export const STAFF_HOME_SECTIONS = [
  { id: 'notice', label: 'Company update', hint: 'The latest announcement, above the next bus', fixed: true },
  { id: 'map', label: 'Live map button', hint: 'Opens the bus on a map' },
  { id: 'journey', label: 'Pickup and drop-off', hint: 'Where they get on and off today' },
  { id: 'flags', label: 'Tell your driver', hint: 'Running late and not travelling today' },
  { id: 'alerts', label: 'Pickup alerts switch', hint: 'Turn the one-stop-away alert on or off' },
  { id: 'quick', label: 'Journey and pass shortcuts', hint: 'View journey and boarding pass buttons' },
  { id: 'message', label: 'Message us', hint: 'Opens the bus chat' },
] as const;
const SH_IDS = new Set<string>(STAFF_HOME_SECTIONS.map((s) => s.id));

export const DEFAULT_STAFF_HOME = STAFF_HOME_SECTIONS.map((s) => ({ id: s.id, hidden: false }));

// A layout as saved: known cards once each, in the given order, then any card
// added to the app since, shown. The default when nothing usable is saved.
export function cleanStaffHome(input: any) {
  const list = Array.isArray(input?.sections) ? input.sections : Array.isArray(input) ? input : null;
  if (!list) return DEFAULT_STAFF_HOME.map((s) => ({ ...s }));
  const seen = new Set<string>();
  const out: { id: string; hidden: boolean }[] = [];
  for (const s of list.slice(0, 50)) {
    const id = typeof s?.id === 'string' ? s.id : '';
    if (!SH_IDS.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, hidden: s.hidden === true });
  }
  for (const s of DEFAULT_STAFF_HOME) if (!seen.has(s.id)) out.push({ ...s });
  // Fixed cards keep their place at the top.
  const fixed = new Set<string>(STAFF_HOME_SECTIONS.filter((s) => (s as any).fixed).map((s) => s.id));
  return [...out.filter((s) => fixed.has(s.id)), ...out.filter((s) => !fixed.has(s.id))];
}
