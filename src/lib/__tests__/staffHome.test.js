import { describe, it, expect } from "vitest";
import { cleanStaffHome, DEFAULT_STAFF_HOME } from "../../../base44/shared/staffHome.ts";

describe("staff app home layout", () => {
  it("is the usual layout when nothing is saved", () => {
    expect(cleanStaffHome(undefined)).toEqual(DEFAULT_STAFF_HOME);
    expect(cleanStaffHome("junk")).toEqual(DEFAULT_STAFF_HOME);
  });
  it("keeps the saved order, drops unknown and repeated cards, and adds new ones shown", () => {
    const out = cleanStaffHome([{ id: "message" }, { id: "ghost" }, { id: "flags", hidden: true }, { id: "message", hidden: true }]);
    expect(out.map((s) => [s.id, s.hidden])).toEqual([
      ["notice", false], ["message", false], ["flags", true], ["map", false], ["journey", false], ["alerts", false], ["quick", false],
    ]);
  });
  it("keeps the company update at the top but lets it be hidden", () => {
    const out = cleanStaffHome({ sections: [{ id: "map" }, { id: "notice", hidden: true }] });
    expect(out[0]).toEqual({ id: "notice", hidden: true });
    expect(out[1].id).toBe("map");
  });
});
