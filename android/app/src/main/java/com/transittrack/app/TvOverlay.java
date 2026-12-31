package com.transittrack.app;

import android.content.Context;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.List;

// McSween TV only: a small panel in the top-right corner of the TV, over
// whatever app is showing (YouTube), with the office's alerts: late buses,
// buses out, bookings waiting. The iPad turns it on for a few hours. It is
// never touched or focused, so the TV remote keeps working the other app.
// Needs "Display over other apps", which the app already asks for.
final class TvOverlay {
    private final Context context;
    private final Handler main = new Handler(Looper.getMainLooper());
    private LinearLayout panel;

    TvOverlay(Context context) { this.context = context.getApplicationContext(); }

    /** Shows these lines (a tone each: danger, warning or other); an empty list takes the panel down. */
    void show(final List<TvRemotePolicy.Line> lines) {
        main.post(() -> {
            if (lines == null || lines.isEmpty() || !allowed()) { remove(); return; }
            try {
                if (panel == null) create();
                panel.removeAllViews();
                for (TvRemotePolicy.Line l : lines) {
                    TextView t = new TextView(context);
                    t.setText(l.text);
                    t.setTextSize(20);
                    t.setTextColor(Color.WHITE);
                    t.setPadding(0, 6, 0, 6);
                    t.setCompoundDrawablePadding(12);
                    t.setBackground(null);
                    GradientDrawable dot = new GradientDrawable();
                    dot.setShape(GradientDrawable.OVAL);
                    dot.setSize(20, 20);
                    dot.setColor("danger".equals(l.tone) ? 0xFFEF4444 : "warning".equals(l.tone) ? 0xFFF59E0B : 0xFF60A5FA);
                    t.setCompoundDrawablesWithIntrinsicBounds(dot, null, null, null);
                    panel.addView(t);
                }
            } catch (Exception ignored) { remove(); }
        });
    }

    void hide() { main.post(this::remove); }

    private boolean allowed() { return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(context); }

    private void create() {
        WindowManager wm = (WindowManager) context.getSystemService(Context.WINDOW_SERVICE);
        panel = new LinearLayout(context);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(28, 18, 28, 18);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xDD0B1220);
        bg.setCornerRadius(24);
        panel.setBackground(bg);
        int type = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT, type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN, PixelFormat.TRANSLUCENT);
        p.gravity = Gravity.TOP | Gravity.END;
        p.x = 48;
        p.y = 40;
        wm.addView(panel, p);
    }

    private void remove() {
        if (panel == null) return;
        try { ((WindowManager) context.getSystemService(Context.WINDOW_SERVICE)).removeView(panel); } catch (Exception ignored) { }
        panel = null;
    }
}
