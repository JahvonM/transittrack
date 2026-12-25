import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { ArrowRight, Camera, Check, Hand, Hourglass, Loader2, Lock, MapPin, RotateCcw, Smartphone, X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { JoinQrImage } from "@/components/admin/signup/SignupDialogs";
import { companyJoinUrl } from "@/lib/companyJoin";
import { DONE_MS, IDLE_MS, KIOSK_KEY, CHECK_MS, smallPhoto, PICKUP_STARTERS, POLL_MS, VIDEO_AFTER_MS, VIDEO_LINKS_MS, emailHelp, liveDraft, looksLikeEmail, readKiosk, screenChanged, signInLink } from "@/lib/signupKiosk";
import useHomeScreenApp from "@/hooks/useHomeScreenApp";
import { homeScreenPage } from "@/lib/homeScreenPages";
import { siteOrigin } from "@/lib/appOrigin";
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
const STEPS = [["details", "Details"], ["codes", "Codes"], ["photo", "Photo"], ["pickup", "Pickup"]];
const ORDER = ["details", "waiting", "codes", "photo", "pickup", "done"];

function Brand({ className = "sk-brand" }) {
  return <p className={`${className} sk-wide`}>McSween <span>Transport</span></p>;
}

// "Call the desk": the admin's screen marks this iPad until they answer it.
function HelpButton({ help, onHelp, className = "" }) {
  return help ? (
    <button type="button" className={`sk-help sk-help-on ${className}`} onClick={() => onHelp(false)} aria-label="Someone from the desk is coming. Tap to cancel">
      <span className="sk-help-dot" aria-hidden="true" />Someone is coming<X className="h-4 w-4" aria-hidden="true" />
    </button>
  ) : (
    <button type="button" className={`sk-help ${className}`} onClick={() => onHelp(true)}><Hand className="h-5 w-5" aria-hidden="true" />Call the desk</button>
  );
}

function Top({ hotel, step, help, onHelp, photo = false }) {
  const at = ORDER.indexOf(step);
  const steps = STEPS.filter(([id]) => photo || id !== "photo");
  return (
    <header className="sk-top">
      <Brand />
      {hotel?.name && <p className="sk-hotel">{hotel.name}</p>}
      {onHelp && <HelpButton help={help} onHelp={onHelp} />}
      {at >= 0 && (
        <ol className="sk-steps" aria-label="Sign-up steps">
          {steps.map(([id, label], i) => (
            <li key={id} aria-current={id === step || (step === "waiting" && id === "details") ? "step" : undefined} className={at > ORDER.indexOf(id) ? "done" : undefined}><b aria-hidden="true">{i + 1}</b><span>{label}</span></li>
          ))}
        </ol>
      )}
    </header>
  );
}

// A code that arrives a character at a time.
function Code({ value, small = false }) {
  return (
    <div className={`sk-code${small ? " sk-code-sm" : ""}`} aria-label={value} role="text" style={{ "--chars": Math.max(4, String(value || "").length) }}>
      {[...String(value || "")].map((ch, i) => <span key={i} aria-hidden="true" style={{ animationDelay: `${120 + i * 45}ms` }}>{ch}</span>)}
    </div>
  );
}

// A QR for a link, drawn on the iPad.
function LinkQr({ link, label, size = 220 }) {
  const [png, setPng] = useState("");
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(link, { width: size * 2, margin: 1 }).then((v) => { if (live) setPng(v); }).catch(() => { if (live) setPng(""); });
    return () => { live = false; };
  }, [link, size]);
  return <div className="sk-qr sk-pop">{png ? <img src={png} alt={label} width={size} height={size} /> : <div style={{ width: size, height: size }} />}</div>;
}

