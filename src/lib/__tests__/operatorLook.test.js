import { describe, it, expect } from "vitest";
import { accentCss, accentShades, hexToHsl } from "../operatorLook.js";
import { cleanDashboard, DEFAULT_DASHBOARD } from "../../../base44/shared/dashboardLayout.ts";

describe("an operator's colour", () => {
  it("gets a bright shade for dark mode and a deep one for light mode", () => {
    expect(hexToHsl("#ff0000")).toEqual({ h: 0, s: 100, l: 50 });
    // A very dark navy still gives a bright, readable dark-mode accent.
    expect(accentShades("#0b1f2e")).toEqual({ dark: "206 61% 58%", light: "206 61% 24%" });
    // A pale yellow still gives a deep light-mode accent for white text.
    expect(accentShades("#fff59d").light).toMatch(/ 34%$/);
    expect(accentShades("nope")).toBeNull();
  });
  it("writes the theme rules the app's own colours use", () => {
    const css = accentCss("#1f8a70");
    expect(css).toContain('html[data-accent="operator"]{--primary:');
    expect(css).toContain('html.light[data-accent="operator"]');
    expect(css).toContain("--px-tint-bright:hsl(");
    expect(accentCss("")).toBe("");
  });
});

describe("dashboard layouts", () => {
  it("keeps known sections once, in order, and adds new ones with their defaults", () => {
    const out = cleanDashboard({ sections: [{ id: "jobs", wide: true }, { id: "jobs" }, { id: "x" }, { id: "map", hidden: true }] });
    expect(out.sections.slice(0, 2)).toEqual([{ id: "jobs", hidden: false, wide: true }, { id: "map", hidden: true, wide: false }]);
    expect(out.sections).toHaveLength(DEFAULT_DASHBOARD.length);
    expect(out.sections.find((s) => s.id === "runs")).toEqual({ id: "runs", hidden: true, wide: false });
    expect(cleanDashboard(null)).toBeNull();
    expect(cleanDashboard({ sections: [], links: Array(12).fill("fleet").concat(["trips"]) }).links).toEqual(["fleet", "trips"]);
  });
});
