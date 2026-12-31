import { describe, it, expect } from "vitest";
import { load, mock, request } from "../../../security-tests/helpers.js";
import { cleanKeepDays, retentionView } from "../../../base44/shared/dataRetention.ts";

describe("keep records rules", () => {
  it("allows Keep or a listed time no shorter than each kind's minimum", () => {
    expect(cleanKeepDays("chat", 30)).toBe(30);
    expect(cleanKeepDays("chat", 0)).toBe(0);
    expect(cleanKeepDays("chat", 7)).toBeNull();
    expect(cleanKeepDays("audit", 180)).toBeNull();
    expect(cleanKeepDays("audit", 730)).toBe(730);
    expect(cleanKeepDays("gps", 7)).toBe(7);
    expect(cleanKeepDays("gps", 45)).toBeNull();
    expect(cleanKeepDays("trips", 30)).toBeNull();
  });
  it("keeps everything until chosen, except GPS at 90 days", () => {
    const view = retentionView([{ kind: "chat", keep_days: 90, updated_by: "owner@test.invalid" }]);
    expect(view.find((r) => r.kind === "gps").keep_days).toBe(90);
    expect(view.find((r) => r.kind === "chat")).toMatchObject({ keep_days: 90, updated_by: "owner@test.invalid" });
    expect(view.find((r) => r.kind === "audit").keep_days).toBe(0);
  });
});

describe("platformSettings keep records", () => {
  const setup = (owner = true) => {
    const sdk = mock("admin");
    sdk.tables.User[0].platform_owner = owner;
    sdk.tables.RetentionSetting = [];
    const handler = load("platformSettings", sdk).default;
    const send = async (body) => { const r = await handler(request(body)); return { status: r.status, body: await r.json() }; };
    return { sdk, send };
  };
  it("main admins see and change how long records are kept", async () => {
    const { sdk, send } = setup();
    expect((await send({ operation: "retention" })).body.settings).toHaveLength(7);
    const saved = await send({ operation: "save_retention", kind: "chat", keep_days: 180 });
    expect(saved.status).toBe(200);
    expect(saved.body.settings.find((r) => r.kind === "chat").keep_days).toBe(180);
    await send({ operation: "save_retention", kind: "chat", keep_days: 0 });
    expect(sdk.tables.RetentionSetting).toHaveLength(1);
    expect(sdk.tables.RetentionSetting[0].keep_days).toBe(0);
    expect((await send({ operation: "save_retention", kind: "audit", keep_days: 30 })).status).toBe(400);
    expect((await send({ operation: "save_retention", kind: "trips", keep_days: 30 })).status).toBe(400);
  });
  it("is for main admins only", async () => {
    expect((await setup(false).send({ operation: "retention" })).status).toBe(403);
  });
});
