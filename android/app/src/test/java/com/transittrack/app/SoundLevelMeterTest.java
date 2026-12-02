package com.transittrack.app;

import static org.junit.Assert.*;

import org.junit.Test;

public class SoundLevelMeterTest {
    private static int[] measure(double hz, double amplitude) {
        int rate = 48000;
        short[] tone = new short[rate];
        for (int i = 0; i < tone.length; i++) tone[i] = (short) Math.round(amplitude * 32767 * Math.sin(2 * Math.PI * hz * i / rate));
        int[] last = new int[2];
        new SoundLevelMeter(rate, rate / 5).feed(tone, tone.length, (all, high) -> { last[0] = all; last[1] = high; });
        return last;
    }

    @Test public void theChirpsBandShowsInTheHighBar() {
        int[] chirp = measure(17000, 0.5);
        assertEquals(-9, chirp[0], 1);           // a half-scale sine is about -9 dB
        assertTrue(chirp[0] - chirp[1] <= 2);    // and nearly all of it is high-pitched
    }

    @Test public void speechPitchedSoundStaysOutOfTheHighBar() {
        int[] voice = measure(1000, 0.5);
        assertEquals(-9, voice[0], 1);
        assertTrue("high " + voice[1], voice[0] - voice[1] >= 60);
        int[] audibleChirp = measure(4000, 0.5);
        assertTrue("high " + audibleChirp[1], audibleChirp[0] - audibleChirp[1] >= 30);
    }

    @Test public void silenceIsTheFloor() {
        int[] quiet = measure(17000, 0);
        assertEquals(SoundLevelMeter.FLOOR_DB, quiet[0]);
        assertEquals(SoundLevelMeter.FLOOR_DB, quiet[1]);
        assertEquals(SoundLevelMeter.FLOOR_DB, SoundLevelMeter.db(0));
    }
}
