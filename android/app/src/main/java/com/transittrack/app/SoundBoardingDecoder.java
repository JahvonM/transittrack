package com.transittrack.app;

// Sound boarding (trial): ggwave's receiver, in native code (src/main/cpp).
// One per listening session; close() frees the native memory. Not thread-safe:
// only the listening thread feeds it.
final class SoundBoardingDecoder implements AutoCloseable {
    private static Boolean loaded;
    private int instance;

    // Loads libsoundboarding.so once. False if this build or device lacks it.
    static synchronized boolean load() {
        if (loaded == null) {
            try { System.loadLibrary("soundboarding"); loaded = true; }
            catch (UnsatisfiedLinkError | SecurityException e) { loaded = false; }
        }
        return loaded;
    }

    SoundBoardingDecoder(int sampleRate) {
        if (!load()) throw new IllegalStateException("Sound boarding isn't in this build of the app.");
        instance = nativeOpen(sampleRate, SoundBoardingProtocol.PAYLOAD_BYTES);
        if (instance < 0) throw new IllegalStateException("Sound boarding couldn't start its decoder.");
    }

    // A heard boarding code ("tt-code:..."), or null.
    String feed(short[] samples, int count) {
        if (instance < 0 || count <= 0) return null;
        return SoundBoardingProtocol.code(nativeDecode(instance, samples, count));
    }

    @Override public void close() {
        if (instance >= 0) { nativeClose(instance); instance = -1; }
    }

    private static native int nativeOpen(int sampleRate, int payloadLength);
    private static native byte[] nativeDecode(int instance, short[] samples, int count);
    private static native void nativeClose(int instance);
}
