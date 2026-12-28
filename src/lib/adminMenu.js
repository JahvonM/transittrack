import { WORKSHOP_MAINTENANCE, maintenancePath } from "@/lib/workshopMaintenance";
import { MAIN_ADMIN_SECTIONS } from "@/lib/mainAdmin";

// The admin sidebar, by section id. Each section's label and icon live with
// ADMIN_SECTIONS in components/admin/AdminShell.jsx.
//
// A hub is one sidebar link for a few related sections. Its page shows them as
// tabs under the title. Each tab keeps its own address (/admin/<section id>),
// so links and bookmarks to any of them still open that tab.
//
// `carry` is what the tabs share: the bus, driver, route or person picked in
// one tab rides along in the address (?bus=…), so the next tab opens on it.
export const ADMIN_HUBS = [
  {
    // Jobs to do, and the finished ones with their billing, in one place.
    id: "jobs",
    label: "Jobs",
    carry: [],
    tabs: [
      { id: "trips", label: "Jobs" },
      { id: "billing", label: "Completed & billing" },
    ],
  },
  {
    id: "vehicles-drivers",
    label: "Vehicles & drivers",
    carry: ["bus", "driver"],
    tabs: [
      { id: "vehicles", label: "Vehicles" },
      { id: "drivers", label: "Drivers" },
      { id: "documents", label: "Documents" },
      { id: "shifts", label: "Driver shifts" },
    ],
  },
  {
    // Passengers' problems in one place: what they asked for help with, and
    // what they left on a bus.
    id: "passenger-help",
    label: "Passenger help",
    carry: [],
    tabs: [
      { id: "support", label: "Support requests" },
      { id: "lost-items", label: "Lost items" },
    ],
  },
  {
    // Every report in one place: the master report first, then the detailed ones.
    id: "reports",
    label: "Reports",
    carry: [],
    tabs: [
      { id: "master-report", label: "Master report" },
      { id: "vehicle-logs", label: "Vehicle log" },
      { id: "driving-reports", label: "Driver report" },
      { id: "route-analytics", label: "Route analysis" },
      { id: "fleet-analytics", label: "Fleet analysis" },
    ],
  },
  {
    id: "routes",
    label: "Routes",
    carry: ["route"],
    tabs: [
      { id: "route-planner", label: "Route planner" },
      { id: "route-explorer", label: "Route explorer" },
      { id: "plan-pickups", label: "Plan pickups" },
      { id: "staff-schedule", label: "Staff schedule" },
      { id: "travel-times", label: "Travel times" },
    ],
  },
];

// Passengers is one page (Admin → Passengers): card issuing, card design and
// the sign-in log open on it. Live fleet is one page too: Fleet workspace and
// Fleet health open on it. Their own addresses still work and open that part
// of the page; the sidebar shows them as Passengers or Live fleet.
export const PAGE_OF = { cards: "directory", "card-designs": "directory", checkins: "directory", "fleet-workspace": "fleet", health: "fleet" };
export const menuHome = (section) => PAGE_OF[section] || section;

// The sidebar from top to bottom. A string is one section, { hub } a hub
// link, { group } a folding group, and "divider" starts the quieter part at
// the bottom. Office displays is reached from Settings.
export const ADMIN_MENU = [
  "overview",
  "fleet",
  { hub: "jobs" },
  { hub: "vehicles-drivers" },
  { hub: "routes" },
  "directory",
  { hub: "passenger-help" },
  "signup-day",
  "users",
  "companies",
  // Maintenance lives in the Workshop (faults, inspections, services, safety,
  // parts, the bus library): one link.
  "workshop",
  { group: "Operations", ids: ["kiosks", "desktop-app", "messaging", "ride-history", "passenger-bookings"] },
  "divider",
  "ads",
  { hub: "reports" },
  "profile",
  { group: "All tools", ids: ["platform", "operators", "notifications", "app-errors", "audit", "data"] },
];

// The sidebar an admin sees: a main admin sees all of it; other admins see it
// without the main admins' sections (lib/mainAdmin.js), and a group left
// empty goes too.
export function adminMenuFor(mainAdmin) {
  if (mainAdmin) return ADMIN_MENU;
  return ADMIN_MENU
    .map((e) => (e && e.group ? { ...e, ids: e.ids.filter((id) => !MAIN_ADMIN_SECTIONS.has(id)) } : e))
    .filter((e) => (typeof e === "string" ? !MAIN_ADMIN_SECTIONS.has(e) : !(e.group && !e.ids.length)));
}

// Sections that are screens of their own, outside the admin area. The menu
// and the search box open them at their own address. Parts, the Bus library
// and the maintenance screens moved into the Workshop; their old /admin
// addresses lead there (App.jsx).
export const OWN_PAGES = {
  workshop: "/workshop", parts: "/workshop/parts", library: "/workshop",
  ...Object.fromEntries(WORKSHOP_MAINTENANCE.map((s) => [s.id, maintenancePath(s.id)])),
};
// Reached through the Workshop rather than a menu link of their own.
export const IN_WORKSHOP = ["parts", "library", ...WORKSHOP_MAINTENANCE.map((s) => s.id)];
export const adminPath = (section) => OWN_PAGES[section] || "/admin/" + section;

// The hub a section is a tab of, or null.
export function hubOf(section) {
  return ADMIN_HUBS.find((h) => h.tabs.some((t) => t.id === section)) || null;
}

// The part of an address a hub's other tabs keep ("?bus=b1"), or "".
export function carriedSearch(section, search) {
  const hub = hubOf(section);
  if (!hub?.carry?.length) return "";
  const from = new URLSearchParams(search || "");
  const out = new URLSearchParams();
  for (const key of hub.carry) {
    const value = from.get(key);
    if (value) out.set(key, value);
  }
  const text = out.toString();
  return text ? "?" + text : "";
}

// The folding group a section is in, or null.
export function groupOf(section) {
  return ADMIN_MENU.find((e) => e && e.group && e.ids.includes(section))?.group || null;
}

// Every section the sidebar reaches (a hub reaches all of its tabs).
export function menuSections() {
  return ADMIN_MENU.flatMap((e) => {
    if (e === "divider") return [];
    if (typeof e === "string") return [e];
    if (e.hub) return ADMIN_HUBS.find((h) => h.id === e.hub).tabs.map((t) => t.id);
    return e.ids;
  });
}

// The tab a hub link opens: the one last used in that hub while the console
// has been open, else its first tab.
const lastTab = new Map();
export function rememberTab(section) {
  const hub = hubOf(section);
  if (hub) lastTab.set(hub.id, section);
}
export function hubTarget(hubId) {
  const hub = ADMIN_HUBS.find((h) => h.id === hubId);
  if (!hub) return null;
  const last = lastTab.get(hubId);
  return hub.tabs.some((t) => t.id === last) ? last : hub.tabs[0].id;
}
