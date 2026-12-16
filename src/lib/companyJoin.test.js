import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { codeFromJoinQr, peekPendingInvite, peekPendingJoinCode, rememberJoinCode, takePendingInvite, takePendingJoinCode } from "./companyJoin";

describe("codeFromJoinQr", () => {
  it("reads the code from a company join QR link", () => {
    expect(codeFromJoinQr("https://eager-transit-track-go.base44.app/join#code=abcd2345efgh")).toBe("ABCD2345EFGH");
  });
  it("accepts a bare company code", () => {
    expect(codeFromJoinQr(" abcd2345efgh ")).toBe("ABCD2345EFGH");
  });
  it("refuses other QR codes", () => {
    expect(codeFromJoinQr("https://example.com/pay#code=ABCD2345EFGH")).toBe("");
    expect(codeFromJoinQr("https://example.com/join#code=<script>")).toBe("");
    expect(codeFromJoinQr("hello")).toBe("");
    expect(codeFromJoinQr("")).toBe("");
  });
});

describe("a scanned code waiting for sign-in", () => {
  beforeEach(() => {
    const items = new Map();
    vi.stubGlobal("sessionStorage", {
      getItem: (k) => (items.has(k) ? items.get(k) : null),
      setItem: (k, v) => { items.set(k, String(v)); },
      removeItem: (k) => { items.delete(k); },
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("can be read any number of times while the screen draws, and is forgotten only when taken", () => {
    expect(rememberJoinCode("abcd2345efgh")).toBe(true);
    // React may draw the passenger home twice before showing it.
    expect(peekPendingJoinCode()).toBe("ABCD2345EFGH");
    expect(peekPendingJoinCode()).toBe("ABCD2345EFGH");
    expect(takePendingJoinCode()).toBe("ABCD2345EFGH");
    expect(peekPendingJoinCode()).toBe("");
    expect(takePendingJoinCode()).toBe("");
  });

  it("a setup link works the same way, and a damaged one is never returned", () => {
    sessionStorage.setItem("tt_pending_company_invite", "a".repeat(64));
    expect(peekPendingInvite()).toBe("a".repeat(64));
    expect(takePendingInvite()).toBe("a".repeat(64));
    expect(peekPendingInvite()).toBe("");
    sessionStorage.setItem("tt_pending_company_invite", "<script>");
    sessionStorage.setItem("tt_pending_company_code", "short");
    expect(peekPendingInvite()).toBe("");
    expect(peekPendingJoinCode()).toBe("");
  });
});
