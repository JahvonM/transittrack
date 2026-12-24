package com.transittrack.app;

import org.json.JSONObject;

// McSween TV: what to do with the officeDisplay 'remote' answer. Pure, so it
// has its own unit test (TvRemotePolicyTest).
final class TvRemotePolicy {
    private TvRemotePolicy() {}

    static final long DEFAULT_WAIT_MS = 5_000;
    /** While the office screen is showing, the page itself hears the iPad: no calls. */
    static final long VISIBLE_WAIT_MS = 2_000;
    static final long ERROR_WAIT_MS = 30_000;

    /** A valid display credential: 64 hex characters, as the page stores it. */
    static boolean validToken(String token) {
        return token != null && token.matches("[a-f0-9]{64}");
    }

    /** The id of a "front" command that hasn't been carried out yet, or null. */
    static String frontCommand(JSONObject answer, String lastId) {
        if (answer == null) return null;
        JSONObject c = answer.optJSONObject("command");
        if (c == null) return null;
        String id = c.optString("id", "");
        if (id.isEmpty() || id.length() > 64 || id.equals(lastId)) return null;
        return "front".equals(c.optString("name")) ? id : null;
    }

    /** Any new command id (so a later "front" isn't confused with an old refresh). */
    static String commandId(JSONObject answer) {
        JSONObject c = answer == null ? null : answer.optJSONObject("command");
        String id = c == null ? "" : c.optString("id", "");
        return id.isEmpty() || id.length() > 64 ? null : id;
    }

    /** How long to wait before asking again: the server's hint, kept between 3 s and 60 s. */
    static long nextWait(JSONObject answer) {
        long ms = answer == null ? DEFAULT_WAIT_MS : answer.optLong("next_remote_ms", DEFAULT_WAIT_MS);
        return Math.max(3_000, Math.min(60_000, ms));
    }
}
