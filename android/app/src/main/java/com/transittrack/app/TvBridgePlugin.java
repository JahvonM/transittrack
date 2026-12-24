package com.transittrack.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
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
