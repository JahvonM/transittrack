import { describe, it, expect } from "vitest";
import { load, mock, request } from "../../../security-tests/helpers.js";
import { adPlaces, adState, cleanAd, cleanViews, publicAd, servingAds } from "../../../base44/shared/ads.ts";

// Advertisements (docs/ads.md): where and when each ad shows, how they take
// turns, and the views and taps counted for Admin → Advertisements.

const TODAY = "2026-12-29";
// One loaded copy per fake server, as a running function keeps its memory
// between requests.
const loaded = new WeakMap();
const call = async (name, sdk, body) => {
  if (!loaded.has(sdk)) loaded.set(sdk, {});
  const copies = loaded.get(sdk);
  copies[name] ||= load(name, sdk).default;
  const r = await copies[name](request(body));
  return { status: r.status, body: await r.json() };
};
const ad = (id, more = {}) => ({ id, title: `Ad ${id}`, active: true, created_date: "2026-12-01", ...more });

describe("which ads show where, and when", () => {
  it("shows an ad only between its first and last day, and not while hidden", () => {
    expect(adState(ad("a"), TODAY)).toBe("live");
    expect(adState(ad("a", { starts_on: "2026-12-30" }), TODAY)).toBe("scheduled");
    expect(adState(ad("a", { ends_on: "2026-12-28" }), TODAY)).toBe("ended");
    expect(adState(ad("a", { starts_on: TODAY, ends_on: TODAY }), TODAY)).toBe("live");
    expect(adState(ad("a", { active: false }), TODAY)).toBe("hidden");
  });

  it("keeps each ad to its places; an older ad shows where ads always did", () => {
    expect(adPlaces(ad("a"))).toEqual(["passenger", "tablet"]);
    expect(adPlaces(ad("a", { placements: ["office_tv", "nope"] }))).toEqual(["office_tv"]);
    const rows = [ad("p", { placements: ["passenger"] }), ad("t", { placements: ["tablet", "office_tv"] }), ad("old")];
    expect(servingAds(rows, { place: "passenger", today: TODAY }).map((a) => a.id)).toEqual(["p", "old"]);
    expect(servingAds(rows, { place: "tablet", today: TODAY }).map((a) => a.id)).toEqual(["t", "old"]);
    expect(servingAds(rows, { place: "office_tv", today: TODAY }).map((a) => a.id)).toEqual(["t"]);
  });

  it("takes turns in the order set, and shows a company's ad only to that company", () => {
    const rows = [ad("c", { order: 3 }), ad("a", { order: 1 }), ad("mine", { order: 2, company_id: "co-1" }), ad("theirs", { order: 0, company_id: "co-2" })];
    expect(servingAds(rows, { place: "tablet", companyIds: ["co-1"], today: TODAY }).map((a) => a.id)).toEqual(["a", "mine", "c"]);
    expect(servingAds(rows, { place: "tablet", today: TODAY }).map((a) => a.id)).toEqual(["a", "c"]);
  });

  it("sends a video to bus tablets and office TVs, never to the passenger app", () => {
    const row = ad("v", { video_url: "storage://private/uploads/2026-12/clip.mp4", image_url: "https://files.test/p.webp", link: "javascript:alert(1)", seconds: 99 });
    expect(publicAd(row, "tablet")).toEqual({ id: "v", title: "Ad v", message: "", image_url: "https://files.test/p.webp", video_url: "storage://private/uploads/2026-12/clip.mp4", link: "", seconds: 10 });
    expect(publicAd(row, "passenger")).not.toHaveProperty("video_url");
  });

  it("checks what an admin saves", () => {
    expect(cleanAd({ title: " Summer sale ", link: "https://shop.test/x", starts_on: "2027-01-01", ends_on: "2027-01-31", placements: ["office_tv", "passenger"], seconds: 15 }))
      .toEqual({ title: "Summer sale", link: "https://shop.test/x", starts_on: "2027-01-01", ends_on: "2027-01-31", placements: ["passenger", "office_tv"], seconds: 15 });
    for (const bad of [
      { title: "" }, { title: "x".repeat(81) }, { title: "a", link: "http://shop.test" }, { title: "a", link: "javascript:alert(1)" },
      { title: "a", starts_on: "2027-02-30" }, { title: "a", starts_on: "2027-02-01", ends_on: "2027-01-01" },
      { title: "a", placements: [] }, { title: "a", placements: ["billboard"] }, { title: "a", seconds: 2 },
      { title: "a", video_url: "https://files.test/clip.gif" }, { title: "a", video_url: "storage://private/uploads/../secret.mp4" },
    ]) expect(() => cleanAd(bad), JSON.stringify(bad)).toThrow();
    expect(cleanAd({ video_url: "storage://private/uploads/2026-12/clip.webm" }, { partial: true })).toEqual({ video_url: "storage://private/uploads/2026-12/clip.webm" });
    // A change to the last day alone is checked against the saved first day.
    expect(() => cleanAd({ ends_on: "2027-01-01" }, { partial: true, existing: { starts_on: "2027-02-01" } })).toThrow("before the first day");
  });

  it("counts only the ads a screen was sent, a sane number at a time", () => {
    expect(cleanViews({ a: 3, b: 2, gone: 9, c: -1, d: "x", e: 99999 }, new Set(["a", "b", "c", "d", "e"]))).toEqual([["a", 3], ["b", 2], ["e", 500]]);
    expect(cleanViews(["a"], new Set(["a"]))).toEqual([]);
  });
});

