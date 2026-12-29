import BusSign from "@/components/BusSign";
import { AdMedia, useAdTurns } from "@/components/ads/AdTurns";
import { noteAdShown } from "@/lib/adViews";
import { useTabletWorkSafety } from "@/lib/nativeTabletControl";
import "./boardingShowcase.css";
import "./kioskApple.css";
import "./phoneKiosk.css";
import BusArtwork from "@/components/BusArtwork";
import BoardingPickupSign from "@/components/kiosk/BoardingPickupSign";
import CoastalCardScene from "./CoastalCardScene";
import { boardingTapWait } from "@/lib/boardingTapWait";
import useFutureAppearance from "@/hooks/useFutureAppearance";
import { TRANSIT_TIME_ZONE } from "@/lib/localTime";
import React, { useEffect, useRef, useState } from "react";
import { helperLink } from "@/lib/helperHealth";
import { httpStatus, errorData } from "@/lib/requestError";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CreditCard, QrCode, SwitchCamera, X, ChevronLeft, CheckCircle2, LogIn, LogOut, AlertCircle, Delete, MapPin, CloudUpload, PartyPopper, Bus, Users, History, ArrowUp } from "lucide-react";
import { nfcHint } from "@/lib/kioskLayout";
import { useNfcTap, reportBadgeResult } from "@/hooks/useNfcTap";
import { parseCodeQrPayload } from "@/lib/qr";
import { haversineKm, etaMinutes, formatEta } from "@/lib/geo";
import { submitSavedCheckIn, hasSavedCheckIn, queueLength, queueSyncError, isNetworkFailure, flushQueue } from "@/lib/offlineQueue";
import { noteStatus, burnOneTimeCode } from "@/lib/kioskOffline";
import { playTone } from "@/lib/kioskSound";
import { noteProblem, noteRead, noteSync } from "@/lib/boardingDiagnostics";
import { boardingDirectoryNames } from "@/lib/boardingDirectory";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import WeatherWidget from "@/components/WeatherWidget";
import QrScanner from "./QrScanner";
import SlideToUnlock from "./SlideToUnlock";
import Logo from "@/components/Logo";
import KioskConnectionBadge from "./KioskConnectionBadge";
import TabletBattery from "./TabletBattery";
import BoardingSettingsGate, { useHold } from "./BoardingSettingsGate";
import { startBoardingBluetooth, nativeBoardingBluetoothAvailable, boardingBluetoothState } from "@/lib/nativeBoardingBluetooth";
import { startSoundBoarding } from "@/lib/nativeSoundBoarding";
import { takeBleCodes, markBleCodeSeen } from "@/lib/bluetoothBoarding";
import { sendLocalCommand, helperKey } from "@/lib/tabletNetwork";

const CODE_MAX_LEN = 12;
const FLUSH_INTERVAL_MS = 15000;

function safely(read, fallback) {
  try { return read(); } catch (e) { return typeof fallback === "string" ? e.message : fallback; }
}

// Entry methods a both-way reader records by itself (tap on, again to get off).
const AUTO_METHODS = ["nfc", "qr", "sound"];

function Avatar({ name, photoUrl }) {
  // A photo that won't load (an expired link, no connection) shows initials,
  // not Android's broken-image icon with the name squeezed into the frame.
  const [failed, setFailed] = useState("");
  if (photoUrl && failed !== photoUrl) return <img src={photoUrl} alt="" onError={() => setFailed(photoUrl)} className="tt-passenger-photo w-28 h-28 rounded-2xl object-cover mx-auto shadow-lg ring-4 ring-primary/10" />;
  const initials = (name || "?").trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div aria-hidden="true" className="tt-passenger-photo w-28 h-28 rounded-2xl bg-gradient-to-br from-primary/25 to-primary/10 text-primary grid place-items-center mx-auto text-4xl font-bold shadow-lg ring-4 ring-primary/10">
      {initials}
    </div>
  );
}

// Wraps each screen so switching modes gets a soft fade+scale transition
// instead of an abrupt swap — cheap "feels designed" polish with no extra
// libraries, just tailwindcss-animate's utilities keyed on mode.
function Screen({ modeKey, className = "", children }) {
  return (
    <Card data-mode={modeKey} className="rounded-3xl shadow-xl border-border/60 overflow-hidden">
      <CardContent key={modeKey} className={`animate-in fade-in zoom-in-95 duration-300 ${className}`}>
        {children}
      </CardContent>
    </Card>
  );
}

// Holding this bar for 3 seconds asks for the bus PIN (tablet settings).
export function TopStatusBar({ device, vehicle, route, now, online, holdProps }) {
  return <header className="tt-board-header" {...holdProps}>
    <div className="tt-board-company" role="group" aria-label="Company banner">
      {device?.company_logo_url ? <img src={device.company_logo_url} alt="" /> : <Bus aria-hidden="true" />}
      <div><strong>{device?.company_name || "Bus boarding"}</strong><small>Welcome aboard</small></div>
    </div>
    <div className="tt-board-brand" aria-label="McSween Transport"><div className="tt-board-brandmark"><Logo className="h-9 w-9" /><span>McSween Transport</span></div></div>
    <div className="tt-board-trip"><BusSign text={vehicle?.name || device?.vehicle_name || "Your bus"} className="tt-board-sign" />
      {route?.name && <small>{route.name}</small>}
      <span>{now.toLocaleTimeString([], { timeZone: TRANSIT_TIME_ZONE, hour: "2-digit", minute: "2-digit" })}</span>
      <small>{now.toLocaleDateString([], { timeZone: TRANSIT_TIME_ZONE, weekday: "short", month: "short", day: "numeric" })}</small>
      <TabletBattery />
      <KioskConnectionBadge online={online} />
    </div>
  </header>;
}

