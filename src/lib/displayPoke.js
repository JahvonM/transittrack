import { realtimeAddress } from "tt-backend";

// An office screen's live "check now" channel (officeDisplay pokeChannel):
// when someone taps the iPad remote, the server nudges this channel and the
// screen fetches its feed at once instead of within 15 s. The nudge carries
// no data. A small Phoenix (Supabase Realtime) client: join one public
// broadcast topic, heartbeat, reconnect with back-off. If the channel can't
// be reached the screen still checks every 15 s as before.

export const POKE_GAP_MS = 1500;
export const HEARTBEAT_MS = 25_000;
const TOPIC = /^office-tv-[a-f0-9]{40}$/;

export const validPokeChannel = (topic) => typeof topic === "string" && TOPIC.test(topic);

// Nudges closer together than POKE_GAP_MS become one, run at the end of the
// gap (so a burst of taps ends with the latest state, and a stranger who knew
// the channel couldn't make the screen call the server more than that).
export function throttle(fn, gap = POKE_GAP_MS, clock = { now: () => Date.now(), set: setTimeout, clear: clearTimeout }) {
  let last = -Infinity, timer = null;
  const fire = () => { timer = null; last = clock.now(); fn(); };
  const run = () => {
    if (timer) return;
    const wait = last + gap - clock.now();
    if (wait <= 0) fire(); else timer = clock.set(fire, wait);
  };
  run.cancel = () => { if (timer) clock.clear(timer); timer = null; };
  return run;
}

export const reconnectDelay = (failures) => Math.min(60_000, 1000 * 2 ** Math.min(6, Math.max(0, failures)));

export function listenForPokes(topic, onPoke, { address = realtimeAddress(), WebSocketImpl = globalThis.WebSocket } = {}) {
  if (!validPokeChannel(topic) || !address || typeof WebSocketImpl !== "function") return () => {};
  const poke = throttle(onPoke);
  let ws = null, ref = 0, failures = 0, beat = null, retry = null, stopped = false, joined = false;
  const send = (msg) => { try { ws?.send(JSON.stringify({ ...msg, ref: String(++ref) })); } catch { /* reconnects below */ } };
  const connect = () => {
    if (stopped) return;
    try { ws = new WebSocketImpl(address); } catch { schedule(); return; }
    ws.onopen = () => {
      send({ topic: "realtime:" + topic, event: "phx_join", join_ref: "1", payload: { config: { broadcast: { self: false, ack: false }, presence: { key: "" }, private: false } } });
      clearInterval(beat);
      beat = setInterval(() => send({ topic: "phoenix", event: "heartbeat", payload: {} }), HEARTBEAT_MS);
    };
    ws.onmessage = (e) => {
      let m = null;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m?.event === "phx_reply" && m.topic === "realtime:" + topic && m.payload?.status === "ok") {
        failures = 0;
        // Back after a dropped connection: fetch anything missed meanwhile.
        if (joined) poke();
        joined = true;
      }
      if (m?.event === "broadcast" && m.topic === "realtime:" + topic) poke();
    };
    ws.onclose = () => { clearInterval(beat); beat = null; schedule(); };
    ws.onerror = () => { try { ws.close(); } catch { /* closed */ } };
  };
  function schedule() {
    if (stopped || retry) return;
    retry = setTimeout(() => { retry = null; connect(); }, reconnectDelay(failures++));
  }
  connect();
  return () => {
    stopped = true; poke.cancel(); clearInterval(beat); clearTimeout(retry);
    if (ws) { ws.onclose = null; try { ws.close(); } catch { /* closed */ } }
  };
}
