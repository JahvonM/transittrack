package com.transittrack.app;

import android.annotation.SuppressLint;
import android.content.Context;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.SystemClock;

// Sound boarding (trial): listens on the microphone while the boarding screen
// is open and hands each heard boarding code to the sink, at most once per
// code every SoundBoardingProtocol.REPEAT_MS.
//
// 48 kHz, 16-bit mono, from the microphone source chosen in the boarding
// settings. "auto" is the UNPROCESSED source when the device supports it, else
// VOICE_RECOGNITION: both skip most of Android's noise suppression. On some
// phones VOICE_RECOGNITION still cuts everything above about 8 kHz, which
// removes the 15-19.5 kHz chirp (the audible chirp still gets through), so
// testers can pick another source and watch SoundLevelMeter's levels. Sound is
// decoded in memory and never stored or sent anywhere.
final class SoundBoardingListener {
    interface Sink {
        void status(String message);
        void code(String code);
        void level(int allDb, int highDb);
    }

    // The sources a tester can choose, in the boarding settings.
    static final String[] SOURCES = { "auto", "unprocessed", "camcorder", "voice_recognition", "mic" };

    static boolean knownSource(String source) {
        for (String s : SOURCES) if (s.equals(source)) return true;
        return false;
    }

    static String label(int source) {
        switch (source) {
            case MediaRecorder.AudioSource.UNPROCESSED: return "unfiltered microphone";
            case MediaRecorder.AudioSource.CAMCORDER: return "video microphone";
            case MediaRecorder.AudioSource.VOICE_RECOGNITION: return "speech microphone";
            default: return "standard microphone";
        }
    }

    private static int sourceId(String source) {
        switch (source) {
            case "unprocessed": return MediaRecorder.AudioSource.UNPROCESSED;
            case "camcorder": return MediaRecorder.AudioSource.CAMCORDER;
            case "voice_recognition": return MediaRecorder.AudioSource.VOICE_RECOGNITION;
            default: return MediaRecorder.AudioSource.MIC;
        }
    }

    static final int SAMPLE_RATE = 48000;
    private static final int CHUNK = 1024; // one ggwave frame at 48 kHz

    private final Context context;
    private final Sink sink;
    private Thread thread;
    private volatile boolean running;
    private volatile String source = "auto";

    SoundBoardingListener(Context context, Sink sink) {
        this.context = context.getApplicationContext();
        this.sink = sink;
    }

    synchronized boolean listening() { return thread != null && running; }

    synchronized void start(String source) {
        if (thread != null) return;
        this.source = knownSource(source) ? source : "auto";
        running = true;
        thread = new Thread(this::run, "sound-boarding");
        thread.setPriority(Thread.MAX_PRIORITY - 1);
        thread.start();
    }

    // Stops listening and waits briefly for the thread to free the microphone
    // and the native decoder.
    void stop() {
        Thread old;
        synchronized (this) { old = thread; thread = null; running = false; }
        if (old == null) return;
        old.interrupt();
        try { old.join(1500); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }

    static boolean unprocessedSupported(Context context) {
        AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        return audio != null && "true".equals(audio.getProperty(AudioManager.PROPERTY_SUPPORT_AUDIO_SOURCE_UNPROCESSED));
    }

    @SuppressLint("MissingPermission") // the plugin checks RECORD_AUDIO before start()
    private AudioRecord open(int source) {
        int min = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        if (min <= 0) return null;
        try {
            AudioRecord record = new AudioRecord(source, SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT, Math.max(min, CHUNK * 2 * 8));
            if (record.getState() == AudioRecord.STATE_INITIALIZED) return record;
            record.release();
        } catch (IllegalArgumentException | SecurityException | UnsupportedOperationException ignored) { }
        return null;
    }

    private void run() {
        AudioRecord record = null;
        SoundBoardingDecoder decoder = null;
        SoundBoardingProtocol.Repeats repeats = new SoundBoardingProtocol.Repeats();
        try {
            int used;
            if ("auto".equals(source)) {
                used = unprocessedSupported(context) ? MediaRecorder.AudioSource.UNPROCESSED : MediaRecorder.AudioSource.VOICE_RECOGNITION;
                record = open(used);
                if (record == null && used == MediaRecorder.AudioSource.UNPROCESSED) record = open(used = MediaRecorder.AudioSource.VOICE_RECOGNITION);
            } else {
                record = open(used = sourceId(source));
            }
            if (record == null) {
                sink.status("auto".equals(source) ? "The microphone is busy or unavailable"
                    : "This phone doesn't offer the " + label(used) + ". Choose another.");
                return;
            }
            int rate = record.getSampleRate();
            decoder = new SoundBoardingDecoder(rate);
            SoundLevelMeter meter = new SoundLevelMeter(rate, rate / 5);
            record.startRecording();
            if (record.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
                sink.status("The microphone is in use by another app"); return;
            }
            sink.status("Listening for phones (" + label(used) + ")");
            short[] buffer = new short[CHUNK];
            while (running && !Thread.currentThread().isInterrupted()) {
                int read = record.read(buffer, 0, CHUNK);
                if (read < 0) { sink.status("The microphone stopped working"); return; }
                meter.feed(buffer, read, sink::level);
                String code = decoder.feed(buffer, read);
                if (code != null && repeats.fresh(code, SystemClock.elapsedRealtime())) sink.code(code);
            }
        } catch (IllegalStateException | SecurityException e) {
            sink.status(e.getMessage() != null ? e.getMessage() : "Sound boarding couldn't start");
        } finally {
            if (record != null) {
                try { record.stop(); } catch (IllegalStateException ignored) { }
                record.release();
            }
            if (decoder != null) decoder.close();
            repeats.clear();
            synchronized (this) { if (thread == Thread.currentThread()) { thread = null; running = false; } }
        }
    }
}