// One ad at a time, taking turns (docs/ads.md); a video plays muted.
function RailAd({ ads }) {
  const ad = useAdTurns(ads, (a) => noteAdShown(a.id));
  if (!ad) return null;
  return <section className="tt-board-panel tt-board-ad-panel" aria-label="Announcement" aria-live="polite"><p>Announcements</p>
    <AdMedia ad={ad} className="tt-board-ad-media" />
    <div className="tt-board-ad"><div><strong>{ad.title}</strong>{ad.message && <small>{ad.message}</small>}</div></div>
  </section>;
}

function InfoRail({ occupancy, vehicle, nearestStop, ads, todayCount, directoryInfo, now, onList, pendingSyncCount, syncError }) {
  return <aside className="tt-board-rail" aria-label="Bus information">
    <section className="tt-board-panel tt-board-occupancy"><p><Users size={16} /> Occupancy</p>
      <strong>{occupancy}<small>{vehicle?.capacity ? " / " + vehicle.capacity : ""}</small></strong>
      <div className="tt-board-meter"><i style={{width: vehicle?.capacity ? Math.min(100, occupancy / vehicle.capacity * 100) + "%" : "0%"}} /></div>
      <span>{todayCount ?? "—"} riders today</span>
    </section>
    <section className="tt-board-panel">
      {directoryInfo?.expires ? <button type="button" onClick={onList} aria-label={"Passenger list: " + directoryInfo.count + (directoryInfo.count === 1 ? " card" : " cards")}>
        <p><CreditCard size={16} /> Passenger list</p>
        <strong>{directoryInfo.count} {directoryInfo.count === 1 ? "card" : "cards"} saved</strong>
        <small>{Date.parse(directoryInfo.expires) > now.getTime() ? "Ready for offline taps" : "Expired, connect to refresh"}</small>
        <small>Updated {new Date(directoryInfo.updated).toLocaleString([], {timeZone: TRANSIT_TIME_ZONE, month:"short", day:"numeric", hour:"numeric", minute:"2-digit"})} · See names</small>
      </button> : <><p><CreditCard size={16} /> Passenger list</p><small>Not downloaded. Connect to WiFi.</small></>}
    </section>
    <section className="tt-board-panel"><p>Local weather</p><WeatherWidget variant="hero" /></section>
    <section className="tt-board-panel"><p><MapPin size={16} /> Nearest stop</p><strong>{nearestStop?.name || "No stop location yet"}</strong>{nearestStop && <small>{formatEta(nearestStop.mins)}</small>}</section>
    <section className="tt-board-panel" role="status"><p><CloudUpload size={16} /> Saved check-ins</p><strong>{pendingSyncCount} waiting to sync</strong>{syncError && <small className="text-warning">{syncError}</small>}</section>
    <RailAd ads={ads} />
  </aside>;
}

// Speaks a short confirmation aloud on successful check-in — free, no
// hardware, and genuinely useful in a noisy boarding environment where
// someone might not be looking at the screen the instant they tap in.
function speak(text) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
  } catch { /* speech synthesis is a nice-to-have, never blocks check-in */ }
}

