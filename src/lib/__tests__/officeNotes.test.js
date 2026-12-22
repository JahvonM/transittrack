import { describe, expect, it } from "vitest";
import { orderTodos, parseSpoken } from "../officeNotes";

describe("spoken items", () => {
  it("turns 'add milk to my list' into a to-do", () => {
    expect(parseSpoken("Add milk to my list")).toEqual({ kind: "todo", text: "Milk" });
    expect(parseSpoken("add new tyres to the to-do list.")).toEqual({ kind: "todo", text: "New tyres" });
    expect(parseSpoken("put call the depot on my tasks")).toEqual({ kind: "todo", text: "Call the depot" });
  });
  it("turns 'note that ...' and 'remember to ...' into notes", () => {
    expect(parseSpoken("note that the depot closes at 5")).toEqual({ kind: "note", text: "The depot closes at 5" });
    expect(parseSpoken("Remember to call Sam", "todo")).toEqual({ kind: "note", text: "Call Sam" });
  });
  it("uses the open screen when no command is spoken", () => {
    expect(parseSpoken("bus 3 needs washing", "note")).toEqual({ kind: "note", text: "Bus 3 needs washing" });
    expect(parseSpoken("add oil change")).toEqual({ kind: "todo", text: "Oil change" });
    expect(parseSpoken("   ")).toEqual({ kind: "todo", text: "" });
  });
  it("keeps open to-dos above ticked ones", () => {
    const out = orderTodos([
      { id: "a", done: true, created_date: "2026-12-22T10:00:00Z" },
      { id: "b", done: false, created_date: "2026-12-22T08:00:00Z" },
      { id: "c", done: false, created_date: "2026-12-22T09:00:00Z" },
    ]);
    expect(out.map((n) => n.id)).toEqual(["c", "b", "a"]);
  });
});
