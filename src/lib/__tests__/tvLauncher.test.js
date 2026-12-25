import { describe, expect, it } from "vitest";
import { cleanTvApps, youtubeFrom } from "../../../base44/shared/officeDisplay.ts";
import { appFromSpeech, favourites, shelve } from "@/lib/tvCatalogue";
import { nextInDirection } from "@/lib/dpad";
import { commandToRun } from "@/lib/tvApp";

const APPS = [
  { package: "com.google.android.youtube.tv", label: "YouTube" },
  { package: "com.amazon.amazonvideo.livingroom", label: "Prime Video" },
  { package: "com.spotify.tv.android", label: "Spotify" },
  { package: "io.github.jqssun.airplay", label: "AirPlay Server" },
  { package: "com.android.tv.settings", label: "Settings" },
  { package: "com.android.vending", label: "Google Play Store" },
  { package: "org.videolan.vlc", label: "VLC" },
];

describe("the McSween TV home screen", () => {
  it("puts apps on shelves, hides the TV's own, and lists the rest", () => {
    const { shelves, rest, hasStore } = shelve(APPS);
    expect(shelves.map((s) => [s.key, s.items.map((a) => a.label)])).toEqual([["watch", ["YouTube", "Prime Video"]], ["music", ["Spotify"]], ["phone", ["AirPlay Server"]]]);
    expect(rest.map((a) => a.label)).toEqual(["VLC"]);
    expect(hasStore).toBe(true);
    expect(favourites(APPS, 3).map((a) => a.label)).toEqual(["YouTube", "Prime Video", "Spotify"]);
  });
  it("knows which app was said", () => {
    expect(appFromSpeech("open YouTube", APPS)?.package).toBe("com.google.android.youtube.tv");
    expect(appFromSpeech("play spotify please", APPS)?.label).toBe("Spotify");
    expect(appFromSpeech("put on prime", APPS)?.label).toBe("Prime Video");
    expect(appFromSpeech("show the calendar", APPS)).toBeNull();
    expect(appFromSpeech("open netflix", APPS)).toBeNull();
  });
  it("moves focus with the arrow keys to the nearest tile that way", () => {
    const r = (id, x, y) => ({ id, x, y, w: 100, h: 60 });
    const tiles = [r("a", 0, 0), r("b", 120, 0), r("c", 240, 0), r("d", 0, 100), r("e", 130, 100)];
    expect(nextInDirection(tiles[0], tiles, "ArrowRight").id).toBe("b");
    expect(nextInDirection(tiles[1], tiles, "ArrowDown").id).toBe("e");
    expect(nextInDirection(tiles[4], tiles, "ArrowUp").id).toBe("b");
    expect(nextInDirection(tiles[0], tiles, "ArrowLeft")).toBeNull();
  });
  it("runs an open-app command from the iPad once", () => {
    const now = Date.now();
    const cmd = { id: "c1", name: "open_app", app: "com.spotify.tv.android", at: new Date(now - 5000).toISOString() };
    expect(commandToRun(cmd, "", now)).toBe("open_app");
    expect(commandToRun(cmd, "c1", now)).toBeNull();
  });
});

describe("what the server keeps", () => {
  it("app list: packages and names only, no duplicates or junk", () => {
    expect(cleanTvApps([{ package: "com.a.b", label: "<x>B", banner: "data:..." }, { package: "nope" }, { package: "com.a.b" }])).toEqual([{ package: "com.a.b", label: "xB" }]);
    expect(cleanTvApps("x")).toEqual([]);
  });
  it("YouTube links: video ids and playlist ids from the usual link shapes", () => {
    expect(youtubeFrom("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30")).toEqual({ id: "dQw4w9WgXcQ", list: null });
    expect(youtubeFrom("youtu.be/dQw4w9WgXcQ")).toEqual({ id: "dQw4w9WgXcQ", list: null });
    expect(youtubeFrom("https://youtube.com/shorts/dQw4w9WgXcQ")).toEqual({ id: "dQw4w9WgXcQ", list: null });
    expect(youtubeFrom("https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVMdQw4w9WgXcQ")).toEqual({ id: "dQw4w9WgXcQ", list: "RDAMVMdQw4w9WgXcQ" });
    expect(youtubeFrom("https://notyoutube.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(youtubeFrom("https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ")).toBeNull();
  });
});
