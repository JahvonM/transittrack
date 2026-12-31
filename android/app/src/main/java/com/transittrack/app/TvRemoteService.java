package com.transittrack.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

// McSween TV only (declared in src/tv/AndroidManifest.xml): while the app is
// in the background, asks the server every ~4 s whether the iPad remote
// pressed "Show on TV" (officeDisplay 'remote', a small call with the
// screen's own credential) and, if so, brings the app back to the front.
// Coming to the front from the background needs "Display over other apps".
public class TvRemoteService extends Service {
    private static final String URL_REMOTE = "https://ghqpznxqngvhmkiwcauj.supabase.co/functions/v1/officeDisplay";
    private static final String APP_ID = "6a98b192be27b5f9635020ba";
    static final String PREFS = "mcsween_tv";
    static final String KEY_TOKEN = "display_token";
    private static final String KEY_LAST = "last_command";
    private static final String CHANNEL = "tv_remote";
    private static volatile boolean visible;
    private volatile boolean running;
    private Thread worker;

    static void setVisible(boolean v) { visible = v; }

    static void start(Context c) {
        if (!BuildConfig.TV) return;
        try { ContextCompat.startForegroundService(c, new Intent(c, TvRemoteService.class)); } catch (Exception ignored) { }
    }

    static void saveToken(Context c, String token) {
        SharedPreferences.Editor e = c.getSharedPreferences(PREFS, MODE_PRIVATE).edit();
        if (TvRemotePolicy.validToken(token)) e.putString(KEY_TOKEN, token); else e.remove(KEY_TOKEN);
        e.apply();
    }

