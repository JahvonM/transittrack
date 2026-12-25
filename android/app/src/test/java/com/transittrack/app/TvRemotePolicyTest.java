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

    @Test public void waitsBetweenThreeSecondsAndAMinute() throws Exception {
        assertEquals(15000, TvRemotePolicy.nextWait(answer(null, null)));
        assertEquals(4000, TvRemotePolicy.nextWait(new JSONObject().put("next_remote_ms", 4000)));
        assertEquals(3000, TvRemotePolicy.nextWait(new JSONObject().put("next_remote_ms", 10)));
        assertEquals(60000, TvRemotePolicy.nextWait(new JSONObject().put("next_remote_ms", 999999)));
        assertEquals(TvRemotePolicy.DEFAULT_WAIT_MS, TvRemotePolicy.nextWait(null));
    }

    @Test public void onlyKeepsARealDisplayCredential() {
        assertTrue(TvRemotePolicy.validToken("a".repeat(64)));
        assertFalse(TvRemotePolicy.validToken("A".repeat(64)));
        assertFalse(TvRemotePolicy.validToken("abc"));
        assertFalse(TvRemotePolicy.validToken(null));
    }
}
