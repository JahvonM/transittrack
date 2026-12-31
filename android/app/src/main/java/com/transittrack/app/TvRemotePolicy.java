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

    static final java.util.regex.Pattern APP = java.util.regex.Pattern.compile("^[a-zA-Z][a-zA-Z0-9_]*(\\.[a-zA-Z0-9_]+)+$");

    /**
     * A command the app carries out itself while in the background: "front"
     * (come back), "home" (our home screen) or "open_app" (another app on the
     * TV, by package). Null if there's none, it was done, or it's malformed.
     */
    static JSONObject backgroundCommand(JSONObject answer, String lastId) {
        if (answer == null) return null;
        JSONObject c = answer.optJSONObject("command");
        if (c == null) return null;
        String id = c.optString("id", "");
        if (id.isEmpty() || id.length() > 64 || id.equals(lastId)) return null;
        String name = c.optString("name");
        if ("front".equals(name) || "home".equals(name)) return c;
        if ("web".equals(name) && TvBoards.valid(c.optString("board", ""))) return c;
        if ("open_app".equals(name) && APP.matcher(c.optString("app", "")).matches() && c.optString("app").length() <= 120) return c;
        return null;
    }

    /** One line of the alerts floated over another app, with its tone (danger, warning, info). */
    static final class Line {
        final String text;
        final String tone;
        Line(String text, String tone) { this.text = text; this.tone = tone; }
    }

    /** Whether the iPad turned the alerts-over-other-apps panel on. */
    static boolean overlayOn(JSONObject answer) { return answer != null && answer.optBoolean("overlay", false); }

    /** Up to 4 short lines from the "overlay" answer; anything else is dropped. */
    static java.util.List<Line> overlayLines(JSONObject answer) {
        java.util.List<Line> out = new java.util.ArrayList<>();
        org.json.JSONArray rows = answer == null ? null : answer.optJSONArray("overlay");
        if (rows == null) return out;
        for (int i = 0; i < rows.length() && out.size() < 4; i++) {
            JSONObject row = rows.optJSONObject(i);
            if (row == null) continue;
            String text = row.optString("text", "").trim();
            if (text.isEmpty()) continue;
            if (text.length() > 80) text = text.substring(0, 80);
            String tone = row.optString("tone", "info");
            out.add(new Line(text, "danger".equals(tone) || "warning".equals(tone) ? tone : "info"));
        }
        return out;
    }

    /** Any new command id (so a later "front" isn't confused with an old refresh). */
    static String commandId(JSONObject answer) {
        JSONObject c = answer == null ? null : answer.optJSONObject("command");
        String id = c == null ? "" : c.optString("id", "");
        return id.isEmpty() || id.length() > 64 ? null : id;
    }

    /** How long to wait before asking again: the server's hint, kept between 1 s and 60 s (1 s while the iPad's playback pad is in use). */
    static long nextWait(JSONObject answer) {
        long ms = answer == null ? DEFAULT_WAIT_MS : answer.optLong("next_remote_ms", DEFAULT_WAIT_MS);
        return Math.max(1_000, Math.min(60_000, ms));
    }

    static final java.util.List<String> KEY_NAMES = java.util.Arrays.asList(
        "play_pause", "previous", "next", "rewind", "forward", "volume_up", "volume_down", "mute");

    /** One playback or volume button pressed on the iPad: its number (they only go up) and name. */
    static final class Key {
        final long n;
        final String name;
        Key(long n, String name) { this.n = n; this.name = name; }
    }

    /**
     * The buttons the iPad pressed that this app hasn't carried out (a number
     * above `after`), oldest first, only the known names, at most 12.
     */
    static java.util.List<Key> keys(JSONObject answer, long after) {
        java.util.List<Key> out = new java.util.ArrayList<>();
        org.json.JSONArray rows = answer == null ? null : answer.optJSONArray("keys");
        if (rows == null) return out;
        for (int i = 0; i < rows.length() && out.size() < 12; i++) {
            JSONObject row = rows.optJSONObject(i);
            if (row == null) continue;
            long n = row.optLong("n", 0);
            String name = row.optString("k", "");
            if (n > after && KEY_NAMES.contains(name)) out.add(new Key(n, name));
        }
        java.util.Collections.sort(out, (a, b) -> Long.compare(a.n, b.n));
        return out;
    }
}
