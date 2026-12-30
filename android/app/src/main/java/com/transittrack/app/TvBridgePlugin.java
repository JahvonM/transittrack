package com.transittrack.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import java.util.Locale;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// McSween TV only (registered in MainActivity when BuildConfig.TV): the office
// screen page (src/lib/tvApp.js) hands over its credential so TvRemoteService
// can hear "Show on TV", and asks about the "Display over other apps" setting.
@CapacitorPlugin(name = "TvBridge")
public class TvBridgePlugin extends Plugin {
    // The TV's own voice for "Read alerts aloud" (the web view can't speak).
    private TextToSpeech tts;
    private boolean ttsReady;
    private String pending;

    private void sayNow(String text) {
        if (tts != null && ttsReady) tts.speak(text, TextToSpeech.QUEUE_ADD, null, "tt-" + System.nanoTime());
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) { call.reject("Nothing to say"); return; }
        if (text.length() > 300) text = text.substring(0, 300);
        final String say = text;
        JSObject r = new JSObject();
        if (tts == null) {
            pending = say;
            tts = new TextToSpeech(getContext(), status -> {
                ttsReady = status == TextToSpeech.SUCCESS;
                if (ttsReady) {
                    tts.setLanguage(Locale.US);
                    if (pending != null) { sayNow(pending); pending = null; }
                }
            });
            r.put("spoken", true);
        } else if (ttsReady) {
            sayNow(say);
            r.put("spoken", true);
        } else {
            pending = say;
            r.put("spoken", false);
        }
        call.resolve(r);
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) { tts.shutdown(); tts = null; }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void setDisplayToken(PluginCall call) {
        String token = call.getString("token", "");
        if (!token.isEmpty() && !TvRemotePolicy.validToken(token)) { call.reject("Not a display credential"); return; }
        TvRemoteService.saveToken(getContext(), token);
        TvRemoteService.start(getContext());
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("canComeToFront", Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(getContext()));
        r.put("version", BuildConfig.VERSION_NAME);
        call.resolve(r);
    }

    // The iPad's "TV home": the same as the Home button on the TV's remote.
    @PluginMethod
    public void goHome(PluginCall call) {
        boolean done = false;
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            done = true;
        } catch (Exception e) {
            done = getActivity().moveTaskToBack(true);
        }
        JSObject r = new JSObject();
        r.put("done", done);
        call.resolve(r);
    }

    // The home screen's app rows: name, package and picture of each app.
    @PluginMethod
    public void apps(PluginCall call) {
        final boolean pictures = call.getBoolean("pictures", true);
        new Thread(() -> {
            JSObject r = new JSObject();
            r.put("apps", TvApps.list(getContext(), pictures));
            call.resolve(r);
        }, "tv-apps").start();
    }

    @PluginMethod
    public void openApp(PluginCall call) {
        JSObject r = new JSObject();
        r.put("opened", TvApps.open(getActivity(), call.getString("package", "")));
        call.resolve(r);
    }

    // An airport board, full screen (one of the known ones; see TvBoards).
    @PluginMethod
    public void showBoard(PluginCall call) {
        JSObject r = new JSObject();
        r.put("opened", TvWebActivity.show(getActivity(), call.getString("board", "")));
        call.resolve(r);
    }

    // The TV's own settings (Wi-Fi, picture, sound, inputs).
    @PluginMethod
    public void openSettings(PluginCall call) {
        boolean opened = false;
        for (Intent i : new Intent[] { new Intent(Settings.ACTION_SETTINGS), new Intent("android.settings.SETTINGS") }) {
            try { getActivity().startActivity(i); opened = true; break; } catch (Exception ignored) { }
        }
        JSObject r = new JSObject();
        r.put("opened", opened);
        call.resolve(r);
    }

    // Home pressed (when this app is the TV's home screen) or asked for from
    // the iPad: the page shows the McSween home screen.
    void homePressed() {
        notifyListeners("home", new JSObject(), true);
    }

    @PluginMethod
    public void openFrontSetting(PluginCall call) {
        String pkg = getContext().getPackageName();
        Intent[] tries = {
            new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + pkg)),
            new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION),
            new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg)),
        };
        boolean opened = false;
        for (Intent i : tries) {
            // Tried directly: many TVs leave this screen out (ActivityNotFoundException).
            try { getActivity().startActivity(i); opened = true; break; } catch (Exception ignored) { }
        }
        JSObject r = new JSObject();
        r.put("opened", opened);
        call.resolve(r);
    }
}
