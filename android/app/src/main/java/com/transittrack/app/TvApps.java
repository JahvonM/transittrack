package com.transittrack.app;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

// McSween TV's home screen: the apps on the TV (YouTube, Prime Video, music),
// with their TV banner or icon, and opening one. Only apps with a launcher
// entry, never this app itself.
final class TvApps {
    private TvApps() {}

    static final String EXTRA_HOME = "com.mcsweenstransport.tv.SHOW_HOME";

    static JSONArray list(Context c, boolean withPictures) {
        PackageManager pm = c.getPackageManager();
        Map<String, ResolveInfo> found = new LinkedHashMap<>();
        for (String category : new String[] { Intent.CATEGORY_LEANBACK_LAUNCHER, Intent.CATEGORY_LAUNCHER }) {
            Intent q = new Intent(Intent.ACTION_MAIN).addCategory(category);
            List<ResolveInfo> rows = new ArrayList<>();
            try { rows = pm.queryIntentActivities(q, 0); } catch (Exception ignored) { }
            for (ResolveInfo r : rows) {
                String pkg = r.activityInfo == null ? null : r.activityInfo.packageName;
                if (pkg == null || pkg.equals(c.getPackageName()) || found.containsKey(pkg)) continue;
                found.put(pkg, r);
            }
        }
        JSONArray out = new JSONArray();
        for (Map.Entry<String, ResolveInfo> e : found.entrySet()) {
            try {
                ApplicationInfo ai = pm.getApplicationInfo(e.getKey(), 0);
                JSONObject a = new JSONObject();
                a.put("package", e.getKey());
                a.put("label", String.valueOf(pm.getApplicationLabel(ai)));
                a.put("tv", pm.getLeanbackLaunchIntentForPackage(e.getKey()) != null);
                if (withPictures) {
                    Drawable banner = pm.getApplicationBanner(ai);
                    if (banner != null) a.put("banner", png(banner, 320, 180));
                    else a.put("icon", png(pm.getApplicationIcon(ai), 128, 128));
                }
                out.put(a);
            } catch (Exception ignored) { }
            if (out.length() >= 120) break;
        }
        return out;
    }

    static boolean open(Context c, String pkg) {
        if (pkg == null || !TvRemotePolicy.APP.matcher(pkg).matches()) return false;
        PackageManager pm = c.getPackageManager();
        Intent i = pm.getLeanbackLaunchIntentForPackage(pkg);
        if (i == null) i = pm.getLaunchIntentForPackage(pkg);
        if (i == null) return false;
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        try { c.startActivity(i); return true; } catch (Exception e) { return false; }
    }

    private static String png(Drawable d, int w, int h) {
        if (d == null) return null;
        Bitmap b;
        if (d instanceof BitmapDrawable && ((BitmapDrawable) d).getBitmap() != null) {
            b = Bitmap.createScaledBitmap(((BitmapDrawable) d).getBitmap(), w, h, true);
        } else {
            b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            Canvas cv = new Canvas(b);
            d.setBounds(0, 0, w, h);
            d.draw(cv);
        }
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.PNG, 100, buf);
        return "data:image/png;base64," + Base64.encodeToString(buf.toByteArray(), Base64.NO_WRAP);
    }
}
