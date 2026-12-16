import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import { createRequire } from "node:module";

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => false, isPluginAvailable: () => false, getPlatform: () => "web" },
  registerPlugin: () => ({}),
}));

import { crc16, soundPayload, codeFromPayload, chirpSamples, PAYLOAD_BYTES, PROTOCOL, AUDIBLE_PROTOCOL } from "../soundBoarding.js";
import { validNativeSoundCode, levelPercent, MICROPHONES, switchOnOnce } from "../nativeSoundBoarding.js";

const CODE = "tt-code:" + "0123456789abcdef".repeat(4);

// ggwave's web build, exactly the file the site serves to phones.
async function ggwave() {
  const source = fs.readFileSync(new URL("../../../public/vendor/ggwave/ggwave.js", import.meta.url), "utf8");
  const module = { exports: {} };
  const file = new URL("../../../public/vendor/ggwave/ggwave.js", import.meta.url);
  new Function("module", "exports", "require", "__filename", "__dirname", source)(
    module, module.exports, createRequire(file), file.pathname, new URL(".", file).pathname);
  return module.exports();
}

describe("sound boarding: what the phone sends", () => {
  it("sends the same code as the QR, with the check the validator expects", () => {
    expect(crc16(new TextEncoder().encode("123456789"))).toBe(0x29b1);
    const payload = soundPayload(CODE);
    expect(payload.length).toBe(PAYLOAD_BYTES);
    // Same vector as SoundBoardingProtocolTest.java on the validator.
    expect([payload[32], payload[33]]).toEqual([0x9f, 0x2e]);
    expect(codeFromPayload(payload)).toBe(CODE);
    expect(soundPayload(CODE.slice("tt-code:".length))).toEqual(payload);
  });

  it("refuses anything but a permanent boarding QR code, and damaged sound", () => {
    for (const code of ["tt-code:123456789012", "tt-code:" + "0123456789ABCDEF".repeat(4), "", null, "tt-code:" + "0".repeat(63)])
      expect(soundPayload(code)).toBeNull();
    const payload = soundPayload(CODE);
    for (let i = 0; i < payload.length; i++) {
      const damaged = payload.slice(); damaged[i] ^= 0x10;
      expect(codeFromPayload(damaged)).toBeNull();
    }
    expect(codeFromPayload(payload.slice(0, 33))).toBeNull();
  });

  it("makes a beep of about a second that ggwave decodes back to the same code", async () => {
    const gg = await ggwave();
    gg.disableLog();
    const samples = chirpSamples(gg, soundPayload(CODE), 48000);
    expect(samples.length / 48000).toBeGreaterThan(0.8);
    expect(samples.length / 48000).toBeLessThan(1.2);
    expect(Math.max(...samples.map(Math.abs))).toBeLessThanOrEqual(1);
    // A receiver set up like the validator's: fixed length, 48 kHz.
    const params = gg.getDefaultParameters();
    params.payloadLength = PAYLOAD_BYTES;
    params.sampleRateInp = 48000;
    params.operatingMode = gg.GGWAVE_OPERATING_MODE_RX;
    const rx = gg.init(params);
    const padded = new Float32Array(samples.length + 48000);
    padded.set(samples.map(x => x * 0.3), 12000);
    let heard = null;
    for (let at = 0; at + 1024 <= padded.length && !heard; at += 1024) {
      const out = gg.decode(rx, new Uint8Array(padded.buffer, at * 4, 4096));
      if (out.length) heard = codeFromPayload(new Uint8Array(out));
    }
    gg.free(rx);
    expect(heard).toBe(CODE);
    // Passengers' phones play the audible beep: the boarding phones'
    // microphones filter out the ultrasonic one.
    expect(Array.from(samples)).toEqual(Array.from(chirpSamples(gg, soundPayload(CODE), 48000, AUDIBLE_PROTOCOL)));
    expect(PROTOCOL).toBe("GGWAVE_PROTOCOL_ULTRASOUND_FASTEST");
  });

  it("makes an audible chirp that a validator listening for both sounds decodes, and nothing else does", async () => {
    const gg = await ggwave();
    gg.disableLog();
    const samples = chirpSamples(gg, soundPayload(CODE), 48000, AUDIBLE_PROTOCOL);
    expect(samples.length / 48000).toBeLessThan(1.2);
    // Like the validator from build 15: ultrasound and audible "fastest" only.
    const listen = (audible) => {
      for (const [name, id] of Object.entries(gg.ProtocolId))
        if (name.startsWith("GGWAVE_PROTOCOL_")) gg.rxToggleProtocol(id, name === PROTOCOL || (audible && name === AUDIBLE_PROTOCOL) ? 1 : 0);
      const params = gg.getDefaultParameters();
      params.payloadLength = PAYLOAD_BYTES;
      params.sampleRateInp = 48000;
      params.operatingMode = gg.GGWAVE_OPERATING_MODE_RX;
      const rx = gg.init(params);
      const padded = new Float32Array(samples.length + 48000);
      padded.set(samples.map(x => x * 0.3), 12000);
      let heard = null;
      for (let at = 0; at + 1024 <= padded.length && !heard; at += 1024) {
        const out = gg.decode(rx, new Uint8Array(padded.buffer, at * 4, 4096));
        if (out.length) heard = codeFromPayload(new Uint8Array(out));
      }
      gg.free(rx);
      return heard;
    };
    expect(listen(true)).toBe(CODE);
    expect(listen(false)).toBeNull();   // build 14 validators only hear the high chirp
  });
});

