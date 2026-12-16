package com.transittrack.app;

// Sound boarding (trial): how loud the microphone hears everything, and how
// loud it hears the chirp's band (above 14 kHz), so a tester can see whether a
// device's microphone lets the high-pitched chirp through at all.
//
// Levels are dB relative to full scale (0 = loudest possible, -100 = silence),
// over a window of `windowSamples`. The high band is a 14 kHz high-pass (two
// cascaded second-order sections, so 1 kHz speech is far below it). Pure Java,
// no Android classes, so it's tested on the computer.
final class SoundLevelMeter {
    static final double HIGH_CUTOFF_HZ = 14000;
    static final int FLOOR_DB = -100;

    interface Sink { void level(int allDb, int highDb); }

    private final int windowSamples;
    private final Biquad first, second;
    private double allSum, highSum;
    private int count;

    SoundLevelMeter(int sampleRate, int windowSamples) {
        this.windowSamples = Math.max(1, windowSamples);
        first = Biquad.highPass(sampleRate, HIGH_CUTOFF_HZ);
        second = Biquad.highPass(sampleRate, HIGH_CUTOFF_HZ);
    }

    // Feeds samples; calls the sink once per full window.
    void feed(short[] samples, int length, Sink sink) {
        for (int i = 0; i < length; i++) {
            double x = samples[i] / 32768.0;
            double high = second.step(first.step(x));
            allSum += x * x;
            highSum += high * high;
            if (++count >= windowSamples) {
                if (sink != null) sink.level(db(allSum / count), db(highSum / count));
                allSum = highSum = 0;
                count = 0;
            }
        }
    }

    static int db(double meanSquare) {
        if (!(meanSquare > 0)) return FLOOR_DB;
        return (int) Math.max(FLOOR_DB, Math.min(0, Math.round(10 * Math.log10(meanSquare))));
    }

    // RBJ cookbook second-order section.
    static final class Biquad {
        private final double b0, b1, b2, a1, a2;
        private double x1, x2, y1, y2;

        private Biquad(double b0, double b1, double b2, double a0, double a1, double a2) {
            this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
        }

        static Biquad highPass(int sampleRate, double cutoff) {
            double w = 2 * Math.PI * Math.min(cutoff, sampleRate * 0.45) / sampleRate;
            double alpha = Math.sin(w) / (2 * Math.sqrt(0.5)), cos = Math.cos(w);
            return new Biquad((1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha);
        }

        double step(double x) {
            double y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
            x2 = x1; x1 = x; y2 = y1; y1 = y;
            return y;
        }
    }
}
