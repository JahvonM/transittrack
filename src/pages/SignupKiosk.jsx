import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Loader2, Lock, MapPin } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { JoinQrImage } from "@/components/admin/signup/SignupDialogs";
import { IDLE_MS, KIOSK_KEY, POLL_MS, VIDEO_AFTER_MS, VIDEO_LINKS_MS, liveDraft, readKiosk, screenChanged } from "@/lib/signupKiosk";
import "./signupKiosk.css";

const LocationPicker = lazy(() => import("@/components/directory/LocationPicker"));
const QrScanner = lazy(() => import("@/components/kiosk/QrScanner"));

// A sign-up day iPad (Admin → Sign-up day → Sign-up iPads). Staff sign
// themselves up: their details, their two codes, their pickup spot. What they
// type shows on the admin's screen as they type, and the admin decides what
// the iPad shows (functions signupKiosk). Looks like the passenger app
// (signupKiosk.css).

const errorText = (e, fallback) => e?.response?.data?.error || e?.message || fallback;
const EMPTY = { name: "", email: "", phone: "", employee_id: "" };
const STEPS = [["details", "Details"], ["codes", "Codes"], ["pickup", "Pickup"]];
const ORDER = ["details", "codes", "pickup", "done"];

function Brand({ className = "sk-brand" }) {
  return <p className={`${className} sk-wide`}>McSween <span>Transport</span></p>;
}

function Top({ hotel, step }) {
  const at = ORDER.indexOf(step);
  return (
    <header className="sk-top">
      <Brand />
      {hotel?.name && <p className="sk-hotel">{hotel.name}</p>}
      {at >= 0 && (
        <ol className="sk-steps" aria-label="Sign-up steps">
          {STEPS.map(([id, label], i) => (
            <li key={id} aria-current={id === step ? "step" : undefined} className={at > i ? "done" : undefined}><b aria-hidden="true">{i + 1}</b>{label}</li>
          ))}
        </ol>
      )}
    </header>
  );
}

// A code that arrives a character at a time.
function Code({ value, small = false }) {
  return (
    <div className={`sk-code${small ? " sk-code-sm" : ""}`} aria-label={value} role="text">
      {[...String(value || "")].map((ch, i) => <span key={i} aria-hidden="true" style={{ animationDelay: `${120 + i * 45}ms` }}>{ch}</span>)}
    </div>
  );
}

// Not connected yet: scan the QR on the admin's screen (or open its link).
function Connect({ onPaired }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pair = useCallback(async (raw) => {
    const code = String(raw || "").match(/pair=([A-Z0-9]{12})/i)?.[1] || String(raw || "").trim();
    if (!/^[A-Z0-9]{12}$/i.test(code) || busy) return;
    setBusy(true); setError("");
    try {
      const { data } = await base44.functions.invoke("pairKioskDevice", { pairing_code: code.toUpperCase(), expected_type: "kiosk" });
      if (data?.kiosk_type !== "signup") throw new Error("That QR is for a different kind of tablet. Use the one under Sign-up iPads.");
      onPaired({ device_id: data.device_id, device_token: data.device_token });
    } catch (e) { setError(errorText(e, "That QR didn't work. Make a new one on the admin screen.")); }
    finally { setBusy(false); }
  }, [busy, onPaired]);
  // Opened from the QR's link: connect straight away.
  useEffect(() => {
    const m = window.location.hash.match(/pair=([A-Z0-9]{12})/i);
    if (m) { try { window.history.replaceState(null, "", window.location.pathname); } catch { /* ignore */ } pair(m[1]); }
  }, []);  
  return (
    <div className="sk-root">
      <Top />
      <main className="sk-main sk-enter">
        <h1 className="sk-title sk-wide">Connect this iPad</h1>
        <p className="sk-lead">On the admin computer open Sign-up day, then Sign-up iPads, then Add an iPad. Scan the QR it shows</p>
        <div className="sk-map">
          <Suspense fallback={<div style={{ height: 320 }} />}><QrScanner active={!busy} onDecode={pair} what="QR" /></Suspense>
        </div>
        {busy && <p className="sk-lead" role="status" style={{ marginTop: 20 }}><Loader2 className="inline h-5 w-5 animate-spin" aria-hidden="true" /> Connecting</p>}
        {error && <p className="sk-error" role="alert">{error}</p>}
      </main>
    </div>
  );
}