describe("sound boarding: the validator's hearing bars", () => {
  it("turns a level into a bar width", () => {
    expect(levelPercent(-100)).toBe(0);
    expect(levelPercent(-80)).toBe(0);
    expect(levelPercent(-45)).toBe(50);
    expect(levelPercent(-10)).toBe(100);
    expect(levelPercent(0)).toBe(100);
    expect(levelPercent("x")).toBe(0);
    expect(MICROPHONES.map(m => m.id)).toEqual(["auto", "unprocessed", "camcorder", "voice_recognition", "mic"]);
  });
});

describe("sound boarding: what the validator passes to the boarding screen", () => {
  const now = 1_000_000;
  const heard = { id: "snd-native-0b9d3c1e-6f2a-4e8b-9c41-2f7d8b6a1c01", code: CODE, at: now - 100 };
  it("takes only a fresh, well-formed permanent QR code from the sound plugin", () => {
    expect(validNativeSoundCode(heard, now)).toBe(true);
    for (const bad of [{ id: "ble-native-0b9d3c1e-6f2a-4e8b-9c41-2f7d8b6a1c01" }, { code: "tt-code:123456789012" }, { code: CODE + "0" },
      { at: now - 31000 }, { at: now + 5000 }, { at: "soon" }, { id: 5 }])
      expect(validNativeSoundCode({ ...heard, ...bad }, now)).toBe(false);
    expect(validNativeSoundCode(null, now)).toBe(false);
  });
});

describe("sound boarding: switching on by itself once per boarding phone", () => {
  const storage = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
  const plugin = (enabled) => { const calls = []; return { calls, getState: async () => ({ available: true, enabled }), setEnabled: async v => { calls.push(v); } }; };
  it("switches on the first time only", async () => {
    const s = storage(), p = plugin(false);
    expect(await switchOnOnce(p, s)).toBe(true);
    expect(p.calls).toEqual([{ enabled: true }]);
    // Turned off later (or the microphone was refused): stays off.
    expect(await switchOnOnce(plugin(false), s)).toBe(false);
  });
  it("leaves a device alone that's already on, or can't do it", async () => {
    expect(await switchOnOnce(plugin(true), storage())).toBe(false);
    const p = { getState: async () => ({ available: false }), setEnabled: async () => { throw new Error("no"); } };
    expect(await switchOnOnce(p, storage())).toBe(false);
    expect(await switchOnOnce(plugin(false), null)).toBe(false);
  });
});