// The names saved on this tablet for offline card taps (no card numbers).
// Closes itself after a minute so it isn't left open for the next rider.
function PassengerListDialog({ open, onOpenChange, vehicleName }) {
  const names = open ? boardingDirectoryNames() : [];
  useEffect(() => {
    if (!open) return undefined;
    const t = setTimeout(() => onOpenChange(false), 60000);
    return () => clearTimeout(t);
  }, [open, onOpenChange]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-md overflow-hidden">
        <DialogHeader>
          <DialogTitle>Cards saved on this tablet</DialogTitle>
          <DialogDescription>{names.length} passenger{names.length === 1 ? "" : "s"} can tap in on {vehicleName || "this bus"}, even without WiFi.</DialogDescription>
        </DialogHeader>
        {names.length ? (
          <ol className="max-h-[60vh] list-none space-y-1 overflow-y-auto p-0" aria-label="Passengers with cards">
            {names.map((n, i) => <li key={`${n}-${i}`} className="rounded-lg bg-secondary/60 px-3 py-2 text-body">{n}</li>)}
          </ol>
        ) : (
          <p className="text-body-sm text-muted-foreground">No passengers with cards for this bus yet.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

// The boarding home keeps NFC, QR and code entry beside live bus information.
export default function BusBoardingKiosk({ invoke, device, directoryInfo, online, layout = "tablet" }) {
  // A validator (card reader above a small screen) uses the phone screens,
  // with a "tap above" banner.
  const validatorLayout = layout === "validator";
  // A both-way reader records card taps by itself: tap on, tap again to get off.
  const automaticNfc = !["boarding", "exit"].includes(device?.reader_mode);
  const phoneLayout = layout === "phone" || validatorLayout;
  // Where to tap: from the tablet's setting, else the layout. The tablet
  // layout keeps its own wording unless a position is set.
  const tapHint = nfcHint(layout, device?.nfc_spot);
  const customHint = phoneLayout || (device?.nfc_spot && device.nfc_spot !== "auto");
  const [qrFacing,setQrFacing]=useState("environment");
  const [fullscreenError,setFullscreenError]=useState("");
  const fullScreen=async()=>{setFullscreenError("");try{if(!document.fullscreenElement)await document.documentElement.requestFullscreen();}catch{setFullscreenError("Open the installed kiosk app for full screen, or use Add to Home Screen.");}};
  const [phoneInfo, setPhoneInfo] = useState(false);
  useFutureAppearance();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsHold = useHold(() => setSettingsOpen(true));
  const [unlocked, setUnlocked] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [mode, setMode] = useState("idle"); // idle | qr | confirm | result | badge_error
  useEffect(() => { if (mode !== "idle" && mode !== "qr") setPhoneInfo(false); }, [mode]);
  const [qrHint, setQrHint] = useState("");
  const [qrRetryAt, setQrRetryAt] = useState(0);
  const qrCooldown = Math.max(0, Math.ceil((qrRetryAt - Date.now()) / 1000));
  const [pending, setPending] = useState(null); // { staff, next_status, method, code_type }
  const [result, setResult] = useState(null); // { staff_name, status, offline?, riderNumber? }
  const [badgeError, setBadgeError] = useState("");
  const [code, setCode] = useState("");
  const [checkingCode, setCheckingCode] = useState(false);
  const [busy, setBusy] = useState(false);
  // True from the moment a card is tapped until the lookup answers, so the
  // screen reacts instantly even when the bus's connection is slow.
  const [checkingCard, setCheckingCard] = useState(false);
  // A damaged saved-check-ins list must not crash the boarding screen: the
  // error shows on the sync line and taps keep working.
  const [syncError, setSyncError] = useState(() => safely(queueSyncError, ""));
  const [pendingSyncCount, setPendingSyncCount] = useState(() => safely(queueLength, 0));
  const [vehicle, setVehicle] = useState(null);
  const [route, setRoute] = useState(null);
  const [ads, setAds] = useState([]);
  const [todayCount, setTodayCount] = useState(null);
  const [occupancy, setOccupancy] = useState(0);
  const [listOpen, setListOpen] = useState(false);
  // The reader helper stops reaching this screen when FreeKiosk's REST API
  // key or setting changes; say so instead of cards silently doing nothing.
  const [readerLink, setReaderLink] = useState(() => helperLink());
  useEffect(() => {
    const t = setInterval(() => setReaderLink(helperLink()), 30_000);
    return () => clearInterval(t);
  }, []);
  useTabletWorkSafety(device?.device_id || device?.id, mode === "idle" && !unlocked && !busy && !checkingCard &&
    !checkingCode && !pending && !settingsOpen && !listOpen && code.length === 0);
  const resetTimer = useRef(null);
  // When the current card lookup started (0 = none). A lookup that never
  // answers (weak bus signal) must not block every tap after it.
  const lookupStarted = useRef(0);
  const qrMode = useRef(mode);
  qrMode.current = mode;

  // Web NFC needs the slide-to-unlock gesture before it can scan, but a USB
  // badge reader doesn't — so with one attached, a tap works straight from the
  // attract screen too. A new tap is also taken on the confirm, welcome and
  // error screens (it replaces what's showing), so a person who walks away
  // without pressing Boarding/Exiting can't leave the reader dead for the next.
  const idleListening = true;
  const { listening: nfcListening, nfcError } = useNfcTap(
    (tag, receipt) => handleTag(tag, receipt),
    idleListening,
    { webActive: unlocked && idleListening }
  );

  useEffect(() => () => clearTimeout(resetTimer.current), []);

  // Never leave "Checking your card" up if the connection hangs: a new tap is
  // accepted again after 12 s anyway (see handleTag).
  useEffect(() => {
    if (!checkingCard) return undefined;
    const t = setTimeout(() => setCheckingCard(false), 13000);
    return () => clearTimeout(t);
  }, [checkingCard]);

  // Nobody pressed Boarding/Exiting (or closed the QR camera)? Go back to
  // the start screen on its own.
  useEffect(() => {
    if (mode !== "confirm" && mode !== "qr") return undefined;
    const t = setTimeout(() => { setUnlocked(false); setMode("idle"); setPending(null); }, mode === "confirm" ? 25000 : 60000);
    return () => clearTimeout(t);
  }, [mode, pending]);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // Retries anything queued while offline — on a timer, and immediately when
  // the browser reports connectivity is back, rather than waiting up to 15s.
  useEffect(() => {
    const tryFlush = () => {
      // A storage problem while syncing in the background is shown on the
      // sync line, never as a full-screen error that would block the next
      // passenger (that screen has no button and never cleared itself).
      flushQueue(invoke).then((sent) => { if (sent > 0) noteSync(); setPendingSyncCount(queueLength()); setSyncError(queueSyncError()); }).catch((e) => { setSyncError(e.message); });
    };
    const t = setInterval(tryFlush, FLUSH_INTERVAL_MS);
    // Also on open: check-ins saved offline before a restart go up right away.
    const first = setTimeout(tryFlush, 3000);
    window.addEventListener("online", tryFlush);
    return () => { clearInterval(t); clearTimeout(first); window.removeEventListener("online", tryFlush); };
  }, [invoke]);

  // The paired heartbeat supplies only this bus's display context.
  useEffect(() => {
    const context = device?.context;
    if (!context) return;
    setVehicle(context.vehicle || null);
    setRoute(context.route || null);
    setAds(context.ads || []);
    setOccupancy(context.occupancy || 0);
    setTodayCount(context.today_count || 0);
  }, [device?.context]);

  // This is straight-line distance to the closest stop on the vehicle's
  // assigned route, not a true "next in sequence" calculation (this app has
  // no stop-sequence tracking yet), so it's labeled "Nearest stop" rather
  // than implying route-aware precision it doesn't have.
  const nearestStop = (() => {
    if (vehicle?.current_lat == null || !route?.stops?.length) return null;
    let best = null;
    let bestKm = Infinity;
    for (const s of route.stops) {
      if (s.lat == null || s.lng == null) continue;
      const km = haversineKm(vehicle.current_lat, vehicle.current_lng, s.lat, s.lng);
      if (km < bestKm) { bestKm = km; best = s; }
    }
    return best ? { name: best.name, mins: etaMinutes(bestKm) } : null;
  })();

  const resetSoon = (ms = 2500) => {
    clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => {
      setUnlocked(false); setMode("idle"); setPending(null); setResult(null); setBadgeError(""); setCode("");
    }, ms);
  };

  // An admin regenerating this tablet's pairing code (Admin → Kiosk Tablets)
  // revokes it server-side immediately, but this tablet won't notice until
  // its next 30s heartbeat. Recognize that specific failure here so a tap in
  // the gap shows a real explanation and recovers itself, instead of a
  // confusing "badge not registered"/"code not recognized" message.
  const handleUnpaired = (e) => {
    if (e?.response?.data?.error !== "Invalid or unpaired kiosk device") return false;
    // A tap can arrive on the lock screen; show the message over it.
    setUnlocked(true);
    setBadgeError("This tablet's pairing was reset — restarting…");
    setMode("badge_error");
    setTimeout(() => window.location.reload(), 2000);
    return true;
  };

  // "Wrong bus" / "no bus yet" from the server or the saved list.
  const busMessage = (e) => {
    // 429 counts as a "network failure" for queueing, so check it first.
    if (httpStatus(e) === 429) return errorData(e).code === "CLIENT_RATE_COOLDOWN" ? errorData(e).error : /attempt/i.test(errorData(e).error || "") ? "Too many attempts. Try again in a minute." : "Server is busy. Try again in a minute.";
    if (e?.response?.data?.error === "verification_requires_connection" || isNetworkFailure(e)) return "Connect to WiFi to verify your card or code.";
    return ["wrong_bus", "no_bus", "wrong_direction", "no_active_trip"].includes(e?.response?.data?.error) ? e.response.data.message : "";
  };

  // After a card, code, QR or Bluetooth lookup: say it's already recorded,
  // record straight away on a one-direction reader, or ask getting on/off.
  // A card, QR or sound code on a both-way reader records by itself: on, then
  // off at the next one (the server or saved list says so with `automatic`).
  // Keypad codes and Bluetooth still ask.
  const presentLookup = async (item, res) => {
    noteRead(item.method);
    const automatic = res.automatic === true && AUTO_METHODS.includes(item.method);
    if (res.already) {
      setPending(item);
      setResult({ staff_name: item.staff.full_name, status: res.already.status, already: true, at: res.already.at, canSwitch: (res.reader_mode || "both") === "both" && !automatic, wait: automatic ? boardingTapWait(res.already.status, res.already.at) : "" });
      setMode("result");
      playTone("duplicate");
      speak("Already recorded");
      resetSoon(5000);
      return;
    }
    const fixed = res.reader_mode === "boarding" ? "boarded" : res.reader_mode === "exit" ? "off_board"
      : automatic && ["boarded", "off_board"].includes(res.next_status) ? res.next_status : null;
    setPending(item);
    if (fixed) { setMode("checking"); await confirmCheckIn(fixed, item, true); return; }
    setMode("confirm");
  };

  const handleTag = async (tag, receipt = {}) => {
    if (lookupStarted.current && Date.now() - lookupStarted.current < 12000) { reportBadgeResult(false, receipt); return; }
    lookupStarted.current = Date.now();
    setCheckingCard(true);
    clearTimeout(resetTimer.current);
    setResult(null);
    setBadgeError("");
    setBusy(true);
    try {
      // Recorded at the moment of the tap, however long the lookup takes.
      const occurred_at = new Date(lookupStarted.current).toISOString();
      const res = await invoke("lookup_tag", { card_tag: tag, ...(automaticNfc ? { auto_toggle: true } : {}) });
      setUnlocked(true);
      reportBadgeResult(true, receipt);
      await presentLookup({ staff: res.staff, next_status: res.next_status, method: "nfc", occurred_at, verification_grant: res.verification_grant, directory_grant:res.directory_grant, card_fingerprint:res.card_fingerprint }, res);
    } catch (e) {
      reportBadgeResult(false, receipt);
      if (handleUnpaired(e)) return;
      noteProblem(e?.response?.data?.error || (isNetworkFailure(e) ? "no_connection" : "card_lookup_failed"));
      playTone("refused");
      setUnlocked(true);
      setBadgeError(busMessage(e) || (e?.response?.data?.error === "badge_not_registered"
        ? "This card isn't registered yet. Ask an admin to issue it in Card issuing."
        : isNetworkFailure(e)
          ? "No connection, and this tablet hasn't saved the passenger list yet. Connect to WiFi once."
          : "Couldn't read that badge — try again."));
      setMode("badge_error");
      resetSoon(busMessage(e) ? 5000 : 3500);
    } finally {
      lookupStarted.current = 0;
      setCheckingCard(false);
      setBusy(false);
    }
  };

  const handleQrDecode = async (text) => {
    if (busy || mode !== "qr" || Date.now() < qrRetryAt || lookupStarted.current) return;
    const decoded = parseCodeQrPayload(text);
    if (!decoded) {
      // Anything that isn't a personal boarding code — a company join code, a
      // poster, another phone in the queue — is a code the scanner happened to
      // see, not the one being presented. Say so without leaving the camera,
      // so the scanner keeps waiting for the passenger's own code.
      setQrHint("That isn't a boarding QR. Open My Account → Bus boarding and show your permanent QR.");
      return;
    }
    lookupStarted.current = Date.now();
    setQrHint("");
    setBusy(true);
    try {
      const res = await invoke("lookup_code", { code: decoded, ...(automaticNfc ? { auto_toggle: true } : {}) });
      if (qrMode.current !== "qr") return;
      setUnlocked(true);
      await presentLookup({ staff: res.staff, next_status: res.next_status, method: "qr", code_type: res.code_type, verification_grant: res.verification_grant }, res);
    } catch (e) {
      if (qrMode.current !== "qr" || handleUnpaired(e)) return;
      // Keep the camera open on a rejected code or a connection failure.
      // Only a verified passenger should move this screen to confirmation.
      if (httpStatus(e) === 429) setQrRetryAt(Date.now() + 60000);
      setQrHint(busMessage(e) || "That QR code isn't recognized. Show your boarding QR from My Account.");
    } finally {
      lookupStarted.current = 0;
      setBusy(false);
    }
  };

  // Backup boarding over Bluetooth (Helper 1.13): a passenger's phone sends the
  // same code as their boarding QR, checked the same way, then confirmed here.
  const bleWaiting = useRef(null);
  // Sound boarding takes the same path and is recorded as "sound".
  const handleBleCode = async (text, method = "bluetooth") => {
    const decoded = parseCodeQrPayload(text);
    if (!decoded) return;
    if (busy || lookupStarted.current || !["idle", "qr"].includes(mode)) { bleWaiting.current = { text, method, at: Date.now() }; return; }
    bleWaiting.current = null;
    lookupStarted.current = Date.now();
    clearTimeout(resetTimer.current);
    setBusy(true);
    try {
      const res = await invoke("lookup_code", { code: decoded, ...(automaticNfc && method === "sound" ? { auto_toggle: true } : {}) });
      setUnlocked(true);
      await presentLookup({ staff: res.staff, next_status: res.next_status, method, code_type: res.code_type, verification_grant: res.verification_grant }, res);
    } catch (e) {
      if (handleUnpaired(e)) return;
      setUnlocked(true);
      setBadgeError(busMessage(e) || "That phone's boarding code isn't recognized. Use your card, QR or code.");
      setMode("badge_error");
      resetSoon(4000);
    } finally {
      lookupStarted.current = 0;
      setBusy(false);
    }
  };
  const bleHandler = useRef(handleBleCode);
  bleHandler.current = handleBleCode;
  useEffect(() => {
    const onCode = (e) => { if (markBleCodeSeen(e.detail)) bleHandler.current(e.detail.code); };
    window.addEventListener("tt-ble-code", onCode);
    for (const code of takeBleCodes()) bleHandler.current(code);
    return () => window.removeEventListener("tt-ble-code", onCode);
  }, []);
  // A code that arrived while the screen was busy is taken once it's free again.
  useEffect(() => {
    const waiting = bleWaiting.current;
    if (!waiting || busy || !["idle", "qr"].includes(mode)) return;
    if (Date.now() - waiting.at > 20000) { bleWaiting.current = null; return; }
    bleHandler.current(waiting.text, waiting.method);
  }, [mode, busy]);
  useEffect(() => startBoardingBluetooth(device?.vehicle_name, text => bleHandler.current(text)), [device?.vehicle_name]);
  // Sound boarding: a heard code takes the same path as a Bluetooth one.
  useEffect(() => startSoundBoarding(text => bleHandler.current(text, "sound")), []);
  // Phones show this bus's name in their Bluetooth list.
  const busName = device?.vehicle_name || "";
  useEffect(() => {
    if (!busName) return undefined;
    let done = false;
    const tell = async () => { if (nativeBoardingBluetoothAvailable() && (await boardingBluetoothState()).enabled) return; if (!done && helperKey() && (await sendLocalCommand("/ble/name", { name: busName })) === "sent") done = true; };
    tell();
    const t = setInterval(tell, 15000);
    return () => clearInterval(t);
  }, [busName]);

  const submitCode = async () => {
    if (!code || checkingCode) return;
    setCheckingCode(true);
    try {
      const res = await invoke("lookup_code", { code });
      setCode("");
      await presentLookup({ staff: res.staff, next_status: res.next_status, method: "code", code_type: res.code_type, verification_grant: res.verification_grant }, res);
    } catch (e) {
      if (handleUnpaired(e)) return;
      setBadgeError(busMessage(e) || "That code isn't recognized — check it and try again.");
      setMode("badge_error");
      resetSoon(3000);
    } finally {
      setCheckingCode(false);
    }
  };

  const confirmCheckIn = async (status, from = null, chained = false) => {
    const item = from || pending;
    if (!item || (busy && !chained)) return;
    setBusy(true);
    const payload = { expected_device_id:device.device_id||device.id, expected_company_id:device.company_id, expected_vehicle_id:device.vehicle_id, client_request_id: crypto.randomUUID(), occurred_at: item.occurred_at || new Date().toISOString(), staff_id: item.staff.id, method: item.method, code_type: item.code_type, verification_grant: item.verification_grant, directory_grant:item.directory_grant, card_fingerprint:item.card_fingerprint, status };
    try {
      const res = await submitSavedCheckIn(invoke, payload);
      // Another tap or tablet already recorded this: nothing new was added.
      if (res.duplicate) {
        noteStatus(payload.staff_id, res.record.status, res.record.boarded_at || Date.now());
        setResult({ staff_name: res.record.staff_name || item.staff.full_name, status: res.record.status, already: true, at: res.record.boarded_at, canSwitch: false });
        setMode("result");
        playTone("duplicate");
        speak("Already recorded");
        resetSoon(4000);
        return;
      }
      const record = { staff_name: res.record.staff_name, status: res.record.status, automatic: AUTO_METHODS.includes(item.method) && automaticNfc };
      noteStatus(payload.staff_id, res.record.status || status, res.record.boarded_at || payload.occurred_at);
      if (Number.isFinite(res.occupancy)) setOccupancy(res.occupancy);
      if (Number.isFinite(res.today_count)) {
        setTodayCount(res.today_count);
        if (record.status === "boarded") record.riderNumber = res.today_count;
      }
      noteSync();
      setResult(record);
      setMode("result");
      playTone(record.status === "boarded" ? "accepted" : "exit");
      speak(record.status === "boarded" ? `Welcome aboard, ${record.staff_name.split(" ")[0]}` : `See you later, ${record.staff_name.split(" ")[0]}`);
      resetSoon();
    } catch (e) {
      if (handleUnpaired(e)) return;
      // A network failure (never reached the server) doesn't have to cost
      // this person their check-in — queue it and let them walk away as if
      // it worked; a real rejection from the backend still shows the error.
      if (isNetworkFailure(e)) {
        try {
          setPendingSyncCount(queueLength());
          if (!hasSavedCheckIn(payload.client_request_id)) throw new Error("This check-in couldn't be saved on the tablet. Please try again.");
        } catch (storageError) { setBadgeError(storageError.message); setMode("badge_error"); resetSoon(5000); return; }
        noteStatus(payload.staff_id, status, payload.occurred_at);
        if (payload.code_type === "one_time") burnOneTimeCode(payload.staff_id);
        setResult({ staff_name: item.staff.full_name, status, offline: true, automatic: AUTO_METHODS.includes(item.method) && automaticNfc });
        setMode("result");
        playTone(status === "boarded" ? "accepted" : "exit");
        speak(status === "boarded" ? `Welcome aboard, ${item.staff.full_name.split(" ")[0]}` : `See you later, ${item.staff.full_name.split(" ")[0]}`);
        resetSoon();
        return;
      }
      noteProblem(e?.response?.data?.error || "check_in_failed");
      playTone("refused");
      setBadgeError(busMessage(e) || "Something went wrong checking that in — please try again.");
      setMode("badge_error");
      resetSoon(3000);
    } finally {
      setBusy(false);
    }
  };

  let actionContent;

  if ((!unlocked && mode === "idle") || mode === "qr") {
    actionContent = <section className={`tt-board-home tt-coastal-home${mode === "qr" ? " tt-board-camera-open" : ""}`} aria-label="Boarding home">
      {mode !== "qr" ? <CoastalCardScene vehicle={vehicle} readerError={nfcError} tapHint={customHint ? tapHint : { ...tapHint, title: "Tap your card to begin" }} /> : <div className="tt-board-scene">
        <div className="tt-board-welcome"><h1>Welcome aboard</h1><p>{customHint ? tapHint.title : "Tap your card to begin"}</p>{customHint && <small className="tt-board-tap-detail">{tapHint.detail}</small>}</div>
        <BusArtwork vehicle={vehicle} width={650} className="tt-board-bus" />
        <div className="tt-board-nfc"><div className="tt-board-nfc-ring"><CreditCard aria-hidden="true" /></div><strong>Card reader</strong><small>{nfcListening ? "Ready to scan" : "Tap your NFC card"}</small></div>
        {nfcError && <p className="tt-board-reader-note">{nfcError}</p>}
      </div>}
      <div className="tt-board-entry">
        <div className="tt-board-slide"><p>Prefer to use your code?</p><SlideToUnlock label="Slide to enter a code" onUnlock={() => { setUnlocked(true); setMode("idle"); }} /></div>
        <section className="tt-board-qr" aria-label="Home QR scanner">
          {mode === "qr" ? <><QrScanner compact active={qrCooldown === 0} onDecode={handleQrDecode} facingMode={phoneLayout?qrFacing:"user"} requireFacingMode={!phoneLayout} stableMs={phoneLayout?300:800} />
            <div className="tt-qr-actions">{phoneLayout&&<Button variant="outline" onClick={()=>setQrFacing(v=>v==="environment"?"user":"environment")}><SwitchCamera className="h-4 w-4" />Switch camera</Button>}
            <Button variant="secondary" onClick={() => {setMode("idle"); setUnlocked(false); setQrHint("");}}><X className="h-4 w-4" />Close camera</Button></div>
            {qrCooldown > 0 && <p role="status">Scanning paused. Try again in {qrCooldown} seconds with your boarding QR.</p>}
            {busy ? <p role="status">Checking your code…</p> : qrHint && <p role="status">{qrHint}</p>}
          </> : <button type="button" className="tt-board-qr-start" onClick={() => {clearTimeout(resetTimer.current); setQrHint(""); setMode("qr");}}><QrCode aria-hidden="true" /><span><strong>Scan QR code</strong><small>Show your boarding QR to the camera</small></span></button>}
        </section>
      </div>
    </section>;
  } else if (mode === "confirm" && pending) {
    // Highlight the suggested action while keeping both existing choices.
    const boarding = pending.next_status === "boarded";
    actionContent = (
      <Screen modeKey="confirm" className="p-8 text-center space-y-4">
        <div className="tt-board-id-layout">
          <Avatar name={pending.staff.full_name} photoUrl={pending.staff.photo_url} />
          <div><p className="tt-board-id-label">Passenger identification</p><p className="tt-board-id-name">{pending.staff.full_name}</p><p className="tt-board-id-bus">Passenger · {device?.vehicle_name || "This bus"}</p></div>
        </div>
        <p className="text-base text-muted-foreground">
          {boarding ? "You're not on this bus yet." : `You're recorded as being on ${device?.vehicle_name || "this bus"}.`}
        </p>
        <p className="text-sm text-muted-foreground">Are you boarding or exiting?</p>
        <div className="flex gap-3">
          <Button variant={boarding ? "default" : "outline"} className="flex-1 h-28 flex-col gap-1.5 rounded-2xl text-lg" onClick={() => confirmCheckIn("boarded")} disabled={busy}><LogIn className="w-9 h-9" /><span>Boarding</span></Button>
          <Button variant={boarding ? "outline" : "default"} className="flex-1 h-28 flex-col gap-1.5 rounded-2xl text-lg" onClick={() => confirmCheckIn("off_board")} disabled={busy}><LogOut className="w-9 h-9" /><span>Exiting</span></Button>
        </div>
        <Button variant="ghost" onClick={() => { setUnlocked(false); setMode("idle"); setPending(null); }}>Cancel</Button>
      </Screen>
    );
  } else if (mode === "checking" && pending) {
    // The card was read; the boarding isn't recorded until this finishes.
    actionContent = <CoastalCardScene checking vehicle={vehicle} />;
  } else if (mode === "result" && result?.already) {
    // A repeat tap: nothing new is recorded; offer the other direction only
    // where the rider is asked (both-way readers).
    const on = result.status === "boarded";
    const when = result.at ? new Date(result.at).toLocaleTimeString([], { timeZone: TRANSIT_TIME_ZONE, hour: "numeric", minute: "2-digit" }) : "";
    actionContent = (
      <Screen modeKey="already" className="p-10 text-center space-y-4">
        <div className="mx-auto w-20 h-20 rounded-full bg-secondary grid place-items-center"><History className="w-11 h-11 text-foreground" aria-hidden="true" /></div>
        <p role="status" className="text-3xl font-bold">Already recorded</p>
        <p className="text-base text-muted-foreground">{result.staff_name.split(" ")[0]}, you {on ? "boarded" : "got off"}{when ? ` at ${when}` : ""}. Nothing else to do.</p>
        {result.wait && <p className="text-sm text-muted-foreground">{result.wait}</p>}
        {result.canSwitch && pending && (
          <Button variant="outline" className="h-14 rounded-2xl text-lg" onClick={() => confirmCheckIn(on ? "off_board" : "boarded")} disabled={busy}>
            {on ? <LogOut className="w-6 h-6" /> : <LogIn className="w-6 h-6" />} {on ? "I'm getting off" : "I'm getting on"}
          </Button>
        )}
      </Screen>
    );
  } else if (mode === "result" && result) {
    const boarded = result.status === "boarded";
    actionContent = (
      <Card className={`rounded-3xl shadow-xl border-border/60 overflow-hidden bg-gradient-to-b ${boarded ? "from-success/15" : "from-info/15"} to-transparent`}>
        <CardContent key="result" className="p-10 text-center space-y-4 animate-in fade-in zoom-in-90 duration-500">
          {boarded && (
            <div className="flex justify-center -mb-2">
              <BusArtwork vehicle={vehicle} width={220} className="h-32 tt-bus-arrive" />
            </div>
          )}
          <div className="flex items-center justify-center gap-3">
            <div className={`w-24 h-24 rounded-full grid place-items-center ${boarded ? "bg-success/15" : "bg-info/15"} animate-in zoom-in spin-in-6 duration-500`}>
              <CheckCircle2 className={`w-14 h-14 ${boarded ? "text-success" : "text-info"}`} />
            </div>
            
          </div>
          <p role="status" className="text-3xl font-bold">{boarded ? `Welcome aboard, ${result.staff_name.split(" ")[0]}!` : `See you later, ${result.staff_name.split(" ")[0]}!`}</p>
          <p className="text-base font-semibold">{boarded ? "Boarding recorded" : "Exit recorded"}</p>
          {boarded && result.automatic && <p className="text-sm text-muted-foreground">Check in the same way again when you get off.</p>}
          {boarded && result.riderNumber > 0 && (
            <p className="text-sm font-medium text-primary flex items-center justify-center gap-1.5">
              <PartyPopper className="w-4 h-4" /> You're rider #{result.riderNumber} today!
            </p>
          )}
          {result.offline && (
            <p className="text-xs text-muted-foreground flex items-center justify-center gap-1.5">
              <CloudUpload className="w-3.5 h-3.5" /> Saved offline — will sync automatically
            </p>
          )}
        </CardContent>
      </Card>
    );
  } else if (mode === "badge_error") {
    actionContent = (
      <Screen modeKey="badge_error" className="p-10 text-center space-y-4">
        <div className="mx-auto w-20 h-20 rounded-full bg-destructive/10 grid place-items-center">
          <AlertCircle className="w-11 h-11 text-destructive" />
        </div>
        <p role="alert" className="text-base text-muted-foreground">{badgeError}</p>
      </Screen>
    );
  } else {
    const press = (d) => setCode(prev => prev.length < CODE_MAX_LEN ? prev + d : prev);
    actionContent = <Screen modeKey="idle" className="tt-board-keypad p-5 text-center space-y-3">
      <Button variant="ghost" onClick={() => {setUnlocked(false); setCode(""); setMode("idle");}}><ChevronLeft size={18} /> Back</Button>
      <h1 className="text-xl font-bold">Enter your boarding code</h1>
        <div className="space-y-3">
          <div className="flex flex-wrap justify-center gap-1 max-w-xs mx-auto">
            {Array.from({ length: Math.max(code.length, 4) }).map((_, i) => (
              <div key={i} className={`w-10 h-12 lg:w-11 lg:h-14 [@media(max-height:700px)]:!h-10 rounded-xl border-2 grid place-items-center text-xl lg:text-2xl font-bold transition-colors ${i < code.length ? "border-primary bg-primary/5" : "border-border"}`}>
                {i < code.length ? "•" : ""}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2 max-w-xs mx-auto">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
              <Button key={d} variant="outline" className="h-14 [@media(max-height:700px)]:h-11 text-xl rounded-2xl" onClick={() => press(d)} disabled={checkingCode}>{d}</Button>
            ))}
            <Button variant="outline" className="h-14 [@media(max-height:700px)]:h-11 rounded-2xl" onClick={() => setCode("")} disabled={checkingCode}>Clear</Button>
            <Button variant="outline" className="h-14 [@media(max-height:700px)]:h-11 text-xl rounded-2xl" onClick={() => press("0")} disabled={checkingCode}>0</Button>
            <Button variant="outline" className="h-14 [@media(max-height:700px)]:h-11 rounded-2xl" onClick={() => setCode((prev) => prev.slice(0, -1))} disabled={checkingCode} aria-label="Delete last digit">
              <Delete className="w-5 h-5" aria-hidden="true" />
            </Button>
          </div>
          <Button className="w-full max-w-xs mx-auto h-12 text-base rounded-2xl" onClick={submitCode} disabled={!code || checkingCode} disabledReason={!code ? "Enter your code first" : undefined}>
            {checkingCode ? "Checking…" : "Submit code"}
          </Button>
        </div>

    </Screen>;
  }

  return <div data-layout={layout} data-nfc-spot={tapHint.where} className={`tt-boarding-future tt-boarding-showcase${phoneLayout ? " tt-kiosk-phone" : ""}${validatorLayout ? " tt-kiosk-validator" : ""}${phoneInfo ? " tt-kiosk-phone-info" : ""}`}>
    {validatorLayout && <p className="tt-validator-tap" role="note"><ArrowUp aria-hidden="true" />Tap card above</p>}
    <TopStatusBar device={device} vehicle={vehicle} route={route} now={now} online={online} holdProps={settingsHold} />
    <BoardingSettingsGate open={settingsOpen} onClose={() => setSettingsOpen(false)} deviceId={device?.device_id || device?.id} invoke={invoke} device={device} online={online} onFullScreen={phoneLayout ? fullScreen : null} />
    <PassengerListDialog open={listOpen} onOpenChange={setListOpen} vehicleName={device?.vehicle_name} />
    {readerLink === "lost" && <div className="tt-board-reader-warning" role="alert"><strong>Card reader isn't connected to this screen.</strong> Use your code on the keypad instead.<small>Staff: run Update in the tablet setup tool for this tablet.</small></div>}
    {phoneLayout && <nav className="tt-phone-kiosk-nav" aria-label="Phone kiosk">
      <button type="button" aria-pressed={!phoneInfo && mode === "idle" && !unlocked} onClick={() => { setPhoneInfo(false); setMode("idle"); setUnlocked(false); }}><CreditCard />Tap card</button>
      <button type="button" aria-pressed={!phoneInfo && mode === "idle" && unlocked} onClick={() => { setPhoneInfo(false); setMode("idle"); setUnlocked(true); }}><LogIn />Enter code</button>
      <button type="button" aria-pressed={!phoneInfo && mode === "qr"} onClick={() => { setPhoneInfo(false); setMode("qr"); setUnlocked(false); }}><QrCode />Scan QR</button>
      <button type="button" aria-pressed={phoneInfo} onClick={() => setPhoneInfo(value => !value)}><Bus />Bus info</button>
    </nav>}
    {phoneLayout&&<div className="tt-phone-kiosk-tools"><button type="button" onClick={()=>setSettingsOpen(true)}>Tablet &amp; reader</button>{fullscreenError&&<p role="status">{fullscreenError}</p>}</div>}
    <BoardingPickupSign device={device} enabled={mode === "idle" && !busy && !checkingCard} />
    <main className="tt-board-layout"><div className="tt-board-action">{actionContent}</div>
      <InfoRail occupancy={occupancy} vehicle={vehicle} nearestStop={nearestStop} ads={ads} todayCount={todayCount} directoryInfo={directoryInfo} now={now} onList={() => setListOpen(true)} pendingSyncCount={pendingSyncCount} syncError={syncError} />
    </main>
    {checkingCard && <div className="tt-coastal-check-overlay" role="status"><CoastalCardScene checking vehicle={vehicle} /></div>}
  </div>;
}
