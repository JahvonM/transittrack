import { describe, it, expect } from "vitest";
import { pageSizeFor, gridClassFor, toggleFavourite, readWallPrefs, writeWallPrefs } from "../cameraWallLayout";
describe("camera wall layout", () => {
  it("sizes pages from the chosen layout, with no fleet limit", () => {
    expect(["2x2", "3x3", "4x4", "5x5", "single", "auto", "nonsense"].map(pageSizeFor)).toEqual([4, 9, 16, 25, 1, 9, 9]);
    expect(gridClassFor("4x4")).toBe("grid-cols-4");
  });
  it("toggles favourites", () => {
    expect(toggleFavourite(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleFavourite(["a", "b"], "a")).toEqual(["b"]);
  });
  it("saves and restores preferences, ignoring bad data", () => {
    const saved = writeWallPrefs({ layout: "3x3", favourites: ["v1", "v2"], filter: "camera" });
    expect(readWallPrefs(saved)).toEqual({ layout: "3x3", favourites: ["v1", "v2"], filter: "camera" });
    expect(readWallPrefs("{not json")).toEqual({ layout: "auto", favourites: [], filter: "all" });
    expect(readWallPrefs(JSON.stringify({ layout: "9x9", favourites: [1, "ok", "ok", {}] }))).toEqual({ layout: "auto", favourites: ["ok"], filter: "all" });
  });
});
