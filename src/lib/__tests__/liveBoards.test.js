import { describe, expect, it } from "vitest";
import { LIVE_BOARDS } from "../liveBoards";

describe("live airport boards", () => {
  it("are https links to Grenada's airport, each with a name and a unique id", () => {
    expect(LIVE_BOARDS.length).toBeGreaterThan(0);
    expect(new Set(LIVE_BOARDS.map((b) => b.id)).size).toBe(LIVE_BOARDS.length);
    for (const b of LIVE_BOARDS) {
      expect(b.url).toMatch(/^https:\/\//);
      expect(b.url.toLowerCase()).toMatch(/gnd|tgpy/);
      expect(b.name).toBeTruthy();
    }
  });
});
