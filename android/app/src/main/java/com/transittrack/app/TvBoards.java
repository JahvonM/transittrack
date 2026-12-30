package com.transittrack.app;

// The airport boards the iPad remote can put on the TV, full screen. The app
// holds the addresses itself (the iPad only sends the id), so nothing else can
// be opened this way. The same list as src/lib/liveBoards.js.
final class TvBoards {
    private TvBoards() {}

    static String url(String id) {
        if (id == null) return null;
        switch (id) {
            case "fr24": return "https://www.flightradar24.com/data/airports/gnd";
            case "flightaware": return "https://www.flightaware.com/live/airport/TGPY";
            case "flightstats-arr": return "https://www.flightstats.com/v2/flight-tracker/arrivals/GND";
            case "flightstats-dep": return "https://www.flightstats.com/v2/flight-tracker/departures/GND";
            default: return null;
        }
    }

    static boolean valid(String id) { return url(id) != null; }

    /** Pages of the board's own site only: a link on the page can't take the TV elsewhere. */
    static boolean sameSite(String id, String address) {
        String base = url(id);
        if (base == null || address == null || !address.startsWith("https://")) return false;
        String want = registrable(hostOf(base)), got = registrable(hostOf(address));
        return want != null && want.equals(got);
    }

    private static String hostOf(String address) {
        try { return new java.net.URI(address).getHost(); } catch (Exception e) { return null; }
    }

    // flightradar24.com from www.flightradar24.com or data-live.flightradar24.com.
    private static String registrable(String host) {
        if (host == null) return null;
        String[] parts = host.toLowerCase(java.util.Locale.ROOT).split("\\.");
        return parts.length < 2 ? null : parts[parts.length - 2] + "." + parts[parts.length - 1];
    }
}
