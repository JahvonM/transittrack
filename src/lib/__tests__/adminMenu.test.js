import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { ADMIN_HUBS, ADMIN_MENU, IN_WORKSHOP, OWN_PAGES, PAGE_OF, adminPath, carriedSearch, groupOf, hubOf, hubTarget, menuHome, menuSections, rememberTab } from "@/lib/adminMenu";

// Admin menu: three hubs (Jobs, Vehicles & drivers, Routes) put related
// screens together as tabs. Passengers is one page that card issuing, card
// design and the sign-in log open on; Live fleet is one page that Fleet
// workspace and Fleet health open on. Every admin section must still be
// reachable from the menu, once.
const shell = readFileSync(new URL("../../components/admin/AdminShell.jsx", import.meta.url), "utf8");
const list = shell.slice(shell.indexOf("export const ADMIN_SECTIONS = ["), shell.indexOf("];", shell.indexOf("export const ADMIN_SECTIONS = [")));
const SECTIONS = [...list.matchAll(/\{ id: "([a-z-]+)"/g)].map((m) => m[1]);

describe("admin menu", () => {
  it("reaches every admin section exactly once (Office displays is under Settings; the rest of Passengers and Live fleet open on their pages)", () => {
    expect(SECTIONS.length).toBeGreaterThan(40);
    // Parts, the Bus library and the maintenance screens are reached through the Workshop link.
    const reached = [...menuSections(), ...IN_WORKSHOP];
    expect(new Set(reached).size).toBe(reached.length);
    expect([...reached].sort()).toEqual(SECTIONS.filter((id) => id !== "office-displays" && !PAGE_OF[id]).sort());
    for (const id of Object.keys(PAGE_OF)) expect(reached).toContain(menuHome(id));
  });

  it("has five hubs, with their screens as tabs", () => {
    expect(ADMIN_HUBS.map((h) => [h.label, h.tabs.map((t) => t.id)])).toEqual([
      // Jobs, and the finished ones with their billing, are one place.
      ["Jobs", ["trips", "billing"]],
      ["Vehicles & drivers", ["vehicles", "drivers", "documents", "shifts"]],
      // Support requests and lost items, together.
      ["Passenger help", ["support", "lost-items"]],
      // Every report, the master report first.
      ["Reports", ["master-report", "vehicle-logs", "driving-reports", "route-analytics", "fleet-analytics"]],
      ["Routes", ["route-planner", "route-explorer", "plan-pickups", "staff-schedule", "travel-times"]],
    ]);
  });

  it("Passengers and Live fleet are one page each; their other parts open on them", () => {
    expect(PAGE_OF).toEqual({ cards: "directory", "card-designs": "directory", checkins: "directory", "fleet-workspace": "fleet", health: "fleet" });
    expect(["cards", "card-designs", "checkins", "directory", "vehicles"].map(menuHome)).toEqual(["directory", "directory", "directory", "directory", "vehicles"]);
    expect(["fleet", "fleet-workspace", "health"].map(menuHome)).toEqual(["fleet", "fleet", "fleet"]);
    expect(hubOf("cards")).toBeNull();
    expect(hubOf("health")).toBeNull();
  });

  it("puts the hubs and everyday screens at the top, with Sign-up day on its own and the Workshop last, in 25 links", () => {
    const top = ADMIN_MENU.slice(0, ADMIN_MENU.findIndex((e) => e && e.group));
    expect(top).toEqual(["overview", "fleet", { hub: "jobs" }, { hub: "vehicles-drivers" }, { hub: "routes" }, "directory", { hub: "passenger-help" }, "signup-day", "users", "companies", "workshop"]);
    const links = ADMIN_MENU.reduce((n, e) => n + (e === "divider" ? 0 : e.ids ? e.ids.length : 1), 0);
    // 37 with the Maintenance group; 22 once it's one Workshop link, Support and
    // Lost items are Passenger help, and the four reports one Reports link;
    // 23 with Desktop app (download for Windows) in Operations; 24 with
    // 25 with Platform (owner-only overview).
    // Transport operators (main admins) in All tools.
    expect(links).toBe(25);
    expect(groupOf("desktop-app")).toBe("Operations");
    expect(groupOf("operators")).toBe("All tools");
  });

  it("opens the Workshop at its own address; Parts, the Bus library and the maintenance screens open in it; every other section inside Admin", () => {
    expect(ADMIN_MENU.some((e) => e && e.group === "Maintenance")).toBe(false);
    expect(adminPath("workshop")).toBe("/workshop");
    expect(adminPath("parts")).toBe("/workshop/parts");
    expect(adminPath("library")).toBe("/workshop");
    expect(adminPath("faults")).toBe("/workshop/maintenance/faults");
    expect(adminPath("service")).toBe("/workshop/maintenance/service");
    expect(adminPath("incident-reports")).toBe("/workshop/maintenance/incident-reports");
    expect(Object.keys(OWN_PAGES).sort()).toEqual(["calendar", "faults", "incident-reports", "inspection-history", "library", "parts", "safety-standards", "schedule", "service", "service-history", "templates", "workshop"]);
    expect(adminPath("users")).toBe("/admin/users");
  });

  it("finds a section's hub and folding group", () => {
    expect(hubOf("drivers")?.label).toBe("Vehicles & drivers");
    expect(hubOf("fleet")).toBeNull();
    expect(hubOf("billing")?.label).toBe("Jobs");
    expect(groupOf("billing")).toBeNull();
    expect(hubOf("faults")).toBeNull();
    expect(groupOf("faults")).toBeNull();
    expect(groupOf("messaging")).toBe("Operations");
    expect(groupOf("drivers")).toBeNull();
  });

  it("a hub link opens its first tab, then the tab last used there", () => {
    expect(hubTarget("routes")).toBe("route-planner");
    rememberTab("travel-times");
    expect(hubTarget("routes")).toBe("travel-times");
    rememberTab("faults");
    expect(hubTarget("routes")).toBe("travel-times");
    expect(hubTarget("nope")).toBeNull();
  });

  it("each hub's tabs keep what was picked in it, and nothing else", () => {
    expect(Object.fromEntries(ADMIN_HUBS.map((h) => [h.id, h.carry]))).toEqual({
      jobs: [], "vehicles-drivers": ["bus", "driver"], "passenger-help": [], reports: [], routes: ["route"],
    });
    expect(carriedSearch("billing", "?bus=b1")).toBe("");
    expect(carriedSearch("drivers", "?bus=b1&driver=d1&create=1")).toBe("?bus=b1&driver=d1");
    expect(carriedSearch("shifts", "?bus=b1&driver=d1")).toBe("?bus=b1&driver=d1");
    expect(carriedSearch("travel-times", "?route=r1")).toBe("?route=r1");
    expect(carriedSearch("vehicles", "")).toBe("");
    expect(carriedSearch("faults", "?bus=b1")).toBe("");
  });
});