// Their rider card fills in as they type.
function RiderCard({ form, hotel }) {
  const words = form.name.trim().split(/\s+/).filter(Boolean);
  const initials = words.length ? (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase() : "";
  return (
    <div className="sk-rider" aria-hidden="true">
      <span className={`sk-avatar${initials ? " sk-avatar-on" : ""}`} key={initials}>{initials || <Smartphone className="h-7 w-7" />}</span>
      <span>
        <b>{form.name.trim() || "Your name"}</b>
        <small>{hotel?.name ? `${hotel.name} staff` : "Staff rider"}{form.employee_id.trim() ? ` · ${form.employee_id.trim()}` : ""}</small>
      </span>
      <span className="sk-rider-tag">Staff bus</span>
    </div>
  );
}

// Paper that falls when they finish.
const CONFETTI = Array.from({ length: 28 }, (_, i) => ({ left: (i * 37) % 100, delay: (i % 7) * 90, color: ["#9fd2f0", "#f2f6f9", "#ffd479", "#ff9f8a"][i % 4], turn: (i % 2 ? 1 : -1) * (180 + (i * 23) % 360) }));
function Confetti() {
  return <div className="sk-confetti" aria-hidden="true">{CONFETTI.map((c, i) => <i key={i} style={{ left: `${c.left}%`, animationDelay: `${c.delay}ms`, background: c.color, "--turn": `${c.turn}deg` }} />)}</div>;
}

// The done screen counts down to the start.
function Countdown({ onEnd }) {
  const [left, setLeft] = useState(Math.round(DONE_MS / 1000));
  useEffect(() => { const id = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000); return () => clearInterval(id); }, []);
  useEffect(() => { if (left === 0) onEnd(); }, [left, onEnd]);
  const remaining = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  return (
    <span className="sk-countdown">
      <svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16" style={{ animationDuration: `${DONE_MS}ms` }} /></svg>
      Back to the start in {remaining}
    </span>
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

// While nobody is using it: the hotel's videos, one after another (one video
// loops), silent. iPad Safari plays a video by itself only when it is muted
// in the page itself, so muted is also set on the element (React only sets
// the property) and play() is asked for again once it can play. If the iPad
// still won't (Low Power Mode), the welcome screen stays in view behind.
// A tap starts a sign-up.
function IdleVideos({ videos, onTap }) {
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const ref = useRef(null);
  const video = videos[i % videos.length];
  const one = videos.length === 1;
  useEffect(() => {
    const v = ref.current;
    if (!v) return undefined;
    v.muted = true; v.defaultMuted = true;
    v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", "");
    const go = () => { try { v.play()?.catch?.(() => {}); } catch { /* the iPad said no */ } };
    go();
    v.addEventListener("canplay", go);
    return () => v.removeEventListener("canplay", go);
  }, [i, video.url]);
  const next = () => { if (!one) { setPlaying(false); setI((n) => n + 1); } };
  return (
    <button type="button" onClick={onTap} className={`sk-video${playing ? " sk-video-on" : ""}`} aria-label="Tap to sign up">
      <video ref={ref} key={`${i}-${video.url}`} src={video.url} autoPlay muted playsInline loop={one} preload="auto"
        onPlaying={() => setPlaying(true)} onEnded={next} onError={next} />
      <span>Tap to sign up for your staff bus</span>
    </button>
  );
}

export default function SignupKiosk() {
  // Added to the iPad's Home Screen, it opens straight here, full screen with
  // no Safari bars (signup.webmanifest).
  useHomeScreenApp(homeScreenPage("/kiosk/signup"));
  const [kiosk, setKiosk] = useState(() => readKiosk());
  const [hotel, setHotel] = useState(null);
  const [screen, setScreen] = useState(null);
  const [step, setStep] = useState("welcome"); // welcome | details | codes | pickup | done
  const [form, setForm] = useState(EMPTY);
  const [result, setResult] = useState(null);
  const [pickup, setPickup] = useState({ lat: null, lng: null, name: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [help, setHelp] = useState(false);
  const [open, setOpen] = useState(true);
  const [refused, setRefused] = useState(false);
  const [photo, setPhoto] = useState("");
  const seenScreen = useRef(null);
  const lastTouch = useRef(Date.now());
  const lastStart = useRef(null);
  const [videos, setVideos] = useState([]);
  const [idleVideo, setIdleVideo] = useState(false);
  const videoKey = useRef(null);
  const videoFetched = useRef(0);

  const call = useCallback(async (action, extra = {}) => (await base44.functions.invoke("signupKiosk", { action, ...kiosk, ...extra })).data, [kiosk]);
  const reset = useCallback(() => { setStep("welcome"); setForm(EMPTY); setResult(null); setPickup({ lat: null, lng: null, name: "" }); setError(""); setHelp(false); setRefused(false); setPhoto(""); }, []);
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
        setOpen(data.open !== false);
        // "Back to start" from the admin clears whoever was half-way through.
        if (data.screen?.kind === "start" && screenChanged(lastStart.current, data.screen)) reset();
        if (data.screen?.kind === "start") lastStart.current = data.screen.at;
        // Whatever the admin puts on screen answers a call for help.
        if (data.screen?.at && data.screen.at !== seenScreen.current) { if (seenScreen.current !== null) setHelp(false); seenScreen.current = data.screen.at; }
        if (seenScreen.current === null) seenScreen.current = data.screen?.at || "";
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
    const id = setTimeout(() => { call("live", liveDraft(step, form, pickup, help)).catch(() => {}); }, 400);
    return () => clearTimeout(id);
  }, [kiosk, call, step, form, pickup, help]);

  // Walked away: clear their details for the next person.
  useEffect(() => {
    const touch = () => { lastTouch.current = Date.now(); };
    window.addEventListener("pointerdown", touch); window.addEventListener("keydown", touch); window.addEventListener("input", touch);
    const id = setInterval(() => { if (step !== "welcome" && Date.now() - lastTouch.current > IDLE_MS) reset(); }, 5000);
    return () => { window.removeEventListener("pointerdown", touch); window.removeEventListener("keydown", touch); window.removeEventListener("input", touch); clearInterval(id); };
  }, [step, reset]);
  // Nobody using it: the videos start, on the welcome screen only.
  useEffect(() => {
    if (step !== "welcome" || !videos.length) { setIdleVideo(false); return undefined; }
    const id = setInterval(() => { if (Date.now() - lastTouch.current > VIDEO_AFTER_MS) setIdleVideo(true); }, 2000);
    return () => clearInterval(id);
  }, [step, videos.length]);

  // Waiting for the desk to approve them: ask every few seconds.
  useEffect(() => {
    if (step !== "waiting" || !result?.person_ref) return undefined;
    let stop = false;
    const id = setInterval(async () => {
      try {
        const data = await call("check", { person_ref: result.person_ref });
        if (stop || data.waiting) return;
        if (data.refused) { setRefused(true); return; }
        setResult(data); setStep("codes");
      } catch (e) { if (!stop && e?.response?.data?.code === "GONE") reset(); }
    }, CHECK_MS);
    return () => { stop = true; clearInterval(id); };
  }, [step, result?.person_ref, call, reset]);

  if (!kiosk) return <Connect onPaired={paired} />;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const register = async (e) => {
    e.preventDefault();
    setBusy(true); setError("");
    try { const data = await call("register", form); setResult(data); setStep(data.waiting ? "waiting" : "codes"); }
    catch (err) { if (err?.response?.data?.code === "DAY_CLOSED") setOpen(false); setError(errorText(err, "That didn't save. Check your details and try again.")); }
    finally { setBusy(false); }
  };
  const savePickup = async () => {
    setBusy(true); setError("");
    try { await call("pickup", { person_ref: result.person_ref, pickup_name: pickup.name, pickup_lat: pickup.lat, pickup_lng: pickup.lng }); setStep("done"); }
    catch (err) { setError(errorText(err, "That didn't save. Try again.")); }
    finally { setBusy(false); }
  };
  const takePhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true); setError("");
    try {
      const data = await smallPhoto(file);
      await call("photo", { person_ref: result.person_ref, photo_data: data });
      setPhoto(data);
    } catch (err) { setError(errorText(err, "That photo didn't save. Try again.")); }
    finally { setBusy(false); }
  };
  const afterCodes = () => setStep(result?.photo ? "photo" : "pickup");
  const mail = emailHelp(form.email);
  const valid = { name: form.name.trim().length > 1, email: looksLikeEmail(form.email), phone: form.phone.replace(/\D/g, "").length >= 7, employee_id: !!form.employee_id.trim() };
  const first = form.name.trim().split(/\s+/)[0] || "";
  const overlays = (
    <>
      <AdminScreen screen={screen} hotel={hotel} />
      {idleVideo && open && step === "welcome" && videos.length > 0 && <IdleVideos videos={videos} onTap={() => { lastTouch.current = Date.now(); setIdleVideo(false); setStep("details"); }} />}
    </>
  );

  if (step === "welcome") return (
    <div className="sk-root">
      {overlays}
      <button type="button" className="sk-welcome" onClick={() => { if (open) setStep("details"); }} aria-disabled={!open || undefined}>
        <Brand className="sk-welcome-brand" />
        <span className="sk-welcome-copy sk-enter">
          <span className="sk-title sk-wide" style={{ display: "block" }}>Get your staff bus</span>
          <span className="sk-welcome-lead">Sign up for the bus to and from work. It takes about two minutes</span>
          {open ? <span className="sk-btn sk-btn-primary sk-pulse">Start <ArrowRight className="h-6 w-6" aria-hidden="true" /></span>
            : <span className="sk-closed" role="status"><Lock className="h-5 w-5" aria-hidden="true" />Sign-up isn't open right now. Please see the desk</span>}
          <span className="sk-how">
            {["Your details", "Your codes", "Your pickup spot"].map((t, i) => <span key={t} style={{ animationDelay: `${600 + i * 140}ms` }}><b>{i + 1}</b>{t}</span>)}
          </span>
        </span>
        <img className="sk-van" src="/images/mcsween-van-cut.webp" alt="" />
        {hotel?.name && <span className="sk-welcome-hotel">{hotel.name} staff</span>}
      </button>
      <HelpButton help={help} onHelp={setHelp} className="sk-help-corner" />
    </div>
  );

  return (
    <div className="sk-root">
      {overlays}
      <Top hotel={hotel} step={step} help={help} onHelp={setHelp} photo={!!result?.photo} />
      <main className="sk-main sk-enter" key={step}>
        {step === "details" && (
          <form onSubmit={register}>
            <h1 className="sk-title sk-wide">Your details</h1>
            <p className="sk-lead">So your company knows who is riding</p>
            <RiderCard form={form} hotel={hotel} />
            {[["name", "Full name", "text", "name"], ["email", "Email address", "email", "email"], ["phone", "Phone number", "tel", "tel"], ["employee_id", "Staff number, if you have one", "text", "off"]].map(([k, label, type, auto]) => (
              <div key={k} className="sk-field">
                <label htmlFor={`kiosk-${k}`}>{label}</label>
                <span className="sk-input-wrap">
                  <input id={`kiosk-${k}`} className="sk-input" type={type} autoComplete={auto} value={form[k]} onChange={set(k)} required={k === "name" || k === "email"}
                    autoCapitalize={k === "email" ? "none" : undefined} spellCheck={k === "email" ? false : undefined} />
                  {valid[k] && <Check className="sk-ok" aria-hidden="true" />}
                </span>
                {k === "email" && (mail.endings.length > 0 || mail.fix) && (
                  <span className="sk-chips">
                    {mail.fix && <button type="button" className="sk-chip sk-chip-fix" onClick={() => setForm((f) => ({ ...f, email: mail.fix }))}>Did you mean {mail.fix}?</button>}
                    {mail.endings.map((v) => <button key={v} type="button" className="sk-chip" onClick={() => setForm((f) => ({ ...f, email: v }))}>@{v.split("@")[1]}</button>)}
                  </span>
                )}
              </div>
            ))}
            {error && <p role="alert" className="sk-error">{error}</p>}
            <div className="sk-actions">
              <button type="submit" className="sk-btn sk-btn-primary" disabled={busy}>{busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}Next</button>
              <button type="button" className="sk-btn sk-btn-quiet" onClick={reset}>Start again</button>
            </div>
          </form>
        )}

        {step === "waiting" && (
          <div className="sk-wait" aria-live="polite">
            {refused ? (
              <>
                <X className="sk-wait-icon" aria-hidden="true" />
                <h1 className="sk-title sk-wide">Please see the desk</h1>
                <p className="sk-lead">The desk couldn't approve this sign-up here. Someone there will help you</p>
                <div className="sk-actions"><button type="button" className="sk-btn sk-btn-primary" onClick={reset}><RotateCcw className="h-5 w-5" aria-hidden="true" />Start again</button></div>
              </>
            ) : (
              <>
                <Hourglass className="sk-wait-icon sk-wait-turn" aria-hidden="true" />
                <h1 className="sk-title sk-wide">{first ? `One moment, ${first}` : "One moment"}</h1>
                <p className="sk-lead">The desk is checking your details. Your codes show here as soon as they approve you</p>
                <div className="sk-actions"><button type="button" className="sk-btn sk-btn-quiet" onClick={reset}>Cancel</button></div>
              </>
            )}
          </div>
        )}

        {step === "photo" && (
          <div>
            <h1 className="sk-title sk-wide">Add your photo</h1>
            <p className="sk-lead">So the driver knows you. Hold the iPad at face height and smile</p>
            <div className="sk-photo">
              {photo ? <img src={photo} alt="Your photo" /> : <Camera className="h-14 w-14" aria-hidden="true" />}
            </div>
            <label className={`sk-btn sk-btn-primary${busy ? " sk-btn-busy" : ""}`} style={{ marginTop: 20 }}>
              {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Camera className="h-6 w-6" aria-hidden="true" />}{photo ? "Take it again" : "Take my photo"}
              <input type="file" accept="image/*" capture="user" className="sr-only" onChange={takePhoto} disabled={busy} aria-label="Take my photo" />
            </label>
            {error && <p role="alert" className="sk-error">{error}</p>}
            <div className="sk-actions">
              <button type="button" className="sk-btn sk-btn-primary" disabled={busy} onClick={() => { setError(""); setStep("pickup"); }}><MapPin className="h-6 w-6" aria-hidden="true" />{photo ? "Next: your pickup spot" : "Skip"}</button>
            </div>
          </div>
        )}

        {step === "codes" && result && (
          <div>
            <h1 className="sk-title sk-wide">{first ? `Thanks, ${first}` : "Thanks"}</h1>
            <p className="sk-lead">Take a photo of this, or write it down</p>
            <div className="sk-pass">
              {result.sign_in_code ? (
                <div className="sk-pass-row">
                  <div>
                    <small>Your sign-in code</small>
                    <Code value={result.sign_in_code} />
                    <p>On your phone open the app, tap <b>I have a sign-up code</b> and type it. It works once, for 7 days</p>
                  </div>
                  <figure className="sk-scan">
                    <LinkQr link={signInLink(siteOrigin(), result.sign_in_code)} label="QR code to sign in on your phone" size={168} />
                    <figcaption>Or scan with your phone camera to sign in now</figcaption>
                  </figure>
                </div>
              ) : (
                <div>
                  <small>{result.existing ? "You already have an account" : "Your account"}</small>
                  <p>{result.existing ? <>Sign in on your phone with <b>{form.email}</b></> : <>Make your account on your phone with <b>{form.email}</b></>}. You're on the hotel's list already</p>
                </div>
              )}
              {result.company_code && (
                <div className="sk-pass-row">
                  <div>
                    <small>Company code</small>
                    <Code value={result.company_code} small />
                    <p>If the app asks for your company code, type this</p>
                  </div>
                  <figure className="sk-scan">
                    <LinkQr link={companyJoinUrl(result.company_code)} label={`QR code to join ${hotel?.name || "your company"}`} size={168} />
                    <figcaption>Or scan to join {hotel?.name || "your company"} in the app</figcaption>
                  </figure>
                </div>
              )}
            </div>
            <div className="sk-actions">
              <button type="button" className="sk-btn sk-btn-primary" onClick={afterCodes}>{result?.photo ? <><Camera className="h-6 w-6" aria-hidden="true" />Next: your photo</> : <><MapPin className="h-6 w-6" aria-hidden="true" />Next: your pickup spot</>}</button>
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
              <span className="sk-chips" aria-label="Quick names">
                {PICKUP_STARTERS.map((t) => <button key={t} type="button" className={`sk-chip${pickup.name.startsWith(t) ? " sk-chip-on" : ""}`} onClick={() => { setPickup((p) => ({ ...p, name: `${t} ` })); document.getElementById("kiosk-pickup-name")?.focus(); }}>{t}</button>)}
              </span>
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
            <Confetti />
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
            <Countdown onEnd={reset} />
          </div>
        )}
      </main>
    </div>
  );
}
