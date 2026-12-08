// Sound boarding: the passenger's phone plays its boarding code as a short
// beep that the bus's boarding phone hears.
//
// The code is the permanent boarding QR code ("tt-code:<64 hex>"), the same
// one the QR and the Bluetooth backup carry, so the validator and the server
// check it exactly the same way. On the air: the 32 bytes the hex stands for,
// then a 2-byte check (CRC-16/CCITT-FALSE). ggwave's audible "fastest"
// protocol, fixed length (34 bytes): about one second of 1.9-4.5 kHz sound.
// The trial's ultrasonic version (15-19.5 kHz) wasn't heard by the boarding
// phones' microphones, which filter high sounds (docs/sound-boarding.md).
// android/.../SoundBoardingProtocol.java decodes the same bytes.
//
// ggwave (MIT) is served from this site (public/vendor/ggwave), so nothing is
// fetched from anywhere else and it works inside the phone app too.

export const CODE_BYTES = 32;
export const PAYLOAD_BYTES = CODE_BYTES + 2;
// ggwave's ProtocolId.GGWAVE_PROTOCOL_ULTRASOUND_FASTEST.
export const PROTOCOL = "GGWAVE_PROTOCOL_ULTRASOUND_FASTEST";
// What passengers' phones play. Boarding phones from tablet app 2.4 (build 15)
// hear both; build 14 hears only the ultrasonic one.
export const AUDIBLE_PROTOCOL = "GGWAVE_PROTOCOL_AUDIBLE_FASTEST";
// ggwave's own loudness, 1-100. The phone's volume still decides how loud it plays.
export const CHIRP_VOLUME = 50;
const SCRIPT = "/vendor/ggwave/ggwave.js";

export function crc16(bytes) {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

// The 34 bytes for a boarding code ("tt-code:" optional), or null if it isn't
// a permanent boarding QR code.
export function soundPayload(code) {
  const hex = String(code || "").replace(/^tt-code:/, "");
  if (!/^[0-9a-f]{64}$/.test(hex)) return null;
  const out = new Uint8Array(PAYLOAD_BYTES);
  for (let i = 0; i < CODE_BYTES; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  const crc = crc16(out.subarray(0, CODE_BYTES));
  out[CODE_BYTES] = crc >> 8;
  out[CODE_BYTES + 1] = crc & 0xff;
  return out;
}

// The validator's side of soundPayload, for tests and diagnostics.
export function codeFromPayload(bytes) {
  if (!bytes || bytes.length !== PAYLOAD_BYTES) return null;
  if (((bytes[CODE_BYTES] << 8) | bytes[CODE_BYTES + 1]) !== crc16(bytes.subarray(0, CODE_BYTES))) return null;
  return "tt-code:" + Array.from(bytes.subarray(0, CODE_BYTES), b => b.toString(16).padStart(2, "0")).join("");
}

// The chirp as audio samples (Float32, -1..1) at `sampleRate`, from a loaded
// ggwave module.
export function chirpSamples(ggwave, payload, sampleRate, protocol = AUDIBLE_PROTOCOL) {
  const params = ggwave.getDefaultParameters();
  params.payloadLength = PAYLOAD_BYTES;
  params.sampleRateInp = sampleRate;
  params.sampleRateOut = sampleRate;
  params.sampleFormatOut = ggwave.SampleFormat.GGWAVE_SAMPLE_FORMAT_F32;
  params.operatingMode = ggwave.GGWAVE_OPERATING_MODE_TX;
  const instance = ggwave.init(params);
  if (instance < 0) throw new Error("Sound boarding couldn't start on this phone.");
  try {
    const raw = ggwave.encode(instance, payload, ggwave.ProtocolId[protocol], CHIRP_VOLUME);
    // ggwave hands back the float samples as bytes in its own memory: copy them out.
    return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  } finally {
    ggwave.free(instance);
  }
}

let ggwaveModule;
export function loadGgwave(doc = typeof document !== "undefined" ? document : null) {
  if (!ggwaveModule) {
    ggwaveModule = new Promise((resolve, reject) => {
      if (typeof window !== "undefined" && window.ggwave_factory) { resolve(window.ggwave_factory()); return; }
      if (!doc) { reject(new Error("Sound boarding needs a browser.")); return; }
      const script = doc.createElement("script");
      script.src = SCRIPT;
      script.async = true;
      script.onload = () => window.ggwave_factory ? resolve(window.ggwave_factory()) : reject(new Error("Sound boarding didn't load."));
      script.onerror = () => reject(new Error("Sound boarding didn't load. Check your connection and try again."));
      doc.head.appendChild(script);
    }).catch(error => { ggwaveModule = null; throw error; });
  }
  return ggwaveModule;
}

function newAudioContext() {
  const Context = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
  if (!Context) return null;
  // 48 kHz keeps the 19.5 kHz top of the chirp well inside what the phone can
  // play; older browsers that refuse a rate get their own (44.1 kHz is still fine).
  try { return new Context({ sampleRate: 48000 }); } catch { return new Context(); }
}

export function soundBoardingSupported() {
  return typeof window !== "undefined" && !!(window.AudioContext || window.webkitAudioContext);
}

// Plays the chirp once. A tap while one is playing waits for that one instead
// of overlapping it. Resolves when the sound has finished.
let playing = null;
export function playBoardingChirp(code, { audible = true } = {}) {
  if (playing) return playing;
  const payload = soundPayload(code);
  if (!payload) return Promise.reject(new Error("This boarding pass can't be sent by sound. Show your QR instead."));
  playing = (async () => {
    // iPhone: play even with the ring/silent switch on (Safari 16.4+).
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch { /* older Safari */ }
    const ggwave = await loadGgwave();
    const context = newAudioContext();
    if (!context) throw new Error("This phone's browser can't play sound boarding.");
    try {
      if (context.state === "suspended") await context.resume();
      const samples = chirpSamples(ggwave, payload, context.sampleRate, audible ? AUDIBLE_PROTOCOL : PROTOCOL);
      const buffer = context.createBuffer(1, samples.length, context.sampleRate);
      buffer.copyToChannel(samples, 0);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      await new Promise(resolve => { source.onended = resolve; source.start(); });
    } finally {
      await context.close().catch(() => {});
    }
  })().finally(() => { playing = null; });
  return playing;
}
