import { describe, it, expect } from "vitest";
import { updateHint } from "../tabletUpdateHint";

describe("what to do after a tablet update didn't go through", () => {
  it("tells admins to install build 17 by USB once on older tablets that refuse every update file", () => {
    const hint = updateHint({ action: "app_update", result_code: "UPDATE_INVALID" }, { native_app_code: 11 });
    expect(hint).toContain("build 11");
    expect(hint).toContain("Install build 17");
    expect(hint).toContain("Set up a device");
  });
  it("gives no USB advice once the tablet has build 17", () => {
    expect(updateHint({ action: "app_update", result_code: "UPDATE_INVALID" }, { native_app_code: 17 })).toBe("");
  });
  it("explains a busy or hidden app, and says nothing for other actions or results", () => {
    expect(updateHint({ action: "app_update", result_code: "TABLET_BUSY" }, { native_app_code: 11 })).toContain("3 minutes");
    expect(updateHint({ action: "app_update", result_code: "APP_NOT_VISIBLE" })).toContain("Open the app");
    expect(updateHint({ action: "reboot", result_code: "TABLET_BUSY" })).toBe("");
    expect(updateHint({ action: "app_update", result_code: "UPDATE_INSTALLED" })).toBe("");
    expect(updateHint(null)).toBe("");
  });
});
