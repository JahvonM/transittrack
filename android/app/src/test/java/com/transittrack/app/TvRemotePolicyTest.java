package com.transittrack.app;

import static org.junit.Assert.*;

import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28, manifest = Config.NONE)
public class TvRemotePolicyTest {
    private static JSONObject answer(String id, String name) throws Exception {
        JSONObject a = new JSONObject().put("blanked", false).put("next_remote_ms", 15000);
        if (id != null) a.put("command", new JSONObject().put("id", id).put("name", name).put("at", "2026-12-22T20:00:00Z"));
        else a.put("command", JSONObject.NULL);
        return a;
    }

    @Test public void onlyAFreshShowOnTvBringsTheAppForward() throws Exception {
        assertEquals("c1", TvRemotePolicy.frontCommand(answer("c1", "front"), ""));
        assertNull("already done", TvRemotePolicy.frontCommand(answer("c1", "front"), "c1"));
        assertNull("refresh is the page's job", TvRemotePolicy.frontCommand(answer("c2", "refresh"), ""));
        assertNull(TvRemotePolicy.frontCommand(answer(null, null), ""));
        assertNull(TvRemotePolicy.frontCommand(null, ""));
        assertEquals("c2", TvRemotePolicy.commandId(answer("c2", "refresh")));
        assertNull(TvRemotePolicy.commandId(answer(null, null)));
    }

    @Test public void carriesOutOpenAppAndHomeInTheBackground() throws Exception {
        JSONObject open = new JSONObject().put("command", new JSONObject().put("id", "c9").put("name", "open_app").put("app", "com.google.android.youtube.tv"));
        assertEquals("com.google.android.youtube.tv", TvRemotePolicy.backgroundCommand(open, "").optString("app"));
        assertNull(TvRemotePolicy.backgroundCommand(open, "c9"));
        JSONObject bad = new JSONObject().put("command", new JSONObject().put("id", "c10").put("name", "open_app").put("app", "not a package; rm"));
        assertNull(TvRemotePolicy.backgroundCommand(bad, ""));
        assertEquals("home", TvRemotePolicy.backgroundCommand(answer("c11", "home"), "").optString("name"));
        assertNull("refresh is the page's job", TvRemotePolicy.backgroundCommand(answer("c12", "refresh"), ""));
    }

    @Test public void waitsBetweenOneSecondAndAMinute() throws Exception {
        assertEquals(15000, TvRemotePolicy.nextWait(answer(null, null)));
        assertEquals(4000, TvRemotePolicy.nextWait(new JSONObject().put("next_remote_ms", 4000)));
        assertEquals(1000, TvRemotePolicy.nextWait(new JSONObject().put("next_remote_ms", 10)));
        assertEquals(1000, TvRemotePolicy.nextWait(new JSONObject().put("next_remote_ms", 1000)));
        assertEquals(60000, TvRemotePolicy.nextWait(new JSONObject().put("next_remote_ms", 999999)));
        assertEquals(TvRemotePolicy.DEFAULT_WAIT_MS, TvRemotePolicy.nextWait(null));
    }

    @Test public void onlyKeepsARealDisplayCredential() {
        assertTrue(TvRemotePolicy.validToken("a".repeat(64)));
        assertFalse(TvRemotePolicy.validToken("A".repeat(64)));
        assertFalse(TvRemotePolicy.validToken("abc"));
        assertFalse(TvRemotePolicy.validToken(null));
    }

    @Test public void showsOnlyKnownAirportBoards() throws Exception {
        JSONObject web = new JSONObject().put("command", new JSONObject().put("id", "w1").put("name", "web").put("board", "fr24"));
        assertEquals("fr24", TvRemotePolicy.backgroundCommand(web, "").optString("board"));
        JSONObject other = new JSONObject().put("command", new JSONObject().put("id", "w2").put("name", "web").put("board", "https://evil.example"));
        assertNull(TvRemotePolicy.backgroundCommand(other, ""));
        assertNull(TvBoards.url("https://evil.example"));
        assertTrue(TvBoards.sameSite("fr24", "https://data-live.flightradar24.com/zones"));
        assertFalse(TvBoards.sameSite("fr24", "https://www.flightaware.com/"));
        assertFalse(TvBoards.sameSite("fr24", "http://www.flightradar24.com/"));
        assertFalse(TvBoards.sameSite("fr24", "https://flightradar24.com.evil.example/"));
    }

    @Test public void keepsOnlyNewKnownRemoteButtonsInOrder() throws Exception {
        org.json.JSONArray rows = new org.json.JSONArray()
            .put(new JSONObject().put("n", 30).put("k", "next"))
            .put(new JSONObject().put("n", 10).put("k", "play_pause"))
            .put(new JSONObject().put("n", 20).put("k", "format_disk"))
            .put(new JSONObject().put("n", 5).put("k", "mute"));
        java.util.List<TvRemotePolicy.Key> keys = TvRemotePolicy.keys(new JSONObject().put("keys", rows), 5);
        assertEquals(2, keys.size());
        assertEquals("play_pause", keys.get(0).name);
        assertEquals("next", keys.get(1).name);
        assertEquals(0, TvRemotePolicy.keys(null, 0).size());
        assertEquals(0, TvRemotePolicy.keys(new JSONObject(), 0).size());
    }

    @Test public void readsTheAlertsFloatedOverOtherApps() throws Exception {
        assertFalse(TvRemotePolicy.overlayOn(null));
        assertFalse(TvRemotePolicy.overlayOn(new JSONObject()));
        assertTrue(TvRemotePolicy.overlayOn(new JSONObject().put("overlay", true)));
        org.json.JSONArray rows = new org.json.JSONArray()
            .put(new JSONObject().put("text", "Bus 3 is 20 min late").put("tone", "danger"))
            .put(new JSONObject().put("text", "   ").put("tone", "danger"))
            .put(new JSONObject().put("text", "x".repeat(200)).put("tone", "<b>"))
            .put(new JSONObject().put("text", "2 booking requests waiting").put("tone", "info"))
            .put(new JSONObject().put("text", "four").put("tone", "warning"))
            .put(new JSONObject().put("text", "five").put("tone", "warning"));
        java.util.List<TvRemotePolicy.Line> lines = TvRemotePolicy.overlayLines(new JSONObject().put("overlay", rows));
        assertEquals(4, lines.size());
        assertEquals("danger", lines.get(0).tone);
        assertEquals(80, lines.get(1).text.length());
        assertEquals("info", lines.get(1).tone);
        assertEquals(0, TvRemotePolicy.overlayLines(null).size());
    }
}
