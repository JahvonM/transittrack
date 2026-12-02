package com.transittrack.app;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import java.util.UUID;

// Sound boarding (trial) on a boarding tablet or phone. Off until switched on
// in the boarding settings (per device). While on, and only while the boarding
// screen is open and in front, it listens for passenger phones and sends each
// heard code to the page as "boardingCode", exactly like BoardingBluetoothPlugin,
// so the page checks it with the server and asks Boarding or Exiting.
@CapacitorPlugin(name = "SoundBoarding", permissions = @Permission(
    alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }))
public class SoundBoardingPlugin extends Plugin {
    private SharedPreferences prefs;
    private SoundBoardingListener listener;
    private boolean enabled, ready, foreground = true, destroyed;
    private String status = "Off", source = "auto";
    private long levelAt;

    @Override public void load() {
        prefs = getContext().getSharedPreferences("transittrack_sound_boarding", Context.MODE_PRIVATE);
        enabled = prefs.getBoolean("enabled", false);
        source = prefs.getString("source", "auto");
        if (!SoundBoardingListener.knownSource(source)) source = "auto";
        listener = new SoundBoardingListener(getContext(), new SoundBoardingListener.Sink() {
            @Override public void status(String message) { getActivity().runOnUiThread(() -> report(message)); }
            @Override public void code(String code) {
                getActivity().runOnUiThread(() -> {
                    if (destroyed || !enabled || !ready || !foreground) return;
                    if (getActivity() instanceof MainActivity) ((MainActivity) getActivity()).noteTabletInteraction();
                    JSObject event = new JSObject();
                    event.put("id", "snd-native-" + UUID.randomUUID()); event.put("code", code);
                    event.put("at", System.currentTimeMillis());
                    notifyListeners("boardingCode", event);
                });
            }
            // About five times a second while listening, for the hearing bars in the settings.
            @Override public void level(int allDb, int highDb) {
                long now = System.currentTimeMillis();
                if (destroyed || now - levelAt < 150) return;
                levelAt = now;
                JSObject event = new JSObject();
                event.put("all", allDb); event.put("high", highDb); event.put("at", now);
                notifyListeners("receiverLevel", event);
            }
        });
    }

    private boolean permitted() { return getPermissionState("microphone") == PermissionState.GRANTED; }

    private void report(String message) {
        if (destroyed) return;
        status = message;
        notifyListeners("receiverState", state());
    }

    JSObject state() {
        JSObject out = new JSObject();
        out.put("available", SoundBoardingDecoder.load());
        out.put("enabled", enabled);
        out.put("ready", ready && foreground);
        out.put("listening", listener.listening());
        out.put("status", status);
        out.put("permissionGranted", permitted());
        out.put("source", source);
        out.put("unprocessedSupported", SoundBoardingListener.unprocessedSupported(getContext()));
        return out;
    }

    private void update() {
        if (destroyed) return;
        if (!enabled || !ready || !foreground || !permitted()) {
            listener.stop();
            report(!enabled ? "Off" : !permitted() ? "Microphone permission is required"
                : !foreground ? "Paused while app is in background" : "Waiting for boarding screen");
            return;
        }
        if (!listener.listening()) { report("Starting the microphone"); listener.start(source); }
    }

    @PluginMethod public void getState(PluginCall call) { call.resolve(state()); }

    @PluginMethod public void setReady(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            ready = Boolean.TRUE.equals(call.getBoolean("ready", false));
            update(); call.resolve(state());
        });
    }

    @PluginMethod public void setEnabled(PluginCall call) {
        if (Boolean.TRUE.equals(call.getBoolean("enabled", false)) && !permitted()) {
            requestPermissionForAlias("microphone", call, "permissionResult");
            return;
        }
        applyEnabled(call);
    }

    @PermissionCallback private void permissionResult(PluginCall call) {
        if (!permitted()) { call.reject("Microphone permission was denied. Passengers can still use cards, QR or Bluetooth."); return; }
        applyEnabled(call);
    }

    private void applyEnabled(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (destroyed) { call.reject("Tablet screen was closed."); return; }
            enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
            prefs.edit().putBoolean("enabled", enabled).apply();
            update(); call.resolve(state());
        });
    }

    // Which microphone source to listen with (SoundBoardingListener.SOURCES).
    @PluginMethod public void setSource(PluginCall call) {
        String next = call.getString("source", "auto");
        if (!SoundBoardingListener.knownSource(next)) { call.reject("Unknown microphone choice."); return; }
        getActivity().runOnUiThread(() -> {
            if (destroyed) { call.reject("Tablet screen was closed."); return; }
            source = next;
            prefs.edit().putString("source", source).apply();
            listener.stop(); update(); call.resolve(state());
        });
    }

    @PluginMethod public void retry(PluginCall call) {
        getActivity().runOnUiThread(() -> { listener.stop(); update(); call.resolve(state()); });
    }

    @Override protected void handleOnPause() { foreground = false; update(); }
    @Override protected void handleOnResume() { foreground = true; update(); }
    @Override protected void handleOnDestroy() { destroyed = true; ready = false; listener.stop(); }
}