function withAds(role = "staff") {
  const sdk = mock(role);
  sdk.tables.Advertisement = [
    ad("live", { order: 1, placements: ["passenger", "tablet"], link: "https://shop.test/a" }),
    ad("tv-only", { order: 2, placements: ["office_tv"] }),
    ad("later", { order: 3, starts_on: "2999-01-01" }),
    ad("for-a", { order: 4, company_id: "a" }),
    ad("for-b", { order: 5, company_id: "b-other" }),
  ];
  sdk.tables.AuditLog = [];
  return sdk;
}

describe("the ads function", () => {
  it("gives a passenger today's ads for the app and their company, and counts views and taps once", async () => {
    const sdk = withAds();
    const feed = await call("ads", sdk, { action: "feed", place: "passenger" });
    expect(feed.status).toBe(200);
    expect(feed.body.ads.map((a) => a.id)).toEqual(["live", "for-a"]);
    const seen = await call("ads", sdk, { action: "seen", place: "passenger", ad_ids: ["live", "for-a", "tv-only", "nope"] });
    expect(seen.body.counted).toBe(2);
    // The same person again within 10 minutes: not counted twice.
    expect((await call("ads", sdk, { action: "seen", place: "passenger", ad_ids: ["live"] })).body.counted).toBe(0);
    expect((await call("ads", sdk, { action: "tap", place: "passenger", ad_id: "live" })).body.counted).toBe(1);
    expect((await call("ads", sdk, { action: "tap", place: "passenger", ad_id: "tv-only" })).body.counted).toBe(0);
    expect(sdk.adCountRows).toEqual([
      { ad_id: "live", place: "passenger", views: 1, taps: 1 },
      { ad_id: "for-a", place: "passenger", views: 1, taps: 0 },
    ]);
    expect((await call("ads", sdk, { action: "feed", place: "tablet" })).status).toBe(400);
  });

  it("lets only a main admin list, add, change, reorder and delete ads", async () => {
    for (const role of ["staff", "admin", "company"]) {
      const sdk = withAds(role);
      expect((await call("ads", sdk, { action: "list" })).status, role).toBe(403);
      expect((await call("ads", sdk, { action: "save", ad: { title: "x" } })).status, role).toBe(403);
    }
    const sdk = withAds("main-admin");
    const made = await call("ads", sdk, { action: "save", ad: { title: "New year", placements: ["tablet", "office_tv"], starts_on: "2027-01-01", ends_on: "2027-01-07", seconds: 20, video_url: "https://files.test/clip.mp4" } });
    expect(made.status).toBe(200);
    expect(made.body.ad).toMatchObject({ title: "New year", placements: ["tablet", "office_tv"], seconds: 20, order: 6, state: "scheduled", active: true });
    const id = made.body.ad.id;
    const changed = await call("ads", sdk, { action: "save", id, ad: { title: "New year sale", ends_on: "2027-01-14" } });
    expect(changed.body.ad).toMatchObject({ title: "New year sale", starts_on: "2027-01-01", ends_on: "2027-01-14", video_url: "https://files.test/clip.mp4" });
    expect((await call("ads", sdk, { action: "save", id, ad: { ends_on: "2026-01-01" } })).status).toBe(400);
    expect((await call("ads", sdk, { action: "save", ad: { title: "x", company_id: "missing" } })).status).toBe(400);
    await call("ads", sdk, { action: "move", id, direction: -1 });
    const list = await call("ads", sdk, { action: "list" });
    expect(list.body.ads.map((a) => a.id)).toEqual(["live", "tv-only", "later", "for-a", id, "for-b"]);
    expect(list.body.ads.find((a) => a.id === "later").state).toBe("scheduled");
    expect(list.body.companies.map((c) => c.id)).toContain("a");
    expect((await call("ads", sdk, { action: "delete", id })).status).toBe(200);
    expect(sdk.tables.Advertisement.some((a) => a.id === id)).toBe(false);
    expect(sdk.tables.AuditLog.map((a) => a.summary)).toEqual(["Added ad: New year", "Changed ad: New year sale", "Deleted ad: New year sale"]);
  });

  it("shows each ad's views and taps by place", async () => {
    const sdk = withAds("main-admin");
    await sdk.asServiceRole.countAd("live", "passenger", 4, 1);
    await sdk.asServiceRole.countAd("live", "tablet", 10, 0);
    const list = await call("ads", sdk, { action: "list" });
    const live = list.body.ads.find((a) => a.id === "live");
    expect(live.counts).toMatchObject({ views: 14, taps: 1, by_place: { passenger: { views: 4, taps: 1 }, tablet: { views: 10, taps: 0 } } });
    expect(list.body.ads.find((a) => a.id === "tv-only").counts.views).toBe(0);
  });
});

describe("bus tablets", () => {
  it("get today's ads for tablets and their company, and report how often each was shown", async () => {
    const sdk = withAds(null);
    const r = await call("kioskHeartbeat", sdk, { device_id: "tablet", ad_views: { live: 6, "tv-only": 3, "for-a": 2 } });
    expect(r.status).toBe(200);
    expect(r.body.context.ads.map((a) => a.id)).toEqual(["live", "for-a"]);
    expect(r.body.context.ads[0]).toMatchObject({ seconds: 10, video_url: "" });
    expect(sdk.adCountRows).toEqual([
      { ad_id: "live", place: "tablet", views: 6, taps: 0 },
      { ad_id: "for-a", place: "tablet", views: 2, taps: 0 },
    ]);
  });
});
