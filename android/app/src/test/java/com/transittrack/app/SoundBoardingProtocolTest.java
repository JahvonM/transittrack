package com.transittrack.app;

import static org.junit.Assert.*;

import org.junit.Test;

public class SoundBoardingProtocolTest {
    private static final String CODE = "tt-code:" + "0123456789abcdef".repeat(4);

    @Test public void aHeardPayloadBecomesTheSameCodeTheQrCarries() {
        byte[] payload = SoundBoardingProtocol.payload(CODE);
        assertEquals(34, payload.length);
        assertEquals(CODE, SoundBoardingProtocol.code(payload));
        // The phone side (src/lib/soundBoarding.js) checks the same vector.
        assertEquals(0x9F, payload[32] & 0xFF);
        assertEquals(0x2E, payload[33] & 0xFF);
    }

    @Test public void theCheckMatchesCrc16CcittFalse() {
        assertEquals(0x29B1, SoundBoardingProtocol.crc16("123456789".getBytes(), 9));
    }

    @Test public void noiseOrDamagedPayloadsNeverBecomeCodes() {
        byte[] payload = SoundBoardingProtocol.payload(CODE);
        for (int i = 0; i < payload.length; i++) {
            byte[] damaged = payload.clone();
            damaged[i] ^= 0x10;
            assertNull("byte " + i, SoundBoardingProtocol.code(damaged));
        }
        assertNull(SoundBoardingProtocol.code(null));
        assertNull(SoundBoardingProtocol.code(new byte[33]));
        assertNull(SoundBoardingProtocol.code(new byte[35]));
    }

    @Test public void onlyAPermanentQrCodeCanBeSent() {
        assertNull(SoundBoardingProtocol.payload("tt-code:123456789012"));
        assertNull(SoundBoardingProtocol.payload("tt-code:" + "0123456789ABCDEF".repeat(4)));
        assertNull(SoundBoardingProtocol.payload(null));
        assertNotNull(SoundBoardingProtocol.payload("0123456789abcdef".repeat(4)));
    }

    @Test public void theSameCodeIsLetThroughOnceEveryTwoSeconds() {
        SoundBoardingProtocol.Repeats repeats = new SoundBoardingProtocol.Repeats();
        assertTrue(repeats.fresh(CODE, 1000));
        assertFalse(repeats.fresh(CODE, 2500));
        assertTrue(repeats.fresh("tt-code:other", 2500));
        assertTrue(repeats.fresh(CODE, 3000));
        repeats.clear();
        assertTrue(repeats.fresh(CODE, 3001));
    }
}
