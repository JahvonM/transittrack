package com.transittrack.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

// McSween TV only (declared in src/tv/AndroidManifest.xml): shows one of the
// airport boards (TvBoards) full screen when the iPad remote asks, in this
// app's own web view. The boards' sites refuse to be shown inside another
// page, so the office screen can't frame them; this loads them on their own.
// Back (on the TV remote) closes it and returns to what was showing. It
// closes by itself after two hours, and reloads every two minutes.
public class TvWebActivity extends Activity {
    static final String EXTRA_BOARD = "com.mcsweenstransport.tv.BOARD";
    private static final long CLOSE_AFTER_MS = 2 * 60 * 60_000L;
    private static final long RELOAD_MS = 2 * 60_000L;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private WebView web;
    private String board;

    /** Opens the board; false if it isn't one we know, or the app may not open itself from the background. */
    static boolean show(Context c, String board) {
        if (!TvBoards.valid(board)) return false;
        if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(c)) return false;
        Intent i = new Intent(c, TvWebActivity.class).putExtra(EXTRA_BOARD, board)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        try { c.startActivity(i); return true; } catch (Exception e) { return false; }
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return !TvBoards.sameSite(board, r.getUrl() == null ? null : r.getUrl().toString());
            }
            @Override public void onPageStarted(WebView v, String url, Bitmap icon) { super.onPageStarted(v, url, icon); }
        });
        setContentView(web);
        load(getIntent());
        handler.postDelayed(this::finish, CLOSE_AFTER_MS);
        handler.postDelayed(reload, RELOAD_MS);
    }

    private final Runnable reload = new Runnable() {
        @Override public void run() {
            if (web != null) web.reload();
            handler.postDelayed(this, RELOAD_MS);
        }
    };

    private void load(Intent intent) {
        board = intent == null ? null : intent.getStringExtra(EXTRA_BOARD);
        String url = TvBoards.url(board);
        if (url == null) { finish(); return; }
        web.loadUrl(url);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        load(intent);
    }

    @Override public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) { finish(); return true; }
        return super.onKeyDown(keyCode, event);
    }

    @Override protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (web != null) { web.stopLoading(); web.destroy(); web = null; }
        super.onDestroy();
    }
}
