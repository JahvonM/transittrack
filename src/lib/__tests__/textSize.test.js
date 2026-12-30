import { describe, it, expect } from "vitest";
import { applyTextSize, readTextSize, saveTextSize } from "../textSize.js";

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const root = () => { const a = new Map(); return { setAttribute: (k, v) => a.set(k, v), removeAttribute: (k) => a.delete(k), get: (k) => a.get(k) }; };

describe("text size", () => {
  it("is Normal until chosen, and only a known size is kept", () => {
    const s = memory();
    expect(readTextSize(s)).toBe("normal");
    s.setItem("tt_text_size", "huge");
    expect(readTextSize(s)).toBe("normal");
  });
  it("is saved on this device and marks the page", () => {
    const s = memory(), r = root();
    globalThis.document = { documentElement: r };
    expect(saveTextSize("xl", s)).toBe("xl");
    expect(readTextSize(s)).toBe("xl");
    expect(r.get("data-text-size")).toBe("xl");
    saveTextSize("normal", s);
    expect(readTextSize(s)).toBe("normal");
    expect(r.get("data-text-size")).toBeUndefined();
    applyTextSize("large", r);
    expect(r.get("data-text-size")).toBe("large");
    delete globalThis.document;
  });
});
