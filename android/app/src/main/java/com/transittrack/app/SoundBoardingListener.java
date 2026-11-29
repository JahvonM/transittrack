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
// 48 kHz, 16-bit mono. The UNPROCESSED source when the device supports it,
// else VOICE_RECOGNITION: both skip most of Android's noise suppression, which
// otherwise filters out the 15-19.5 kHz chirp. Sound is decoded in memory and
// never stored or sent anywhere.
final class SoundBoardingListener {
    interface Sink {
        void status(String message);
        void code(String code);
    }

    static final int SAMPLE_RATE = 48000;
    private static final int CHUNK = 1024; // one ggwave frame at 48 kHz

    private final Context context;
    private final Sink sink;
    private Thread thread;
    private volatile boolean running;

    SoundBoardingListener(Context context, Sink sink) {
        this.context = context.getApplicationContext();
        this.sink = sink;
    }

    synchronized boolean listening() { return thread != null && running; }

    synchronized void start() {
        if (thread != null) return;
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
            boolean unprocessed = unprocessedSupported(context);
            if (unprocessed) record = open(MediaRecorder.AudioSource.UNPROCESSED);
            if (record == null) { unprocessed = false; record = open(MediaRecorder.AudioSource.VOICE_RECOGNITION); }
            if (record == null) { sink.status("The microphone is busy or unavailable"); return; }
            decoder = new SoundBoardingDecoder(SAMPLE_RATE);
            record.startRecording();
            if (record.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
                sink.status("The microphone is in use by another app"); return;
            }
            sink.status(unprocessed ? "Listening for phones" : "Listening for phones (noise filter on this device)");
            short[] buffer = new short[CHUNK];
            while (running && !Thread.currentThread().isInterrupted()) {
                int read = record.read(buffer, 0, CHUNK);
                if (read < 0) { sink.status("The microphone stopped working"); return; }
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
