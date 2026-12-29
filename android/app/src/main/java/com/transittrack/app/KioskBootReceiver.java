package com.transittrack.app;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.*;
import android.os.Build;
import android.provider.Settings;
/** Boot after user unlock, and same-package updates. Never accesses private data before unlock. */
public class KioskBootReceiver extends BroadcastReceiver {
    private static final String CHANNEL = "kiosk_reopen";
    private static final int NOTICE_ID = 4108;

    @Override public void onReceive(Context c, Intent intent) {
        if (intent == null || !(Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction()) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction()))) return;
        TabletHotspotStartupService.start(c);
        final Context app = c.getApplicationContext();
        new Thread(() -> BusHotspot.ensure(app, true), "bus-hotspot").start();
        KioskMode.reconcile(c);
        boolean locked = KioskMode.enabled(c) && KioskMode.owner(c);
        boolean overlay = Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c);
        String how = KioskReopenPolicy.how(Build.VERSION.SDK_INT, locked, overlay);
        if (KioskReopenPolicy.KIOSK.equals(how)) {
            try { if (!KioskMode.maintenance(c)) { KioskMode.configure(c); KioskWatchdogService.launch(c); } KioskWatchdogService.start(c); }
            catch (RuntimeException e) { KioskMode.prefs(c).edit().putString("last_error", "BOOT_REOPEN_FAILED").apply(); }
            return;
        }
        // Unlocked tablet: come back so the bus keeps reporting (it used to stay
        // closed after a remote update until someone opened it by hand).
        boolean updated = Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction());
        if (KioskReopenPolicy.OPEN.equals(how)) {
            try { KioskWatchdogService.launch(c); return; }
            catch (RuntimeException e) { KioskMode.prefs(c).edit().putString("last_error", "REOPEN_BLOCKED").apply(); }
        }
        notice(c, updated);
    }

    private static void notice(Context c, boolean updated) {
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "Reopen McSween Kiosk", NotificationManager.IMPORTANCE_HIGH);
                ch.setDescription("Brings the bus app back after an update or a restart.");
                nm.createNotificationChannel(ch);
            }
            Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent tap = PendingIntent.getActivity(c, NOTICE_ID, open, flags);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL) : new Notification.Builder(c);
            b.setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(updated ? "McSween Kiosk was updated" : "McSween Kiosk is ready")
                .setContentText("Tap to open it so the bus keeps reporting.")
                .setContentIntent(tap)
                .setFullScreenIntent(tap, true)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setAutoCancel(true)
                .setOngoing(true);
            if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_MAX);
            nm.notify(NOTICE_ID, b.build());
        } catch (RuntimeException e) {
            KioskMode.prefs(c).edit().putString("last_error", "REOPEN_NOTICE_FAILED").apply();
        }
    }
}