    @Override public void onCreate() {
        super.onCreate();
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26 && nm != null)
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, getString(R.string.tv_remote_channel), NotificationManager.IMPORTANCE_MIN));
        Notification n = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.mipmap.ic_launcher).setContentTitle(getString(R.string.app_name))
            .setContentText(getString(R.string.tv_remote_running)).setOngoing(true).setPriority(NotificationCompat.PRIORITY_MIN).build();
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(7101, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(7101, n);
        } catch (Exception e) { stopSelf(); }
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (worker == null || !worker.isAlive()) {
            running = true;
            worker = new Thread(this::loop, "tv-remote");
            worker.start();
        }
        return START_STICKY;
    }

    @Override public void onDestroy() {
        running = false;
        if (worker != null) worker.interrupt();
        if (overlay != null) overlay.hide();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    // The alerts floated over other apps (YouTube): asked for every 30 s while
    // the iPad has them on and another app is showing; gone otherwise.
    private static final long OVERLAY_EVERY_MS = 30_000;
    private TvOverlay overlay;
    private long overlayAsked = 0;

    private void floatAlerts(String token, JSONObject answer, boolean showing) {
        if (overlay == null) overlay = new TvOverlay(this);
        if (!TvRemotePolicy.overlayOn(answer) || showing) { overlay.hide(); overlayAsked = 0; return; }
        long now = System.currentTimeMillis();
        if (now - overlayAsked < OVERLAY_EVERY_MS) return;
        overlayAsked = now;
        try { overlay.show(TvRemotePolicy.overlayLines(post(new JSONObject().put("action", "feed").put("display_token", token).put("overlay", true), URL_FEED))); }
        catch (Exception ignored) { /* keep what is showing; try again later */ }
    }

    private void loop() {
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        // After the screen was showing, the first check only notes the latest
        // command: a Show on TV pressed while it was already showing mustn't
        // pull it back once someone leaves.
        boolean baseline = true;
        while (running) {
            long wait = TvRemotePolicy.DEFAULT_WAIT_MS;
            String token = prefs.getString(KEY_TOKEN, "");
            // Playback and volume buttons are carried out whatever is showing
            // (the office screen, YouTube, music), so the check goes on in all cases.
            if (visible && TvRemotePolicy.validToken(token)) {
                try {
                    JSONObject answer = ask(token, prefs.getLong(KEY_LAST_KEY, 0));
                    doKeys(prefs, answer);
                    floatAlerts(token, answer, true);
                    wait = TvRemotePolicy.nextWait(answer);
                } catch (Unauthorized e) {
                    prefs.edit().remove(KEY_TOKEN).apply();
                } catch (Exception e) {
                    wait = TvRemotePolicy.ERROR_WAIT_MS;
                }
                baseline = true;
            } else if (visible) {
                baseline = true;
                wait = TvRemotePolicy.VISIBLE_WAIT_MS;
            } else if (TvRemotePolicy.validToken(token)) {
                try {
                    JSONObject answer = ask(token, prefs.getLong(KEY_LAST_KEY, 0));
                    doKeys(prefs, answer);
                    floatAlerts(token, answer, false);
                    wait = TvRemotePolicy.nextWait(answer);
                    String last = prefs.getString(KEY_LAST, "");
                    JSONObject cmd = TvRemotePolicy.backgroundCommand(answer, last);
                    String id = TvRemotePolicy.commandId(answer);
                    if (id != null && !id.equals(last)) prefs.edit().putString(KEY_LAST, id).apply();
                    if (cmd != null && !visible && !baseline) carryOut(cmd);
                    baseline = false;
                } catch (Unauthorized e) {
                    prefs.edit().remove(KEY_TOKEN).apply();
                } catch (Exception e) {
                    wait = TvRemotePolicy.ERROR_WAIT_MS;
                }
            }
            try { Thread.sleep(wait); } catch (InterruptedException e) { return; }
        }
    }

    // From the iPad while another app is showing: come back, show our home
    // screen, or open the app asked for (YouTube, Prime Video, music).
    private void carryOut(JSONObject cmd) {
        String name = cmd.optString("name");
        if ("open_app".equals(name)) { TvApps.open(this, cmd.optString("app")); return; }
        if ("web".equals(name)) { TvWebActivity.show(this, cmd.optString("board")); return; }
        if ("home".equals(name)) { bringToFront(true); return; }
        bringToFront(false);
    }

    // Buttons from the iPad's playback pad: this service asks every 4 seconds,
    // and every second for two minutes after a press (the server's hint).
    private static final String KEY_LAST_KEY = "last_key";

    private void doKeys(SharedPreferences prefs, JSONObject answer) {
        long after = prefs.getLong(KEY_LAST_KEY, 0);
        long top = after;
        for (TvRemotePolicy.Key k : TvRemotePolicy.keys(answer, after)) {
            TvKeys.press(this, k.name);
            top = Math.max(top, k.n);
        }
        if (top != after) prefs.edit().putLong(KEY_LAST_KEY, top).apply();
    }

    private void bringToFront() { bringToFront(false); }

    private void bringToFront(boolean home) {
        // Without "Display over other apps", Android doesn't let a background
        // app open itself; the start is simply ignored.
        if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(this)) return;
        Intent i = new Intent(this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (home) i.putExtra(TvApps.EXTRA_HOME, true);
        try { startActivity(i); } catch (Exception ignored) { }
    }

    static final class Unauthorized extends Exception { }

    private static JSONObject ask(String token, long afterKey) throws Exception {
        return post(new JSONObject().put("action", "remote").put("display_token", token).put("after_key", afterKey), URL_REMOTE);
    }

    private static final String URL_FEED = URL_REMOTE;

    private static JSONObject post(JSONObject json, String address) throws Exception {
        HttpsURLConnection c = (HttpsURLConnection) new URL(address).openConnection();
        try {
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod("POST");
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setDoOutput(true);
            c.setRequestProperty("X-App-Id", APP_ID);
            c.setRequestProperty("Content-Type", "application/json");
            byte[] body = json.toString().getBytes(StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(body.length);
            try (OutputStream out = c.getOutputStream()) { out.write(body); }
            int code = c.getResponseCode();
            if (code == 401) throw new Unauthorized();
            if (code != 200) throw new Exception("remote " + code);
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] chunk = new byte[1024];
                int n;
                while ((n = in.read(chunk)) > 0) { if (buf.size() + n > 16384) throw new Exception("too big"); buf.write(chunk, 0, n); }
                return new JSONObject(new String(buf.toByteArray(), StandardCharsets.UTF_8));
            }
        } finally { c.disconnect(); }
    }
}
