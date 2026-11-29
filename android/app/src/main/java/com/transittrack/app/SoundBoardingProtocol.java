package com.transittrack.app;

import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

// Sound boarding (trial): what a passenger's phone sends and how a heard chirp
// becomes a boarding code.
//
// The chirp carries the passenger's permanent boarding QR code, the same
// "tt-code:<64 hex>" that the QR and Bluetooth backup carry, so the boarding
// screen and server check it exactly the same way. On the air it is the 32
// bytes the hex stands for, then a 2-byte check (CRC-16/CCITT-FALSE, big
// endian): 34 bytes in ggwave's fixed-length ultrasound "fastest" mode, about
// one second of sound. The check stops noise that slips past ggwave's own
// error correction from ever reaching the server as a code.
// src/lib/soundBoarding.js builds the same bytes on the phone.
final class SoundBoardingProtocol {
    static final int CODE_BYTES = 32;
    static final int PAYLOAD_BYTES = CODE_BYTES + 2;
    static final String PREFIX = "tt-code:";
    // The same code heard again within this time is the same chirp (or the
    // passenger tapping twice), not a second boarding.
    static final long REPEAT_MS = 2000;

    private SoundBoardingProtocol() { }

    static int crc16(byte[] data, int length) {
        int crc = 0xFFFF;
        for (int i = 0; i < length; i++) {
            crc ^= (data[i] & 0xFF) << 8;
            for (int bit = 0; bit < 8; bit++)
                crc = (crc & 0x8000) != 0 ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
        }
        return crc;
    }

    // "tt-code:<64 lowercase hex>" for a heard payload that passes its check, else null.
    static String code(byte[] payload) {
        if (payload == null || payload.length != PAYLOAD_BYTES) return null;
        int sent = ((payload[CODE_BYTES] & 0xFF) << 8) | (payload[CODE_BYTES + 1] & 0xFF);
        if (sent != crc16(payload, CODE_BYTES)) return null;
        StringBuilder out = new StringBuilder(PREFIX.length() + CODE_BYTES * 2).append(PREFIX);
        for (int i = 0; i < CODE_BYTES; i++) {
            out.append(Character.forDigit((payload[i] >> 4) & 0xF, 16));
            out.append(Character.forDigit(payload[i] & 0xF, 16));
        }
        return out.toString();
    }

    // The bytes a phone sends for a boarding code ("tt-code:" optional), or null.
    static byte[] payload(String code) {
        if (code == null) return null;
        String hex = code.startsWith(PREFIX) ? code.substring(PREFIX.length()) : code;
        if (!hex.matches("[0-9a-f]{64}")) return null;
        byte[] out = new byte[PAYLOAD_BYTES];
        for (int i = 0; i < CODE_BYTES; i++)
            out[i] = (byte) Integer.parseInt(hex.substring(i * 2, i * 2 + 2), 16);
        int crc = crc16(out, CODE_BYTES);
        out[CODE_BYTES] = (byte) (crc >> 8);
        out[CODE_BYTES + 1] = (byte) crc;
        return out;
    }

    // Lets a code through once per REPEAT_MS. Used from the listening thread only.
    static final class Repeats {
        private final Map<String, Long> seen = new HashMap<>();
        boolean fresh(String code, long now) {
            for (Iterator<Map.Entry<String, Long>> it = seen.entrySet().iterator(); it.hasNext(); )
                if (now - it.next().getValue() >= REPEAT_MS) it.remove();
            if (seen.containsKey(code)) return false;
            seen.put(code, now);
            return true;
        }
        void clear() { seen.clear(); }
    }
}
