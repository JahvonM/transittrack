import { describe, it, expect, vi, afterEach } from "vitest";
import { listenForPokes, reconnectDelay, throttle, validPokeChannel, HEARTBEAT_MS } from "@/lib/displayPoke";

const TOPIC = "office-tv-" + "a".repeat(40);

class FakeSocket {
  static all = [];
  constructor(url) { this.url = url; this.sent = []; FakeSocket.all.push(this); }
  send(m) { this.sent.push(JSON.parse(m)); }
  close() { this.closed = true; this.onclose?.(); }
  open() { this.onopen?.(); }
  receive(m) { this.onmessage?.({ data: JSON.stringify(m) }); }
}

describe("office screen live nudges", () => {
  afterEach(() => { vi.useRealTimers(); FakeSocket.all = []; });

  it("only listens on a real screen channel", () => {
    expect(validPokeChannel(TOPIC)).toBe(true);
    for (const bad of ["office-tv-xyz", "realtime:" + TOPIC, "", null, TOPIC + "0"]) expect(validPokeChannel(bad)).toBe(false);
    const stop = listenForPokes("bad", () => {}, { address: "wss://x", WebSocketImpl: FakeSocket });
    expect(FakeSocket.all).toHaveLength(0);
    stop();
    listenForPokes(TOPIC, () => {}, { address: null, WebSocketImpl: FakeSocket });
    expect(FakeSocket.all).toHaveLength(0);
  });

  it("joins its topic, keeps the connection alive, and checks on each nudge (bursts become one)", () => {
    vi.useFakeTimers();
    const onPoke = vi.fn();
    const stop = listenForPokes(TOPIC, onPoke, { address: "wss://ref.supabase.co/realtime/v1/websocket?apikey=k&vsn=1.0.0", WebSocketImpl: FakeSocket });
    const ws = FakeSocket.all[0];
    ws.open();
    expect(ws.sent[0]).toMatchObject({ topic: "realtime:" + TOPIC, event: "phx_join", payload: { config: { private: false } } });
    ws.receive({ topic: "realtime:" + TOPIC, event: "phx_reply", payload: { status: "ok" } });
    expect(onPoke).not.toHaveBeenCalled();
    ws.receive({ topic: "realtime:" + TOPIC, event: "broadcast", payload: { event: "check" } });
    expect(onPoke).toHaveBeenCalledTimes(1);
    ws.receive({ topic: "realtime:" + TOPIC, event: "broadcast", payload: { event: "check" } });
    ws.receive({ topic: "realtime:" + TOPIC, event: "broadcast", payload: { event: "check" } });
    expect(onPoke).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1500);
    expect(onPoke).toHaveBeenCalledTimes(2);
    ws.receive({ topic: "realtime:other", event: "broadcast", payload: {} });
    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(onPoke).toHaveBeenCalledTimes(2);
    expect(ws.sent.some((m) => m.topic === "phoenix" && m.event === "heartbeat")).toBe(true);
    stop();
    expect(ws.closed).toBe(true);
  });

  it("reconnects after a drop and catches up once it's back", () => {
    vi.useFakeTimers();
    const onPoke = vi.fn();
    const stop = listenForPokes(TOPIC, onPoke, { address: "wss://x", WebSocketImpl: FakeSocket });
    FakeSocket.all[0].open();
    FakeSocket.all[0].receive({ topic: "realtime:" + TOPIC, event: "phx_reply", payload: { status: "ok" } });
    FakeSocket.all[0].onclose();
    vi.advanceTimersByTime(1000);
    expect(FakeSocket.all).toHaveLength(2);
    FakeSocket.all[1].open();
    FakeSocket.all[1].receive({ topic: "realtime:" + TOPIC, event: "phx_reply", payload: { status: "ok" } });
    expect(onPoke).toHaveBeenCalledTimes(1);
    stop();
    vi.advanceTimersByTime(120_000);
    expect(FakeSocket.all).toHaveLength(2);
    expect([0, 1, 3, 6, 20].map(reconnectDelay)).toEqual([1000, 2000, 8000, 60_000, 60_000]);
  });

  it("throttle runs at most once per gap and keeps the last nudge", () => {
    let t = 0; const timers = [];
    const clock = { now: () => t, set: (f, ms) => { timers.push({ f, at: t + ms }); return timers.length; }, clear: () => {} };
    const fn = vi.fn();
    const run = throttle(fn, 1000, clock);
    run(); run(); run();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(timers).toHaveLength(1);
    t = 1000; timers[0].f();
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
