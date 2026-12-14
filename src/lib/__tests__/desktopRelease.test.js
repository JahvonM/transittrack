import { describe, expect, it } from "vitest";
import { fetchDesktopRelease, newerVersion, newestDesktopRelease, releasesApi } from "@/lib/desktopRelease";

const SITE = "https://app.mcsweenstransport.com";

const release = (v, more = {}, asset = {}) => ({
  tag_name: `desktop-v${v}`, draft: false, prerelease: false, published_at: "2026-12-03T10:00:00Z",
  assets: [{ name: `TransitTrack-Desktop-Setup-${v}.exe`, state: "uploaded", size: 116039165, digest: `sha256:${"a".repeat(64)}`,
    browser_download_url: `${SITE}/native-releases/desktop-v${v}/TransitTrack-Desktop-Setup-${v}.exe`, ...asset }],
  ...more,
});

describe("newest desktop installer", () => {
  it("picks the newest stable desktop release and ignores kiosk builds and prereleases", () => {
    const kiosk = { tag_name: "kiosk-build-15", draft: false, prerelease: true, assets: [{ name: "kiosk-build-15.apk" }] };
    const r = newestDesktopRelease([kiosk, release("0.2.3"), release("0.2.10"), release("0.3.0", { prerelease: true }), release("0.4.0", { draft: true })], SITE);
    expect(r).toEqual({
      version: "0.2.10", name: "TransitTrack-Desktop-Setup-0.2.10.exe", size: 116039165, sha256: "a".repeat(64), publishedAt: "2026-12-03T10:00:00Z",
      url: `${SITE}/native-releases/desktop-v0.2.10/TransitTrack-Desktop-Setup-0.2.10.exe`,
    });
    expect(newerVersion("0.10.0", "0.9.0")).toBe(true);
    expect(newerVersion("0.2.3", "0.2.3")).toBe(false);
  });

  it("never offers a download from anywhere else, or one that isn't uploaded", () => {
    for (const asset of [{ browser_download_url: "https://evil.invalid/setup.exe" }, { browser_download_url: "https://github.com/JahvonM/transittrack/releases/download/desktop-v0.2.9/TransitTrack-Desktop-Setup-0.2.9.exe" }, { state: "starter" }, { size: 0 }, { name: "other.exe" }]) {
      expect(newestDesktopRelease([release("0.2.9", {}, asset)], SITE)).toBeNull();
    }
    expect(newestDesktopRelease([release("0.2.9", { tag_name: "desktop-v0.2.9-beta" })], SITE)).toBeNull();
    expect(newestDesktopRelease({ message: "rate limited" }, SITE)).toBeNull();
  });

  it("asks the website's release list (so the repository can be private) and says so when it is busy", async () => {
    let asked;
    const r = await fetchDesktopRelease(async (url) => { asked = url; return Response.json([release("0.2.9")]); }, SITE);
    expect(asked).toBe(`${SITE}/native-releases/desktop-releases.json`);
    expect(asked).toBe(releasesApi(SITE));
    expect(r.version).toBe("0.2.9");
    await expect(fetchDesktopRelease(async () => new Response("{}", { status: 503 }), SITE)).rejects.toThrow(/busy/);
    await expect(fetchDesktopRelease(async () => new Response("{}", { status: 502 }), SITE)).rejects.toThrow(/didn't answer/);
  });
});
