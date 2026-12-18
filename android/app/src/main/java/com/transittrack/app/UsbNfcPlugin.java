package com.transittrack.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.os.Build;
import android.nfc.NfcAdapter;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "UsbNfc")
public class UsbNfcPlugin extends Plugin {
    static final String PREFS = "transittrack_usb_nfc";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final TapReceipt receipt = new TapReceipt();
    private SharedPreferences preferences;
    private UsbNfcReader reader;
    private BuiltInNfcReader builtInReader;
    private NfcAdapter builtInAdapter;
    private String readerType = "usb";
    private volatile boolean enabled, ready, foreground = true;
    private volatile String status = "Off", delivery = "No tap yet";
    private volatile long lastTapAt;
    private final BroadcastReceiver nfcStateChanged = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (!NfcAdapter.ACTION_ADAPTER_STATE_CHANGED.equals(intent.getAction())) return;
            getActivity().runOnUiThread(() -> { stopReader(); startReader(); });
        }
    };
    /** A USB card reader that appears after boarding chose the built-in one (plugged in
     *  later, or slow to wake at start-up) takes over, so ACR122U tablets that also have
     *  phone NFC never stay on the wrong reader. */
    private final BroadcastReceiver usbAttached = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (!android.hardware.usb.UsbManager.ACTION_USB_DEVICE_ATTACHED.equals(intent.getAction())) return;
            android.hardware.usb.UsbDevice device = intent.getParcelableExtra(android.hardware.usb.UsbManager.EXTRA_DEVICE);
            if (device == null || device.getVendorId() != UsbNfcReader.ACS_VENDOR) return;
            getActivity().runOnUiThread(() -> { if (reader == null) { stopReader(); startReader(); } });
        }
    };
    private final BroadcastReceiver permissionResult = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            UsbAutoAcceptService.clearPending(context, "nfc");
            UsbPromptWindow.close(context);
            if (!intent.getBooleanExtra(android.hardware.usb.UsbManager.EXTRA_PERMISSION_GRANTED, false)) {
                // Like the Helper: a cancelled or closed popup is asked again a minute
                // later. It never switches the reader off (Android also reports a popup
                // that closed by itself, e.g. when the screen changed, as refused).
                report("USB access not allowed yet - asking again in a minute");
            } else if (reader != null) reader.reconnect();
        }
    };

    /** The reader is on unless someone switched it off in the boarding settings, like the
     *  Helper. It only reads while the boarding screen is open, so driver tablets are
     *  unaffected. While the old Helper app is still installed it stays off unless switched
     *  on, so the two apps never fight over the reader. */
    static boolean readerEnabled(Context context) {
        SharedPreferences p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (p.contains("enabled")) return p.getBoolean("enabled", false);
        return !helperInstalled(context);
    }
    static final String OLD_HELPER = "com.transittrack.kioskhelper";
    static boolean helperInstalled(Context context) {
        try { context.getPackageManager().getPackageInfo(OLD_HELPER, 0); return true; }
        catch (android.content.pm.PackageManager.NameNotFoundException e) { return false; }
    }

    @Override public void load() {
        preferences = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        enabled = readerEnabled(getContext());
        builtInAdapter = NfcAdapter.getDefaultAdapter(getContext());
        readerType = builtInAdapter != null && !usbReaderAttached() ? "built-in" : "usb";
        IntentFilter filter = new IntentFilter(UsbNfcReader.ACTION_PERMISSION);
        if (Build.VERSION.SDK_INT >= 33) getContext().registerReceiver(permissionResult, filter, Context.RECEIVER_NOT_EXPORTED);
        else getContext().registerReceiver(permissionResult, filter);
        // NFC on/off comes from the NFC service's own process, not the system one, so a
        // not-exported receiver never hears it (like Bluetooth in BoardingBluetoothPlugin).
        // Both actions are protected: only Android itself can send them.
        IntentFilter nfcFilter = new IntentFilter(NfcAdapter.ACTION_ADAPTER_STATE_CHANGED);
        if (Build.VERSION.SDK_INT >= 33) getContext().registerReceiver(nfcStateChanged, nfcFilter, Context.RECEIVER_EXPORTED);
        else getContext().registerReceiver(nfcStateChanged, nfcFilter);
        if (builtInAdapter != null) {
            IntentFilter usbFilter = new IntentFilter(android.hardware.usb.UsbManager.ACTION_USB_DEVICE_ATTACHED);
            if (Build.VERSION.SDK_INT >= 33) getContext().registerReceiver(usbAttached, usbFilter, Context.RECEIVER_EXPORTED);
            else getContext().registerReceiver(usbAttached, usbFilter);
        }
        // Wait for the boarding screen to announce readiness before claiming USB.
    }
    JSObject state() {
        JSObject out = new JSObject();
        out.put("available", true); out.put("enabled", enabled); out.put("ready", ready);
        out.put("status", status); out.put("delivery", delivery); out.put("lastTapAt", lastTapAt);
        out.put("autoAcceptEnabled", UsbAutoAcceptService.isEnabled(getContext()));
        out.put("readerType", readerType);
        return out;
    }
    private void report(String message) {
        status = message;
        TabletDiagnostics.record("reader", message.equals("Connected") ? "READER_CONNECTED"
            : message.equals("Not plugged in") ? "READER_DISCONNECTED"
            : message.startsWith("USB permission denied") ? "USB_PERMISSION_DENIED" : "READER_STATUS_CHANGED");
        notifyListeners("readerState", state());
    }
    private void startReader() {
        if (!enabled || !foreground || !ready || reader != null) return;
        if (builtInReader != null) { report("Built-in NFC ready"); return; }
        // Preserve ACR122U installations on tablets that also have phone NFC.
        if (builtInAdapter != null && !usbReaderAttached()) {
            readerType = "built-in";
            if (!builtInAdapter.isEnabled()) { report("Built-in NFC is off - enable NFC in Android settings"); return; }
            builtInReader = new BuiltInNfcReader(getActivity(), builtInAdapter, receipt, readerListener());
            builtInReader.start();
            return;
        }
        readerType = "usb";
        UsbAutoAcceptService.ensureEnabled(getContext());
        report("Looking for USB reader");
        UsbNfcReader next = new UsbNfcReader(getContext(), receipt, readerListener());
        reader = next; worker.execute(next);
    }
    private boolean usbReaderAttached() {
        android.hardware.usb.UsbManager usb = (android.hardware.usb.UsbManager) getContext().getSystemService(Context.USB_SERVICE);
        if (usb != null) for (android.hardware.usb.UsbDevice device : usb.getDeviceList().values()) {
            if (device.getVendorId() == UsbNfcReader.ACS_VENDOR) return true;
        }
        return false;
    }
    private UsbNfcReader.Listener readerListener() {
        return new UsbNfcReader.Listener() {
            @Override public boolean isReady() { return ready && enabled && foreground; }
            @Override public void onTap(String uid, String tapId, long at) {
                if (!isReady()) return;
                if (getActivity() instanceof MainActivity) ((MainActivity) getActivity()).noteTabletInteraction();
                lastTapAt = at;
                JSObject tap = new JSObject();
                tap.put("uid", uid); tap.put("tapId", tapId); tap.put("at", at);
                notifyListeners("card", tap);
            }
            @Override public void onStatus(String message) { if (enabled && foreground) report(message); }
            @Override public void onDelivery(String message) {
                if (!enabled || !foreground) return;
                delivery = message;
                TabletDiagnostics.record("reader", message.startsWith("Card recognized") ? "TAP_ACCEPTED"
                    : message.startsWith("Card rejected") ? "TAP_REJECTED"
                    : message.startsWith("Retrying") ? "TAP_RETRY"
                    : message.startsWith("App did not") ? "TAP_UNCONFIRMED" : "TAP_PENDING");
                notifyListeners("readerState", state());
            }
        };
    }
    private void stopReader() {
        if (builtInReader != null) { builtInReader.stop(); builtInReader = null; }
        if (reader != null) { reader.stop(); reader = null; }
        receipt.cancel();
    }
    @PluginMethod public void getState(PluginCall call) { call.resolve(state()); }
    @PluginMethod public void setReady(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            ready = Boolean.TRUE.equals(call.getBoolean("ready", false));
            if (ready) startReader();
            else {
                // Keep integrated polling alive across the result screen. Android
                // then waits for physical card removal before delivering another tap.
                if (builtInReader == null) stopReader();
                if (enabled) report("Waiting for boarding screen");
            }
            call.resolve(state());
        });
    }
    @PluginMethod public void setEnabled(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
            preferences.edit().putBoolean("enabled", enabled).apply();
            if (enabled) { startReader(); if (!ready) report("Waiting for boarding screen"); }
            else { stopReader(); UsbAutoAcceptService.clearPending(getContext(), "nfc"); report("Off"); }
            call.resolve(state());
        });
    }
    @PluginMethod public void acknowledge(PluginCall call) {
        String id = call.getString("tapId");
        Boolean accepted = call.getBoolean("accepted");
        if (id == null || accepted == null) { call.reject("A tap ID and result are required."); return; }
        JSObject result = new JSObject();
        result.put("acknowledged", receipt.acknowledge(id, accepted, System.currentTimeMillis()));
        call.resolve(result);
    }
    @PluginMethod public void rescan(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (builtInReader != null) { stopReader(); startReader(); }
            else if (reader != null) reader.reconnect(); else startReader();
            call.resolve(state());
        });
    }
    @Override protected void handleOnPause() {
        foreground = false; stopReader();
        if (enabled) report("Paused while app is in background");
    }
    @Override protected void handleOnResume() {
        foreground = true; startReader();
        notifyListeners("readerState", state());
    }
    @Override protected void handleOnDestroy() {
        foreground = false; ready = false; stopReader(); worker.shutdownNow();
        try { getContext().unregisterReceiver(permissionResult); } catch (IllegalArgumentException ignored) { }
        try { getContext().unregisterReceiver(nfcStateChanged); } catch (IllegalArgumentException ignored) { }
        try { getContext().unregisterReceiver(usbAttached); } catch (IllegalArgumentException ignored) { }
    }
}
