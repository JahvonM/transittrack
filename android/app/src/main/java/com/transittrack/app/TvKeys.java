package com.transittrack.app;

import android.content.Context;
import android.media.AudioManager;
import android.os.Build;
import android.view.KeyEvent;

// McSween TV only: presses a playback or volume button for the iPad remote,
// whatever app is showing (YouTube, Prime Video, music). They go through the
// TV's own media controls, so no special permission is needed. They can't move
// around another app's menus (that needs system access an app doesn't have).
final class TvKeys {
    private TvKeys() {}

    static boolean press(Context c, String key) {
        AudioManager am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        if (am == null || key == null) return false;
        try {
            switch (key) {
                case "play_pause": return media(am, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE);
                case "previous": return media(am, KeyEvent.KEYCODE_MEDIA_PREVIOUS);
                case "next": return media(am, KeyEvent.KEYCODE_MEDIA_NEXT);
                case "rewind": return media(am, KeyEvent.KEYCODE_MEDIA_REWIND);
                case "forward": return media(am, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD);
                case "volume_up": am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI); return true;
                case "volume_down": am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI); return true;
                case "mute":
                    if (Build.VERSION.SDK_INT < 23) return false;
                    am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_TOGGLE_MUTE, AudioManager.FLAG_SHOW_UI);
                    return true;
                default: return false;
            }
        } catch (Exception e) { return false; }
    }

    private static boolean media(AudioManager am, int code) {
        am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, code));
        am.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, code));
        return true;
    }
}
