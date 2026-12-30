import { describe, it, expect } from "vitest";
import { cleanCustomFields, cleanCustomValues, customValueText, fieldsFor, missingRequired, validStoredValues } from "../../../base44/shared/customFields.ts";

const fields = cleanCustomFields([
  { label: "Room number", type: "text", place: "passenger", required: true },
  { label: "Child seat", type: "yes_no", place: "job" },
  { label: "Bags", type: "number", place: "job" },
  { label: "Vehicle size", type: "list", place: "job", options: ["Small", " Large ", "Small", ""] },
]);

describe("custom fields", () => {
  it("keeps good fields, gives them ids, and drops ones that can't work", () => {
    expect(fields.map((f) => [f.id, f.type, f.place])).toEqual([["room_number", "text", "passenger"], ["child_seat", "yes_no", "job"], ["bags", "number", "job"], ["vehicle_size", "list", "job"]]);
    expect(fields[3].options).toEqual(["Small", "Large"]);
    expect(cleanCustomFields([{ label: "", type: "text", place: "job" }, { label: "X", type: "date", place: "job" }, { label: "Y", type: "list", place: "job", options: [] }, { label: "Z", type: "text", place: "trip" }])).toEqual([]);
    // An id is kept so answers stay with the field; repeated names get their own.
    expect(cleanCustomFields([{ id: "keep_me", label: "A", type: "text", place: "job" }, { label: "Same", type: "text", place: "job" }, { label: "Same", type: "text", place: "job" }]).map((f) => f.id)).toEqual(["keep_me", "same", "same_2"]);
    expect(cleanCustomFields(Array.from({ length: 30 }, (_, i) => ({ label: `F${i}`, type: "text", place: "job" })))).toHaveLength(20);
  });
  it("cleans answers for each field and keeps answers to removed fields", () => {
    const out = cleanCustomValues(fields, "job", { child_seat: true, bags: "3", vehicle_size: "Huge", room_number: "12" }, { old_field: "kept", bags: 1 });
    expect(out).toEqual({ old_field: "kept", child_seat: true, bags: 3 });
    expect(cleanCustomValues(fields, "job", { child_seat: "no", vehicle_size: "Large" })).toEqual({ child_seat: false, vehicle_size: "Large" });
  });
  it("lists required fields left empty", () => {
    expect(missingRequired(fields, "passenger", {})).toEqual(["Room number"]);
    expect(missingRequired(fields, "passenger", { room_number: " 12 " })).toEqual([]);
    expect(missingRequired(fields, "job", {})).toEqual([]);
  });
  it("shows answers as text", () => {
    const [, seat, bags] = fields;
    expect(customValueText(seat, true)).toBe("Yes");
    expect(customValueText(seat, false)).toBe("No");
    expect(customValueText(bags, 4)).toBe("4");
    expect(customValueText(bags, undefined)).toBe("");
    expect(fieldsFor(fields, "job")).toHaveLength(3);
  });
  it("checks the shape of stored answers", () => {
    expect(validStoredValues({ a: "x", b: 2, c: false })).toBe(true);
    expect(validStoredValues(null)).toBe(true);
    expect(validStoredValues({ "Bad Key": "x" })).toBe(false);
    expect(validStoredValues({ a: { nested: 1 } })).toBe(false);
    expect(validStoredValues({ a: "x".repeat(501) })).toBe(false);
    expect(validStoredValues(["a"])).toBe(false);
  });
});
