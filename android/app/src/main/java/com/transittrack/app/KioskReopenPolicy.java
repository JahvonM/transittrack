package com.transittrack.app;

/**
 * How the bus tablet app comes back after an update or a restart
 * (KioskBootReceiver). A locked kiosk tablet (device owner) reopens itself as
 * before. An unlocked one used to stay closed after a remote update, so the
 * bus stopped reporting until someone opened the app by hand.
 *
 * Android 10 and later only let an app open itself from the background when
 * "Display over other apps" is allowed, so without it the tablet shows a
 * full-screen "Open McSween Kiosk" notice instead (it opens the app on a
 * sleeping screen, and is a tap away on a lit one).
 */
final class KioskReopenPolicy {
    static final String KIOSK = "kiosk";
    static final String OPEN = "open";
    static final String NOTIFY = "notify";

    private KioskReopenPolicy() { }

    static String how(int sdk, boolean lockedKiosk, boolean canDrawOverlays) {
        if (lockedKiosk) return KIOSK;
        if (sdk < 29 || canDrawOverlays) return OPEN;
        return NOTIFY;
    }
}
