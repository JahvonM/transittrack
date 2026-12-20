import { describe, it, expect } from "vitest";
import { phoneText } from "../appSupport.js";

describe("phoneText", () => {
  it("writes +1 numbers the way people read them, others with a plus", () => {
    expect(phoneText("14734066279")).toBe("+1 (473) 406-6279");
    expect(phoneText("447700900123")).toBe("+447700900123");
    expect(phoneText("")).toBe("");
    expect(phoneText(null)).toBe("");
  });
});