// What the admin has put on screen, over everything else.
function AdminScreen({ screen, hotel }) {
  if (!screen || screen.kind === "none" || screen.kind === "start") return null;
  return (
    <div className="sk-overlay" role="dialog" aria-modal="true" aria-label="Message from the sign-up desk" key={`${screen.kind}-${screen.at}`}>
      {screen.kind === "company_code" && (
        <div>
          <small>{hotel?.name || "Your company"} code</small>
          <Code value={screen.company_code} />
          {screen.text && <p>{screen.text}</p>}
        </div>
      )}
      {screen.kind === "join_qr" && screen.company_code && (
        <div style={{ display: "grid", justifyItems: "center", gap: 20 }}>
          <h2 className="sk-wide">Scan with your phone</h2>
          <div className="sk-qr"><JoinQrImage code={screen.company_code} hotel={hotel?.name} className="h-80 w-80" /></div>
          <p>{screen.text || "It opens the app and joins you to your company"}</p>
        </div>
      )}
      {screen.kind === "message" && <h2 className="sk-wide" style={{ maxWidth: "18ch" }}>{screen.text || "Please see the sign-up desk"}</h2>}
      {screen.kind === "lock" && (
        <div style={{ display: "grid", justifyItems: "center", gap: 20 }}>
          <Lock className="h-14 w-14" aria-hidden="true" style={{ color: "var(--sk-tint)" }} />
          <h2 className="sk-wide" style={{ maxWidth: "18ch" }}>{screen.text || "Please wait. Someone will be with you shortly"}</h2>
        </div>
      )}
    </div>
  );
}

// While nobody is using it: the hotel's videos, one after another, silent
// (iPads only start silent videos by themselves). A tap starts a sign-up.
function IdleVideos({ videos, onTap }) {
  const [i, setI] = useState(0);
  const video = videos[i % videos.length];
  return (
    <button type="button" onClick={onTap} className="sk-video" aria-label="Tap to sign up">
      <video key={video.url} src={video.url} autoPlay muted playsInline onEnded={() => setI((n) => n + 1)} onError={() => setI((n) => n + 1)} />
      <span>Tap to sign up for your staff bus</span>
    </button>
  );
}

