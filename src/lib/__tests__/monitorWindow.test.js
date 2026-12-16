import { describe, it, expect } from "vitest";
import { isMonitorWindow, monitorPath, secondScreenFeatures, nextPage, cycleSeconds } from "../monitorWindow";
describe("monitor window", () => {
  it("recognises the monitor window from its address", () => {
    expect(isMonitorWindow("?monitor=1")).toBe(true);
    expect(isMonitorWindow("?monitor=0")).toBe(false);
    expect(isMonitorWindow("")).toBe(false);
    expect(monitorPath()).toBe("/admin/fleet-workspace?monitor=1");
  });
  it("places the window on a second screen when there is one", () => {
    expect(secondScreenFeatures([{ isPrimary: true, availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1040 }, { isPrimary: false, availLeft: 1920, availTop: 0, availWidth: 2560, availHeight: 1400 }]))
      .toBe("popup=yes,left=1920,top=0,width=2560,height=1400");
    expect(secondScreenFeatures([{ isPrimary: true }])).toBe("popup=yes,width=1280,height=800");
    expect(secondScreenFeatures()).toBe("popup=yes,width=1280,height=800");
  });
  it("cycles round the pages and ignores odd settings", () => {
    expect([nextPage(0, 3), nextPage(2, 3), nextPage(0, 1), nextPage(0, 0)]).toEqual([1, 0, 0, 0]);
    expect([cycleSeconds(30), cycleSeconds(7), cycleSeconds(undefined)]).toEqual([30, 0, 0]);
  });
});
