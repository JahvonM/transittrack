import { describe, it, expect } from "vitest";
import { parseTvCommand, describeTvAction } from "../tvVoice.js";
import { commandToRun } from "../tvApp.js";

describe("parseTvCommand", () => {
  it("picks a screen from what was said", () => {
    expect(parseTvCommand("Show the cameras")).toEqual({ type: "layout", layout: "cameras" });
    expect(parseTvCommand("open the map")).toEqual({ type: "layout", layout: "fleet" });
    expect(parseTvCommand("Where are the buses?")).toEqual({ type: "layout", layout: "fleet" });
    expect(parseTvCommand("put up today's jobs")).toEqual({ type: "layout", layout: "calendar" });
    expect(parseTvCommand("show the to-do list")).toEqual({ type: "layout", layout: "todo" });
    expect(parseTvCommand("Notes")).toEqual({ type: "layout", layout: "notes" });
    expect(parseTvCommand("who's on shift")).toEqual({ type: "layout", layout: "staff" });
    expect(parseTvCommand("show maintenance")).toEqual({ type: "layout", layout: "maintenance" });
    expect(parseTvCommand("follow the timetable")).toEqual({ type: "layout", layout: "auto" });
  });

  it("understands the remote's buttons", () => {
    expect(parseTvCommand("next screen")).toEqual({ type: "command", command: "next" });
    expect(parseTvCommand("go back")).toEqual({ type: "command", command: "previous" });
    expect(parseTvCommand("go home")).toEqual({ type: "command", command: "home" });
    expect(parseTvCommand("Message: Bus 4 is running 20 minutes late.")).toEqual({ type: "message", text: "Bus 4 is running 20 minutes late" });
    expect(parseTvCommand("tell everyone the meeting is off")).toEqual({ type: "message", text: "the meeting is off" });
    expect(parseTvCommand("show the pickups")).toEqual({ type: "layout", layout: "pickups" });
    expect(parseTvCommand("what's coming up")).toEqual({ type: "layout", layout: "pickups" });
    expect(parseTvCommand("show the clock")).toEqual({ type: "layout", layout: "clock" });
    for (const [said, layout] of [["show the briefing", "briefing"], ["who is in", "checkins"], ["show the week", "week"], ["scoreboard", "scoreboard"], ["birthdays", "notices"], ["what's due soon", "expiry"], ["show fuel", "fuel"]]) {
      expect(parseTvCommand(said), said).toEqual({ type: "layout", layout });
    }
    expect(describeTvAction({ type: "message", text: "x" })).toBe("Message on the TV");
    expect(parseTvCommand("take me to the home screen")).toEqual({ type: "command", command: "home" });
    expect(describeTvAction({ type: "command", command: "home" })).toBe("Going to the TV's home screen");
    expect(parseTvCommand("refresh the TV")).toEqual({ type: "command", command: "refresh" });
    expect(parseTvCommand("bring the app back")).toEqual({ type: "command", command: "front" });
    expect(parseTvCommand("show on TV")).toEqual({ type: "command", command: "front" });
    expect(parseTvCommand("turn the screen off")).toEqual({ type: "blank", blanked: true });
    expect(parseTvCommand("turn it back on")).toEqual({ type: "blank", blanked: false });
    expect(parseTvCommand("turn the TV back on")).toEqual({ type: "blank", blanked: false });
  });

  it("says nothing when it isn't sure, or the screen can't do it", () => {
    expect(parseTvCommand("")).toBeNull();
    expect(parseTvCommand("what's the weather like")).toBeNull();
    expect(parseTvCommand("show the cameras", { hasCameras: false })).toBeNull();
    expect(parseTvCommand("timetable", { hasTimetable: false })).toBeNull();
  });

  it("describes what it did", () => {
    expect(describeTvAction({ type: "layout", layout: "fleet" }, { fleet: "Fleet" })).toBe("Showing Fleet");
    expect(describeTvAction({ type: "command", command: "front" })).toBe("Bringing the app to the front");
  });
});

describe("commandToRun", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  const cmd = (name, ageMs, id = "abc") => ({ id, name, at: new Date(now - ageMs).toISOString() });
  it("runs a recent command once", () => {
    expect(commandToRun(cmd("refresh", 5_000), "", now)).toBe("refresh");
    expect(commandToRun(cmd("refresh", 5_000), "abc", now)).toBeNull();
    expect(commandToRun(cmd("home", 5_000), "", now)).toBe("home");
    expect(commandToRun(cmd("web", 5_000), "", now)).toBe("web");
    expect(commandToRun(cmd("refresh", 3 * 60_000), "", now)).toBeNull();
    expect(commandToRun(cmd("reboot", 1_000), "", now)).toBeNull();
    expect(commandToRun(null, "", now)).toBeNull();
  });
});
