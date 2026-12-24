package com.transittrack.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    // McSween Kiosk (the managed bus tablet), McSween Driver (the store app on
    // a driver's own phone), McSween Transport (the passenger store app) or
    // McSween TV (the office screen on an Android TV).
    // The store apps have none of the kiosk parts: no lock, no hidden settings
    // corner, no hotspot, no card reader; the passenger app no driver GPS either.
    static final boolean KIOSK = BuildConfig.KIOSK;
    private TabletScreenRecovery screenRecovery;
    private long cornerStarted;
    private int cornerTaps;
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // These are appended after auto-discovered plugins by BridgeActivity.load().
        // The guarded push plugin must replace the stock plugin before JS starts.
        if (KIOSK) {
            initialPlugins.add(TabletSupportPlugin.class);
            initialPlugins.add(UsbGpsPlugin.class);
        }
        if (BuildConfig.DRIVER) initialPlugins.add(DriverBackgroundPlugin.class);
        if (KIOSK) {
            initialPlugins.add(UsbNfcPlugin.class);
            initialPlugins.add(BoardingBluetoothPlugin.class);
            initialPlugins.add(SoundBoardingPlugin.class);
            initialPlugins.add(TabletHealthPlugin.class);
            initialPlugins.add(TabletRecoveryPlugin.class);
            initialPlugins.add(TabletNetworkPlugin.class);
            initialPlugins.add(TabletControlPlugin.class);
        }
        if (BuildConfig.TV) initialPlugins.add(TvBridgePlugin.class);
        initialPlugins.add(SafePushNotificationsPlugin.class);
        // The store apps on a phone stay upright, like the iPhone apps; tablets
        // turn freely (Android 16 ignores this on tablets anyway).
        if (!KIOSK && !BuildConfig.TV && getResources().getConfiguration().smallestScreenWidthDp < 600)
            setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        super.onCreate(savedInstanceState);
        if (BuildConfig.TV) { tvScreen(); TvRemoteService.start(this); return; }
        if (!KIOSK) return;
        KioskMode.reconcile(this);
        getOnBackPressedDispatcher().addCallback(this, new androidx.activity.OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                if (KioskMode.enabled(MainActivity.this) && !KioskMode.maintenance(MainActivity.this)) return;
                setEnabled(false);
                try { getOnBackPressedDispatcher().onBackPressed(); } finally { setEnabled(true); }
            }
        });
        keepTabletAwake();
        // Like FreeKiosk: no visible settings button. Tapping the top-right
        // corner 5 times quickly opens kiosk settings (behind the exit code).
        // The invisible tap area covers the corner the old gear button used.
        android.view.View corner = new android.view.View(this);
        corner.setContentDescription("Kiosk settings. Tap 5 times, then enter the exit code.");
        corner.setOnClickListener(v -> {
            long now = android.os.SystemClock.elapsedRealtime();
            if (now - cornerStarted > 3000) { cornerStarted = now; cornerTaps = 0; }
            if (++cornerTaps >= 5) {
                cornerTaps = 0; cornerStarted = 0;
                startActivity(new android.content.Intent(this, KioskMaintenanceActivity.class));
            }
        });
        int size = (int) (64 * getResources().getDisplayMetrics().density);
        addContentView(corner, new android.widget.FrameLayout.LayoutParams(size, size, android.view.Gravity.TOP | android.view.Gravity.RIGHT));
        getWindow().getDecorView().setOnSystemUiVisibilityChangeListener(visibility -> {
            if ((visibility & android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION)==0)
                getWindow().getDecorView().postDelayed(() -> KioskMode.immersive(this),300);
        });
        screenRecovery = new TabletScreenRecovery(this);
        if (getBridge() != null) getBridge().addWebViewListener(screenRecovery);
    }
    @Override public void onUserInteraction() {
        super.onUserInteraction();
        if (KIOSK) noteTabletInteraction();
    }
    void noteTabletInteraction() {
        if (getBridge() != null && getBridge().getPlugin("TabletControl") != null) {
            ((TabletControlPlugin) getBridge().getPlugin("TabletControl").getInstance()).noteInteraction();
        }
    }
    private void keepTabletAwake() {
        TabletDisplay.apply(this);
    }
    // McSween TV: the screen on the wall stays on and fills the whole TV.
    private void tvScreen() {
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        androidx.core.view.WindowInsetsControllerCompat c =
            androidx.core.view.WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.hide(androidx.core.view.WindowInsetsCompat.Type.systemBars());
        c.setSystemBarsBehavior(androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        // YouTube on the office screen starts by itself, with sound.
        try { if (getBridge() != null) getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false); } catch (Exception ignored) { }
    }
    // McSween TV: Home on the TV's remote (when this is the home screen) or
    // "TV home" from the iPad shows the McSween home screen.
    @Override protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        if (BuildConfig.TV && wantsHome(intent)) showTvHome();
    }
    private static boolean wantsHome(android.content.Intent i) {
        return i != null && (i.getBooleanExtra(TvApps.EXTRA_HOME, false)
            || (android.content.Intent.ACTION_MAIN.equals(i.getAction()) && i.hasCategory(android.content.Intent.CATEGORY_HOME)));
    }
    private void showTvHome() {
        try {
            if (getBridge() != null && getBridge().getPlugin("TvBridge") != null) {
                ((TvBridgePlugin) getBridge().getPlugin("TvBridge").getInstance()).homePressed();
            }
        } catch (Exception ignored) { }
    }

    @Override public void onResume() {
        super.onResume();
        if (KIOSK) {
            keepTabletAwake();
            KioskWatchdogService.lastVisible = android.os.SystemClock.elapsedRealtime();
            KioskMode.resume(this);
            TabletHotspotStartupService.start(this);
            final android.content.Context app = getApplicationContext();
            new Thread(() -> BusHotspot.ensure(app), "bus-hotspot").start();
        }
        if (BuildConfig.TV) { TvRemoteService.setVisible(true); tvScreen(); }
        DriverLocationService.setVisible(true);
        if (screenRecovery != null) screenRecovery.resumed();
    }
    @Override public void onPause() {
        TvRemoteService.setVisible(false);
        DriverLocationService.setVisible(false);
        if (screenRecovery != null) screenRecovery.paused();
        super.onPause();
    }
    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (KIOSK && hasFocus) { keepTabletAwake(); KioskMode.resume(this); }
    }
}
