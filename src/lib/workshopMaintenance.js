// The maintenance screens that live in the Workshop (/workshop/maintenance),
// for mechanics and administrators in one place. They used to be Admin's
// Maintenance group; their old /admin addresses lead here.
//
// adminOnly: incident reports (the server keeps them from mechanics) and the
// inspection checklists (what drivers and mechanics are asked to check).
export const WORKSHOP_MAINTENANCE = [
  { id: "faults", label: "Faults", detail: "Reported faults, open and fixed" },
  { id: "service", label: "Service queue", detail: "Inspections that found something to fix" },
  { id: "schedule", label: "Maintenance schedule", detail: "Services by km or date, for every bus" },
  { id: "calendar", label: "Maintenance calendar", detail: "What's due, day by day" },
  { id: "inspection-history", label: "Inspection history", detail: "Every inspection, item by item" },
  { id: "service-history", label: "Service history", detail: "Services done, bus by bus" },
  { id: "safety-standards", label: "Safety standards", detail: "The rules buses and drivers follow" },
  { id: "templates", label: "Inspection templates", detail: "The checklists drivers and mechanics fill in", adminOnly: true },
  { id: "incident-reports", label: "Incident reports", detail: "Accidents and incidents drivers reported", adminOnly: true },
];

export const maintenancePath = (id) => `/workshop/maintenance/${id}`;
export const maintenanceSection = (id) => WORKSHOP_MAINTENANCE.find((s) => s.id === id) || null;
export const maintenanceFor = (isAdmin) => WORKSHOP_MAINTENANCE.filter((s) => isAdmin || !s.adminOnly);