export default function SignupKiosk() {
  const [kiosk, setKiosk] = useState(() => readKiosk());
  const [hotel, setHotel] = useState(null);
  const [screen, setScreen] = useState(null);
  const [step, setStep] = useState("welcome"); // welcome | details | codes | pickup | done
  const [form, setForm] = useState(EMPTY);
  const [result, setResult] = useState(null);
  const [pickup, setPickup] = useState({ lat: null, lng: null, name: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lastTouch = useRef(Date.now());
  const lastStart = useRef(null);
  const [videos, setVideos] = useState([]);
  const [idleVideo, setIdleVideo] = useState(false);
  const videoKey = useRef(null);
  const videoFetched = useRef(0);

  const call = useCallback(async (action, extra = {}) => (await base44.functions.invoke("signupKiosk", { action, ...kiosk, ...extra })).data, [kiosk]);
  const reset = useCallback(() => { setStep("welcome"); setForm(EMPTY); setResult(null); setPickup({ lat: null, lng: null, name: "" }); setError(""); }, []);
  const paired = (k) => { try { localStorage.setItem(KIOSK_KEY, JSON.stringify(k)); } catch { /* private mode: this visit only */ } setKiosk(k); };

  // What the admin has put on screen, every couple of seconds.
  useEffect(() => {
    if (!kiosk) return undefined;
    let stop = false;
    const tick = async () => {
      try {
        const wantVideos = videoKey.current === null || Date.now() - videoFetched.current > VIDEO_LINKS_MS;
        const data = await call("state", wantVideos ? { with_videos: true } : {});
        if (stop) return;
        if (Array.isArray(data.videos)) { setVideos(data.videos); videoKey.current = data.videos_at; videoFetched.current = Date.now(); }
        else if (data.videos_at !== videoKey.current) videoKey.current = null; // changed: fetch them next time
        setHotel(data.hotel);
        // "Back to start" from the admin clears whoever was half-way through.
        if (data.screen?.kind === "start" && screenChanged(lastStart.current, data.screen)) reset();
        if (data.screen?.kind === "start") lastStart.current = data.screen.at;
        setScreen(data.screen);
      } catch (e) {
        if (e?.response?.data?.code === "NOT_PAIRED") { try { localStorage.removeItem(KIOSK_KEY); } catch { /* ignore */ } setKiosk(null); }
      }
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => { stop = true; clearInterval(id); };
  }, [kiosk, call, reset]);

  // The admin's live view: the step and what is typed, a moment after typing stops.
  useEffect(() => {
    if (!kiosk) return undefined;
    const id = setTimeout(() => { call("live", liveDraft(step, form, pickup)).catch(() => {}); }, 400);
    return () => clearTimeout(id);
  }, [kiosk, call, step, form, pickup]);

  // Walked away: clear their details for the next person.
  useEffect(() => {
    const touch = () => { lastTouch.current = Date.now(); };
    window.addEventListener("pointerdown", touch); window.addEventListener("keydown", touch);
    const id = setInterval(() => { if (step !== "welcome" && Date.now() - lastTouch.current > IDLE_MS) reset(); }, 5000);
    return () => { window.removeEventListener("pointerdown", touch); window.removeEventListener("keydown", touch); clearInterval(id); };
  }, [step, reset]);
  // Nobody using it: the videos start, on the welcome screen only.
  useEffect(() => {
    if (step !== "welcome" || !videos.length) { setIdleVideo(false); return undefined; }
    const id = setInterval(() => { if (Date.now() - lastTouch.current > VIDEO_AFTER_MS) setIdleVideo(true); }, 2000);
    return () => clearInterval(id);
  }, [step, videos.length]);
  // The done screen goes back to the start by itself.
  useEffect(() => { if (step !== "done") return undefined; const id = setTimeout(reset, 25_000); return () => clearTimeout(id); }, [step, reset]);

  if (!kiosk) return <Connect onPaired={paired} />;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const register = async (e) => {
    e.preventDefault();
    setBusy(true); setError("");
    try { setResult(await call("register", form)); setStep("codes"); }
    catch (err) { setError(errorText(err, "That didn't save. Check your details and try again.")); }
    finally { setBusy(false); }
  };
  const savePickup = async () => {
    setBusy(true); setError("");
    try { await call("pickup", { person_ref: result.person_ref, pickup_name: pickup.name, pickup_lat: pickup.lat, pickup_lng: pickup.lng }); setStep("done"); }
    catch (err) { setError(errorText(err, "That didn't save. Try again.")); }
    finally { setBusy(false); }
  };
  const first = form.name.trim().split(/\s+/)[0] || "";
  const overlays = (
    <>
      <AdminScreen screen={screen} hotel={hotel} />
      {idleVideo && step === "welcome" && videos.length > 0 && <IdleVideos videos={videos} onTap={() => { lastTouch.current = Date.now(); setIdleVideo(false); setStep("details"); }} />}
    </>
  );

  if (step === "welcome") return (
    <div className="sk-root">
      {overlays}
      <button type="button" className="sk-welcome" onClick={() => setStep("details")}>
        <Brand className="sk-welcome-brand" />
        <span className="sk-welcome-copy sk-enter">
          <span className="sk-title sk-wide" style={{ display: "block" }}>Get your staff bus</span>
          <span className="sk-welcome-lead">Sign up for the bus to and from work. It takes about two minutes</span>
          <span className="sk-btn sk-btn-primary">Start <ArrowRight className="h-6 w-6" aria-hidden="true" /></span>
        </span>
        <img className="sk-van" src="/images/mcsween-van-cut.webp" alt="" />
        {hotel?.name && <span className="sk-welcome-hotel">{hotel.name} staff</span>}
      </button>
    </div>
  );

  return (
    <div className="sk-root">
      {overlays}
      <Top hotel={hotel} step={step} />
      <main className="sk-main sk-enter" key={step}>
        {step === "details" && (
          <form onSubmit={register}>
            <h1 className="sk-title sk-wide">Your details</h1>
            <p className="sk-lead">So your company knows who is riding</p>
            {[["name", "Full name", "text", "name"], ["email", "Email address", "email", "email"], ["phone", "Phone number", "tel", "tel"], ["employee_id", "Staff number, if you have one", "text", "off"]].map(([k, label, type, auto]) => (
              <div key={k} className="sk-field">
                <label htmlFor={`kiosk-${k}`}>{label}</label>
                <input id={`kiosk-${k}`} className="sk-input" type={type} autoComplete={auto} value={form[k]} onChange={set(k)} required={k === "name" || k === "email"} />
              </div>
            ))}
            {error && <p role="alert" className="sk-error">{error}</p>}
            <div className="sk-actions">
              <button type="submit" className="sk-btn sk-btn-primary" disabled={busy}>{busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}Next</button>
              <button type="button" className="sk-btn sk-btn-quiet" onClick={reset}>Start again</button>
            </div>
          </form>
        )}

        {step === "codes" && result && (
          <div>
            <h1 className="sk-title sk-wide">{first ? `Thanks, ${first}` : "Thanks"}</h1>
            <p className="sk-lead">Take a photo of this, or write it down</p>
            <div className="sk-pass">
              {result.sign_in_code ? (
                <div>
                  <small>Your sign-in code</small>
                  <Code value={result.sign_in_code} />
                  <p>On your phone open the app, tap <b>I have a code from the sign-up iPad</b> and type it. It works once, for 7 days</p>
                </div>
              ) : (
                <div>
                  <small>{result.existing ? "You already have an account" : "Your account"}</small>
                  <p>{result.existing ? <>Sign in on your phone with <b>{form.email}</b></> : <>Make your account on your phone with <b>{form.email}</b></>}. You're on the hotel's list already</p>
                </div>
              )}
              {result.company_code && (
                <div>
                  <small>Company code</small>
                  <Code value={result.company_code} small />
                  <p>If the app asks for your company code, type this</p>
                </div>
              )}
            </div>
            <div className="sk-actions">
              <button type="button" className="sk-btn sk-btn-primary" onClick={() => setStep("pickup")}><MapPin className="h-6 w-6" aria-hidden="true" />Next: your pickup spot</button>
            </div>
          </div>
        )}

        {step === "pickup" && (
          <div>
            <h1 className="sk-title sk-wide">Where should the bus pick you up?</h1>
            <p className="sk-lead">Search your area or tap the map, then name the spot, like Shop by the church</p>
            <div className="sk-map">
              <Suspense fallback={<div style={{ height: 320 }} />}>
                <LocationPicker lat={pickup.lat} lng={pickup.lng} showCoordinates={false}
                  onChange={(lat, lng) => setPickup((p) => ({ ...p, lat, lng }))}
                  onPlace={(place) => setPickup((p) => ({ ...p, name: p.name || place.name || "" }))} />
              </Suspense>
            </div>
            <div className="sk-field" style={{ marginTop: 20 }}>
              <label htmlFor="kiosk-pickup-name">Name for this spot</label>
              <input id="kiosk-pickup-name" className="sk-input" value={pickup.name} onChange={(e) => setPickup((p) => ({ ...p, name: e.target.value }))} />
            </div>
            {error && <p role="alert" className="sk-error">{error}</p>}
            <div className="sk-actions">
              <button type="button" className="sk-btn sk-btn-primary" disabled={busy || pickup.lat == null || !pickup.name.trim()} onClick={savePickup}>Save my pickup spot</button>
              <button type="button" className="sk-btn sk-btn-quiet" onClick={() => setStep("done")}>Skip for now</button>
            </div>
          </div>
        )}

        {step === "done" && (
          <div className="sk-done">
            <svg className="sk-tick" viewBox="0 0 104 104" aria-hidden="true"><circle cx="52" cy="52" r="48" /><path d="M32 54l14 14 27-30" /></svg>
            <h1 className="sk-title sk-wide">You're signed up{first ? `, ${first}` : ""}</h1>
            {result?.sign_in_code && <p className="sk-lead" style={{ margin: 0 }}>Your sign-in code is <b style={{ color: "var(--sk-text)", letterSpacing: ".08em" }}>{result.sign_in_code}</b></p>}
            {result?.company_code && (
              <>
                <p className="sk-lead" style={{ margin: 0 }}>Scan to get the app on your phone</p>
                <div className="sk-qr"><JoinQrImage code={result.company_code} hotel={hotel?.name} className="h-56 w-56" /></div>
              </>
            )}
            <button type="button" className="sk-btn sk-btn-quiet" onClick={reset}>Finish</button>
          </div>
        )}
      </main>
    </div>
  );
}
