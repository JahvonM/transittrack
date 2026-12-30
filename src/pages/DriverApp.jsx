import TextSizePicker from "@/components/TextSizePicker";
import { showPaperWarnings } from "@/lib/paperWarnings";
import { stopBackgroundGps } from "@/lib/driverBackground";
import { useTabletWorkSafety } from "@/lib/nativeTabletControl";
import { driverWorkSafe } from "@/lib/driverWorkSafety";
import "@/components/driver/driverPortrait.css";
import "@/components/driver/driverLandscape.css";
import "@/components/driver/driverApple.css";
import useDriverLandscape from "@/hooks/useDriverLandscape";
import { DriverKioskHeader, DriverKioskMore, DriverKioskPassengers, DriverKioskHistory } from "@/components/driver/DriverPortraitPanels";
import { directionView, tripDirection } from "@/lib/driverDirection";
import TripDirectionControl from "@/components/driver/TripDirectionControl";
import useFutureAppearance from "@/hooks/useFutureAppearance";
import CompanyBanner from "@/components/CompanyBanner";
import { ReportAppProblemButton } from "@/components/support/ReportAppProblem";
import DriverDocumentsViewer from "@/components/driver/DriverDocumentsViewer";
import { saveDeviceToken, forgetDeviceToken } from "@/lib/deviceAuth";
import { forgetPin } from '@/lib/offlinePin';
import ErrorState from '@/components/system/ErrorState';
import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { isDriverStoreInstall, rememberTabletMode } from "@/lib/kioskApp";
import { pairingPath, screenForCode } from "@/lib/tabletPairing";
import useNoPageZoom from "@/hooks/useNoPageZoom";
import JourneyLoading from "@/components/JourneyLoading";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { useDriverSession, clearDriverSessionCache, patchDriverSession } from "@/hooks/useDriverSession";
import { shiftAction } from "@/lib/driverShift";
import { requestPushToken, onForegroundMessage } from "@/lib/firebase";
import { useKeepAwake } from "@/hooks/useKeepAwake";
import { useBlockOtherSites, DRIVER_ALLOWED } from "@/lib/kioskLinkLock";
import DriverPairing from "@/components/driver/DriverPairing";
import ChooseBus from "@/components/driver/ChooseBus";
import SwitchBus from "@/components/driver/SwitchBus";
import { isOwnDevice, needsBusChoice, busChoiceMessage, forgetBusAccess, canSwitchBus, knownBus, rememberBus } from "@/lib/driverOwnDevice";
import DriverGreeting from "@/components/driver/DriverGreeting";
import PinGate from "@/components/driver/PinGate";
import PhoneUnlock from "@/components/driver/PhoneUnlock";
import { DriverInspectionRunner, DueInspectionsBanner, DriverInspectionList, SentInspectionPrompt, readLocalDone, markLocalDone } from "@/components/driver/DriverInspection";
import { dueFor, dueNow, sentAndPending, dueAtTime } from "@/lib/driverInspections";
import DriverTrackingDashboard from "@/components/driver/DriverTrackingDashboard";
import DriverFuelSheet from "@/components/driver/DriverFuelSheet";
import DriverChats from "@/components/driver/DriverChats";
import DriverMessageAlert from "@/components/driver/DriverMessageAlert";
import NewCheckInAlert from "@/components/driver/NewCheckInAlert";
import JobAlert from "@/components/driver/JobAlert";
import useJobAlerts from "@/hooks/useJobAlerts";
import DriverDevicePanel from "@/components/driver/DriverDevicePanel";
import DriverTrips from "@/components/DriverTrips";
import ShiftCard from "@/components/driver/ShiftCard";
import SafetyStandardsContent from "@/components/SafetyStandardsContent";
import { AlertCircle, AlertTriangle, ArrowLeft, Fuel, LayoutGrid, Navigation, Users, MapPinned, MessageCircle } from "lucide-react";
import DriverStops from "@/components/driver/screens/DriverStops";
import DriverMessages from "@/components/driver/screens/DriverMessages";
import StaffRouteList from "@/components/driver/StaffRouteList";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { idleFor, useTabletUpdates } from "@/lib/tabletUpdate";
import { applyAdminGpsChoice } from "@/lib/driverGps";
import { rememberUnlockDay, forgetUnlockDay, unlockDayMarked, localDayKey } from "@/lib/localDay";
import HowToVideo from "@/components/HowToVideo";
import { scheduledView, useScheduledRun } from "@/lib/scheduledRun";
import { RunAlert, RunNow, TodayRuns } from "@/components/driver/DriverTodayRuns";

// "navigate" is kept as an alias: Track and Navigate are one Drive screen.
// Safety and Profile now live under More (old links still work).
const TRACKING_TABS = ["home", "track", "navigate", "stops", "chat", "more", "safety", "profile", "passengers", "inspection", "documents", "settings"];
const DRIVER_TABS = [
  { id: "track", label: "Drive", icon: Navigation },
  { id: "passengers", label: "Passengers", icon: Users },
  { id: "more", label: "More", icon: LayoutGrid },
];
const LANDSCAPE_TABS = [DRIVER_TABS[0],{id:"stops",label:"Bus stops",icon:MapPinned},DRIVER_TABS[1],{id:"chat",label:"Messages",icon:MessageCircle},DRIVER_TABS[2]];
const tabFromStage = (st) => (st === "navigate" || st === "home" ? "track" : st === "profile" ? "settings" : [...TRACKING_TABS,"trips","help"].includes(st) ? st : null);

export default function DriverApp() {
  useFutureAppearance();
  useNoPageZoom();
  const navigate = useNavigate();
  const landscape=useDriverLandscape();
  const { stage: urlStage } = useParams();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();

  const [deviceId, setDeviceId] = useState(() => { try { return localStorage.getItem('tt_driver_device_id'); } catch { return null; } });
  // Already unlocked earlier today on this tablet? Stay unlocked. Without this
  // a reload (a sent update, the app being reopened, the tablet waking) threw
  // the driver straight back to the PIN gate mid-shift — every single time.
  const [unlocked, setUnlocked] = useState(() => unlockDayMarked());
  // The phone-unlock QR takes the PIN pad's place while it's showing.
  const [phoneUnlockOpen, setPhoneUnlockOpen] = useState(false);
  // "Switch bus" on a bus's own tablet: the bus list and that bus's PIN.
  const [switchingBus, setSwitchingBus] = useState(false);
  // The day this tablet was unlocked, held in memory as well as in storage. A
  // marker that can't be written back (storage filling up, which is exactly
  // what a long offline stretch does to a tablet) used to make the 60-second
  // check below ask for the PIN over and over, all shift long.
  const unlockedDayRef = useRef(unlockDayMarked() ? localDayKey() : null);
  const [activeTab, setActiveTab] = useState(() => tabFromStage(urlStage) || "track");
  // Follow the URL (e.g. "Continue" after an inspection goes to /driver/track).
  useEffect(() => { const t = tabFromStage(urlStage); if (t) setActiveTab(t); }, [urlStage]);
  const { session: rawSession, loading, error: sessionError, offline, invoke, refresh } = useDriverSession(deviceId, { chatActive: activeTab === "chat" || activeTab === "more" });
  const directed = useMemo(() => directionView(rawSession), [rawSession]);
  // Re-checked every minute: tracking left on goes stale with no new render.
  const [safetyNow, setSafetyNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setSafetyNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  useTabletWorkSafety(deviceId, driverWorkSafe({ session: directed, loading, offline, phoneUnlockOpen, now: safetyNow }));
  const changeDirection = async (direction) => {
    const result = await invoke("set_direction", { direction });
    if (!result?.ok) throw new Error("Couldn't save direction. Try again.");
    patchDriverSession({ vehicle: { ...rawSession.vehicle, trip_direction: direction } });
    await refresh().catch(() => {});
  };
  // Today's runs (Admin → Staff schedule): the run on now narrows the lists to
  // its shift and switches the direction once when it starts.
  const scheduled = useScheduledRun(rawSession?.schedule, tripDirection(rawSession?.vehicle), rawSession ? changeDirection : null);
  const session = useMemo(() => scheduledView(directed, scheduled.current, scheduled.runs), [directed, scheduled.current, scheduled.runs]);
  useEffect(() => {
    const lock = () => { unlockedDayRef.current = null; setUnlocked(false); };
    window.addEventListener("tt-driver-locked", lock);
    return () => window.removeEventListener("tt-driver-locked", lock);
  }, []);
  // Updates only happen while the bus is stopped and nobody has touched the
  // screen for 3 minutes (see lib/tabletUpdate).
  useTabletUpdates({
    requestedAt: session?.update_requested_at,
    isIdle: () => idleFor(3 * 60 * 1000) && (window.__ttHelperHealth?.parked === true || (session?.vehicle?.speed || 0) < 0.5),
  });
  // Admin → Kiosk tablets chose this tablet's GPS (module or the tablet's own):
  // switch to it when the choice arrives, which is within one check-in.
  const adminGps = session && !session.personal ? session.gps_source || null : null;
  useEffect(() => { if (adminGps) void applyAdminGpsChoice(adminGps).catch(() => {}); }, [adminGps]);
  const [localDone, setLocalDone] = useState(readLocalDone);

  // Driver tablets are mounted and always powered — keep the screen on so
  // locking is never what interrupts GPS tracking (no background-location
  // permission needed for this; it only matters while the screen is on).
  // A driver's own phone keeps its screen on only during a shift.
  useKeepAwake(!!deviceId && (!isOwnDevice(session) || !!session?.open_shift));
  // Other websites stay closed on the tablet; WhatsApp and Google Maps hand-offs still work.
  useBlockOtherSites(!!deviceId, DRIVER_ALLOWED);

  // States for the integrated inline incident modal
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [incidentType, setIncidentType] = useState("breakdown");
  const [incidentDetails, setIncidentDetails] = useState("");
  const [isSubmittingIncident, setIsSubmittingIncident] = useState(false);
  const [isFuelOpen, setIsFuelOpen] = useState(false);

  // Broadcast detection — always active regardless of active tab
  const [alert, setAlert] = useState(null);
  const seenIds = useRef(new Set());
  const firstLoad = useRef(true);

  // New-check-in popup — separate tracking from the broadcast alert above.
  const [checkInAlerts, setCheckInAlerts] = useState([]);
  const checkInAlert = checkInAlerts[0] || null;
  const seenCheckInIds = useRef(new Set());
  const firstCheckInLoad = useRef(true);

  // Unread dot on the Chat tab — DriverChats tracks per-contact unread
  // (staff/company/dispatch/mechanic) and reports whether any is unread.
  const [hasUnreadChat, setHasUnreadChat] = useState(false);
  // Whether a shift is open, reported by the shift control; only used to
  // highlight the next step on the Drive screen.
  const [shiftOpen, setShiftOpen] = useState(false);

  const playAlertSound = useCallback(() => {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [880, 1320].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination);
        osc.frequency.value = freq; osc.type = "sine";
        const start = ctx.currentTime + i * 0.25;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.4, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.4);
        osc.start(start); osc.stop(start + 0.4);
      });
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    const broadcasts = session?.broadcasts;
    if (!broadcasts) return;
    if (firstLoad.current) {
      broadcasts.forEach((b) => seenIds.current.add(b.id));
      firstLoad.current = false;
      return;
    }
    broadcasts.forEach((b) => {
      if (seenIds.current.has(b.id)) return;
      seenIds.current.add(b.id);
      if (!b.is_reply) {
        playAlertSound();
        setAlert(b);
      }
    });
  }, [session?.broadcasts, playAlertSound]);

  const chatSeen = useRef(new Set());
  const chatSeeded = useRef(false);
  useEffect(() => {
    if (!unlocked || session?.driver_unlocked === false || !Array.isArray(session?.group_messages)) return;
    const rows = session.group_messages;
    if (!chatSeeded.current) {
      rows.forEach(message => chatSeen.current.add(message.id));
      chatSeeded.current = true;
      return;
    }
    const fresh = rows.filter(message => !chatSeen.current.has(message.id));
    fresh.forEach(message => chatSeen.current.add(message.id));
    const incoming = fresh.filter(message => message.sender_role !== "driver");
    const latest = incoming.at(-1);
    if (latest) {
      playAlertSound();
      setAlert({ id: "chat-" + latest.id, title: latest.sender_name || "New bus message",
        message: latest.text || (latest.message_type === "image" ? "Photo received" : "Voice note received"),
        vehicle_name: session.vehicle?.name });
    }
  }, [session?.group_messages, unlocked, session?.driver_unlocked, playAlertSound]);
  useEffect(() => onForegroundMessage(() => { refresh(); }), [refresh]);

  // The meet-and-greet sign is displayed on boarding/sign-in devices.
  const showNameSign = async (job) => {
    try {
      const result = await invoke("show_pickup_sign", { trip_id: job?.id || null });
      toast({ title: "Pickup sign sent", description: `Showing on ${result.devices} boarding/sign-in device(s).`, duration: 2000 });
    } catch (error) {
      toast({ title: "Couldn't show pickup sign", description: error?.response?.data?.error || error.message, variant: "destructive" });
    }
  };

  // Jobs dispatch gives this bus, changes or takes off it (only once the
  // server has sent the jobs, i.e. the tablet is unlocked).
  const [jobAlerts, setJobAlerts] = useState([]);
  useJobAlerts(session?.trips, deviceId, unlocked && session?.driver_unlocked !== false, (alerts) => {
    playAlertSound();
    setJobAlerts((previous) => [...previous, ...alerts]);
  });

  useEffect(() => {
    const checkIns = session?.check_ins;
    if (!checkIns) return;
    if (firstCheckInLoad.current) {
      checkIns.forEach((c) => seenCheckInIds.current.add(c.id));
      firstCheckInLoad.current = false;
      return;
    }
    const fresh = checkIns.filter(c => !seenCheckInIds.current.has(c.id));
    fresh.forEach(c => seenCheckInIds.current.add(c.id));
    if (fresh.length) setCheckInAlerts(previous => [...previous, ...fresh.sort((a,b) => Date.parse(a.boarded_at) - Date.parse(b.boarded_at))]);

  }, [session?.check_ins]);


  // Drivers have no login, so their push token registers through the device
  // session instead of the usePushNotifications hook (which needs an email).
  // Tries again on later heartbeats (up to 3 times) when the push service or
  // the save fails; stops for good once registered, blocked or unsupported.
  const pushRegistered = useRef(false);
  const pushTries = useRef(0);
  useEffect(() => {
    if (pushRegistered.current || pushTries.current >= 3 || !deviceId || !session?.vehicle) return;
    pushTries.current += 1;
    pushRegistered.current = true;
    requestPushToken().then(async ({ token, reason }) => {
      if (!token) { if (reason === "error" || reason === "no_token") pushRegistered.current = false; return; }
      try { await invoke("register_push_token", { token }); }
      catch { pushRegistered.current = false; }
    });
  }, [deviceId, session, invoke]);

  // `unlocked` is only checked against today's date once, at mount. A tablet
  // that's mounted in a vehicle and just left powered on overnight (instead
  // of being closed/reopened) never re-mounts this component, so it stays
  // "unlocked" from the previous day forever — which meant the morning PIN
  // re-entry (and the pre-trip inspection prompt that only fires from it)
  // silently never came back up. Re-check whenever the tablet wakes/is
  // touched again, not just at load.
  useEffect(() => {
    const checkUnlockDate = () => {
      // Only a real calendar rollover asks for the PIN again — never a marker
      // the tablet failed to save — and never a bus that is still in service.
      if (unlockedDayRef.current !== localDayKey() && !session?.open_shift && !session?.vehicle?.tracking_active) setUnlocked(false);
    };
    const interval = setInterval(checkUnlockDate, 60000);
    document.addEventListener("visibilitychange", checkUnlockDate);
    window.addEventListener("focus", checkUnlockDate);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", checkUnlockDate);
      window.removeEventListener("focus", checkUnlockDate);
    };
  }, [session?.open_shift?.id, session?.vehicle?.tracking_active]);

  const handleAlertReply = async (text) => {
    await invoke("send_group_message", { text, channel: "dispatch" });
    setAlert(null);
  };

  // Auto-pair when a pairing code is provided in the URL (?code=AB3D9K)
  const [autoPairing, setAutoPairing] = useState(false);
  const pairCode = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("code") : null;

  useEffect(() => {
    if (!deviceId && pairCode && !autoPairing) {
      setAutoPairing(true);
      base44.functions.invoke("pairKioskDevice", { pairing_code: pairCode, expected_type: "driver" })
        .then((res) => {
          // A driver's own phone pairs with no bus; it picks one next.
          if (res.data?.kiosk_type === "driver" && (res.data?.vehicle_id || res.data?.personal === true)) {
            saveDeviceToken(res.data.device_id, res.data.device_token);
            localStorage.setItem("tt_driver_device_id", res.data.device_id);
            setDeviceId(res.data.device_id);
            navigate("/driver", { replace: true });
          } else {
            setAutoPairing(false);
          }
        })
        .catch((e) => {
          // A bus kiosk's code (say, a driver tablet becoming a kiosk): open
          // the kiosk screen, which pairs with the same code.
          if (screenForCode(e) === "kiosk" && !isDriverStoreInstall()) {
            rememberTabletMode("kiosk");
            window.location.replace(pairingPath("kiosk", pairCode));
            return;
          }
          setAutoPairing(false);
        });
    }
  }, [deviceId, pairCode, autoPairing, navigate]);

  const stage = urlStage || "pin";

  // Visible back control for iOS WebViews, where a swipe-back gesture isn't
  // reliably available: from the inspection screen or any tab other than
  // "track" go to the natural previous stage, otherwise fall back to the
  // "/driver" root.
  const goBack = () => {
    if (stage === "inspection") { navigate("/driver"); return; }
    if (activeTab !== "track") { setActiveTab("track"); goStage("track"); return; }
    navigate("/driver");
  };

  // Inspections sent to this tablet, and which are due right now.
  const inspTemplates = session?.inspection_templates || [];
  const recentInspections = session?.recent_inspections || [];
  const dueInspections = dueNow(inspTemplates, recentInspections, localDone);
  const sentPending = inspTemplates.filter((t) => sentAndPending(t, recentInspections, localDone));
  // Pop up when the office sends one, or when a set time (e.g. 13:00) comes round.
  const promptPending = [
    ...sentPending,
    ...inspTemplates.flatMap((t) => {
      const slot = dueAtTime(t, recentInspections, localDone);
      return slot ? [{ ...t, _slot: slot.time, _promptKey: `${t.id}@${new Date().toDateString()}@${slot.time}` }] : [];
    }),
  ];

  // then: an action to finish after the inspection (start/end the shift).
  // from: "unlock" | "manual" — decides what comes next and whether it can be skipped.
  const openInspection = (t, { then, from } = {}) => {
    const q = new URLSearchParams();
    if (t) q.set("t", t.id);
    if (then) q.set("then", then);
    if (from) q.set("from", from);
    navigate(`/driver/inspection?${q.toString()}`);
  };

  // Shift buttons: run any inspection set for that moment first.
  const beforeShift = (moment) => {
    const due = dueFor(moment === "start_shift" ? "shift_start" : "shift_end", inspTemplates, recentInspections, localDone);
    if (!due.length) return false;
    openInspection(due[0], { then: moment });
    return true;
  };

  const finishInspection = async (template, then, from) => {
    const done = markLocalDone(template.id);
    setLocalDone(done);
    refresh?.();
    const moment = then === "start_shift" ? "shift_start" : then === "end_shift" ? "shift_end" : null;
    const next = moment
      ? dueFor(moment, inspTemplates, recentInspections, done)
      : from === "unlock" ? dueNow(inspTemplates, recentInspections, done) : [];
    if (next.length) { openInspection(next[0], { then, from }); return; }
    if (then) {
      try {
        const res = await shiftAction(invoke, then);
        toast({
          title: then === "start_shift" ? "Shift started" : "Shift ended",
          description: res.queued ? "No connection - it will be saved when WiFi is back." : then === "start_shift" ? "Have a safe drive." : "Your hours have been saved.",
        });
        if (then === "start_shift") showPaperWarnings(toast, res?.paper_warnings);
        refresh?.();
      } catch {
        toast({ title: then === "start_shift" ? "Couldn't start the shift" : "Couldn't end the shift", description: "Tap the shift button to try again.", variant: "destructive" });
      }
    }
    goStage("track");
  };

  const handlePaired = (id) => { localStorage.setItem("tt_driver_device_id", id); setDeviceId(id); };

  // A driver's own phone: the bus PIN and the unlock belong to the bus, so
  // choosing or leaving a bus starts again from the PIN.
  const lockForNewBus = () => { forgetBusAccess(deviceId); forgetUnlockDay(); unlockedDayRef.current = null; setUnlocked(false); };
  const handleBusChosen = async () => { lockForNewBus(); await refresh?.(); navigate("/driver", { replace: true }); };
  const changeBus = async () => {
    if (session?.open_shift) { toast({ title: "End your shift first", description: "You can change bus once this shift is over." }); return; }
    try { await stopBackgroundGps(); } catch { /* not running */ }
    if (session?.vehicle?.tracking_active) await invoke("stop_tracking").catch(() => {});
    try { await invoke("release_bus"); }
    catch (e) { toast({ title: "Couldn't change bus", description: busChoiceMessage(e), variant: "destructive" }); return; }
    lockForNewBus();
    await refresh?.();
    navigate("/driver", { replace: true });
  };
  // A bus's own tablet. The office moved it to another bus (Admin, Reassign):
  // the pass and saved PIN it holds are the old bus's, so it locks and asks
  // for the new bus's PIN, and the old bus's background GPS stops.
  const busId = session?.vehicle?.id || "";
  useEffect(() => {
    if (!deviceId || !busId) return;
    const before = knownBus(deviceId);
    rememberBus(deviceId, busId);
    if (before && before !== busId) { stopBackgroundGps().catch(() => {}); lockForNewBus(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceId, busId]);
  // Switched on the tablet with the new bus's PIN: it opens on that bus,
  // unlocked, and everything else for it comes with the next check-in.
  const handleSwitched = (result, { pinSaved } = {}) => {
    stopBackgroundGps().catch(() => {});
    if (result?.vehicle) patchDriverSession({ vehicle: result.vehicle, driver_name: result.driver_name || "", route: null, road_stops: null, staff: [], trips: [], check_ins: [], group_messages: [], open_shift: null, recent_inspections: [] });
    setSwitchingBus(false);
    unlockedDayRef.current = localDayKey(); rememberUnlockDay(); setUnlocked(true);
    toast({
      title: `This tablet is now on ${result?.vehicle?.name || "the new bus"}`,
      description: pinSaved === false ? "PIN checked, but not saved on this tablet, so unlocking with no signal won't work until its storage has space." : "Have a safe drive.",
    });
    navigate("/driver/home", { replace: true });
    refresh?.();
  };
  const handleUnpair = async () => { try { await stopBackgroundGps(); } catch { toast({ title: "Could not stop background GPS", description: "Stop it from Android notifications, then try unpairing again.", variant: "destructive" }); return; } forgetPin(deviceId); forgetDeviceToken(deviceId); clearDriverSessionCache(); localStorage.removeItem("tt_driver_device_id"); forgetUnlockDay(); unlockedDayRef.current = null; setDeviceId(null); setUnlocked(false); navigate("/driver"); };

  // Handler to submit the incident report via the driver-session backend function.
  // (A direct base44.entities.Incident.create() call from here would be rejected —
  // driver tablets are paired by device ID, not logged in as a normal user, so they
  // have no role for the Incident entity's permission rules to match.)
  const submitIncidentReport = async () => {
    if (!incidentDetails.trim()) {
      toast({ title: "Please provide incident details", variant: "destructive" });
      return;
    }

    setIsSubmittingIncident(true);
    try {
      await invoke("report_incident", { type: incidentType, details: incidentDetails });

      toast({ title: "Incident reported", description: "The admin dashboard has been notified." });
      setIncidentDetails("");
      setIncidentType("breakdown");
      setIsReportOpen(false);
    } catch (e) {
      toast({ title: "Failed to submit", description: e.message, variant: "destructive" });
    } finally {
      setIsSubmittingIncident(false);
    }
  };

  if (!deviceId) {
    if (autoPairing)
      return <JourneyLoading battery context="Driver tablet" label="Connecting this tablet…" onRetry={() => window.location.reload()} />;
    return <DriverPairing onPaired={handlePaired} />;
  }

  if (loading && !session)
    return <JourneyLoading battery context="Driver tablet" label="Loading your bus and route…" company={session?.company_name ? {name:session.company_name,logo_url:session.company_logo_url} : null} vehicle={session?.vehicle} onRetry={() => window.location.reload()} />;

  if (!session && sessionError)
    return <div className="min-h-[100dvh] grid place-items-center p-6"><ErrorState title="Couldn't reconnect to this tablet" description={sessionError} onRetry={refresh} retrying={loading} /></div>;

  if (needsBusChoice(session))
    return <ChooseBus session={session} invoke={invoke} onChosen={handleBusChosen} onUnpair={handleUnpair} />;

  // A bus's own tablet whose bus was removed, or "Switch bus": pick the bus
  // it's in now and enter that bus's PIN. The old bus's PIN isn't needed.
  if (canSwitchBus(session) && (!session.vehicle || switchingBus))
    return <SwitchBus session={session} deviceId={deviceId} invoke={invoke} gone={!session.vehicle}
      onCancel={session.vehicle ? () => setSwitchingBus(false) : undefined} onSwitched={handleSwitched} onUnpair={handleUnpair} />;

  if (!session?.vehicle)
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center p-6 text-center">
        <AlertCircle className="w-10 h-10 text-muted-foreground mb-3" />
        <p className="text-muted-foreground max-w-md mb-4">No vehicle is assigned to this tablet. Ask your administrator to assign a vehicle.</p>
        <Button variant="outline" onClick={handleUnpair}>Unpair tablet</Button>
      </div>
    );

  const vehicle = session.vehicle;
  const driverName = session.driver_name || "Driver";
  const goStage = (s) => navigate("/driver/" + s);

  const afterUnlock = () => { unlockedDayRef.current = localDayKey(); rememberUnlockDay(); setUnlocked(true); if (dueInspections.length) openInspection(dueInspections[0], { from: "unlock" }); else goStage(urlStage && urlStage !== "pin" && urlStage !== "inspection" ? urlStage : session?.open_shift ? "track" : "home"); };

  if (!unlocked) {
    return (
      <div className="min-h-[100dvh] grid place-items-center safe-area-top safe-area-x">
        {/* Padding sits inside: safe-area-x replaces the outer box's padding.
            Portrait stacks the identity panel above the PIN pad, landscape puts
            them side by side — either way the login fits one screen, no scroll. */}
        <div className="grid w-full max-w-4xl gap-4 p-4 [@media(orientation:landscape)]:grid-cols-2 [@media(orientation:landscape)]:items-center [@media(orientation:landscape)]:gap-10 [@media(orientation:landscape)]:p-6">
          <div className="flex flex-col gap-3 [@media(orientation:landscape)]:gap-6">
            <CompanyBanner name={session.company_name || vehicle.company_name} logoUrl={session.company_logo_url} compact />
            <DriverGreeting driverName={driverName} subtitle={vehicle.name} compact />
          </div>
          <div className="flex flex-col gap-3">
            {/* Step 2 of the driver phone app: scan instead of the shared PIN. */}
            {!isOwnDevice(session) && <PhoneUnlock deviceId={deviceId} vehicle={vehicle} invoke={invoke} onOpenChange={setPhoneUnlockOpen}
              onUnlock={({ driverName }) => { toast({ title: `Unlocked for ${driverName || "the driver"}`, description: "Shift started from the driver app." }); refresh?.(); afterUnlock(); }} />}
            {!phoneUnlockOpen && <PinGate deviceId={deviceId} vehicle={vehicle} invoke={invoke} onSwitchBus={canSwitchBus(session) ? () => setSwitchingBus(true) : undefined} onUnlock={({ pinSaved } = {}) => { if (pinSaved === false) toast({ title: 'PIN verified, but not saved on this tablet', description: 'Tablet storage is unavailable. You can continue now, but offline PIN entry will not work until storage is available.', variant: 'destructive' }); refresh?.(); afterUnlock(); }} />}
          </div>
        </div>
      </div>
    );
  }

  if (stage === "inspection") {
    const then = searchParams.get("then") || "";
    const from = searchParams.get("from") || "";
    const tId = searchParams.get("t");
    const template = inspTemplates.find((t) => t.id === tId) || (tId ? null : dueInspections[0]) || null;
    // A required inspection can't be skipped — unless the driver opened it themselves.
    const canSkip = !template || !template.driver_required || from === "manual";
    return (
      <div className={`min-h-[100dvh] p-4 safe-area-top safe-area-x ${template ? "tt-driver-inspection" : ""}`}>
        <div className="space-y-4 max-w-6xl mx-auto">
          {!template && <CompanyBanner name={session.company_name || vehicle.company_name} logoUrl={session.company_logo_url} compact />}
          {canSkip && (
            <Button
              variant="ghost"
              size="icon"
              className="min-w-[44px] min-h-[44px] -ml-2"
              onClick={goBack}
              aria-label="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </Button>
          )}
          {!template && <DriverGreeting driverName={driverName} subtitle={vehicle.name} />}
          {template ? (
            <DriverInspectionRunner
              template={template}
              vehicle={vehicle}
              invoke={invoke}
              trigger={then || (from === "manual" ? "on_demand" : template.driver_trigger)}
              onFinished={() => finishInspection(template, then, from)}
              onSkip={canSkip ? () => goStage("track") : undefined}
            />
          ) : (
            <DriverInspectionList
              templates={inspTemplates}
              recent={recentInspections}
              localDone={localDone}
              onStart={(t) => openInspection(t, { from: "manual" })}
            />
          )}
        </div>
      </div>
    );
  }

  const selectTab = (v) => {
    setActiveTab(v);
    navigate("/driver/" + v, { replace: true });
  };

  return (
    <div className="tt-driver-shell tt-driver-reference tt-driver-portrait h-[100dvh] flex flex-col overflow-hidden bg-background safe-area-top safe-area-x">
      <DriverKioskHeader session={session} offline={offline} unread={hasUnreadChat} onMessages={()=>selectTab("chat")}/>
      <main className="flex-1 min-h-0 relative">
        {/* Drive stays mounted so GPS tracking keeps running while another tab is open. */}
        <section className={`absolute inset-0 ${activeTab === "track" ? "" : "invisible pointer-events-none"}`} aria-hidden={activeTab !== "track"}>
          <DriverTrackingDashboard
            session={session}
            invoke={invoke}
            onReportIncident={() => setIsReportOpen(true)}
            shiftActive={shiftOpen}
            directionControl={<TripDirectionControl bus={session.vehicle} workplace={session.workplace} onChange={changeDirection} disabled={offline}/>}
            onOpenStops={()=>selectTab("stops")}
            onOpenPassengers={() => selectTab("passengers")}
            onOpenMessages={() => selectTab("chat")}
            shiftControl={(
              <ShiftCard variant="deck" session={session} invoke={invoke} refresh={refresh} onChange={setShiftOpen} beforeStart={() => beforeShift("start_shift")} beforeEnd={() => beforeShift("end_shift")} />
            )}
            panelTop={(dueInspections.length > 0 || scheduled.runs.length > 0) ? (<>
              <RunAlert run={scheduled.alert} minute={scheduled.minute} />
              {!scheduled.alert && <RunNow runs={scheduled.runs} current={scheduled.current} next={scheduled.next} onOpen={() => selectTab("stops")} />}
              {dueInspections.length > 0 && <DueInspectionsBanner compact due={dueInspections} onStart={(t) => openInspection(t, { from: "unlock" })} />}
            </>) : null}
            panelBottom={<>
              {session.trips?.length > 0 && (
                <DriverTrips
                  compact
                  trips={session.trips}
                  vehicle={session.vehicle} signingTablet={!!session.has_signing_tablet} onNameSign={showNameSign}
                  invoke={invoke}
                  refresh={refresh}
                  startSharing={() => invoke("start_tracking").catch(() => {})}
                />
              )}
              {session.vehicle && <Button variant="outline" onClick={() => setIsFuelOpen(true)} disabled={offline}><Fuel aria-hidden="true" />Log fuel</Button>}
            </>}
          />
        </section>
        {activeTab !== "track" && (
          <section className="absolute inset-0 overflow-y-auto overscroll-contain">
            {/* Bus stops and Messages have their own buttons in the sideways tablet's bar. */}
            {activeTab!=="more" && activeTab!=="passengers" && !(landscape && ["stops","chat"].includes(activeTab)) && <div className="dk-content"><Button variant="outline" className="dk-back self-start" onClick={()=>selectTab("more")}><ArrowLeft/>Back to More</Button></div>}
            {activeTab === "stops" && (
              <DriverStops
                session={session}
                invoke={invoke}
                refresh={refresh}
                runs={scheduled.runs.length > 0 ? <TodayRuns runs={scheduled.runs} current={scheduled.current} next={scheduled.next} minute={scheduled.minute} /> : null}
                trips={session.trips?.length > 0 ? <DriverTrips trips={session.trips} vehicle={session.vehicle} signingTablet={!!session.has_signing_tablet} onNameSign={showNameSign} invoke={invoke} refresh={refresh} startSharing={() => invoke("start_tracking").catch(() => {})} /> : null}
                passengers={<StaffRouteList staff={session.staff || []} vehicle={session.vehicle} nearbyStaff={[]} onAttend={() => {}} />}
              />
            )}
            {activeTab === "chat" && (
              <DriverMessages
                broadcasts={session.broadcasts || []}
                hasUnreadChat={hasUnreadChat}
                chats={<DriverChats session={session} invoke={invoke} onUnreadChange={setHasUnreadChat} />}
              />
            )}
            {activeTab === "passengers" && <DriverKioskPassengers session={session} invoke={invoke} refresh={refresh}/>}
            {activeTab === "inspection" && <div className="dk-content"><h1 className="text-title font-bold">Inspection</h1><DriverInspectionList templates={inspTemplates} recent={recentInspections} localDone={localDone} onStart={(t) => openInspection(t, { from: "manual" })} /><SafetyStandardsContent /></div>}
            {activeTab === "documents" && <div className="dk-content"><h1 className="text-title font-bold">Licence & insurance</h1><DriverDocumentsViewer invoke={invoke} busName={vehicle?.name} /></div>}
            {activeTab === "settings" && <div className="dk-content"><DriverDevicePanel session={session} deviceId={deviceId} onUnpair={handleUnpair} onChangeBus={isOwnDevice(session) ? changeBus : () => setSwitchingBus(true)} /><section className="space-y-2" aria-label="Text size"><h2 className="text-title-sm font-bold">Text size</h2><p className="text-body-sm text-muted-foreground">Bigger words and buttons on this tablet.</p><TextSizePicker /></section><ReportAppProblemButton where="driver tablet" className="w-full justify-start" /></div>}
            {activeTab === "trips" && <div className="dk-content"><h1>Jobs & history</h1>{session.trips?.length?<DriverTrips trips={session.trips} vehicle={session.vehicle} signingTablet={!!session.has_signing_tablet} onNameSign={showNameSign} invoke={invoke} refresh={refresh} startSharing={()=>invoke("start_tracking").catch(()=>{})}/>:<p>No jobs for this bus.</p>}<h2>Shift</h2><ShiftCard session={session} invoke={invoke} refresh={refresh} beforeStart={()=>beforeShift("start_shift")} beforeEnd={()=>beforeShift("end_shift")}/><DriverKioskHistory session={session}/></div>}
            {activeTab === "safety" && <div className="dk-content"><h1>Safety standards</h1><SafetyStandardsContent/></div>}
            {activeTab === "help" && <div className="dk-content"><h1>Help & support</h1><div className="flex flex-wrap gap-2"><HowToVideo video="driver-shift"/><HowToVideo video="driver-pickups"/></div><p className="dk-muted">Contact your transport team through Messages, or report an app problem below.</p><Button onClick={()=>selectTab("chat")}>Message your bus team</Button><ReportAppProblemButton where="driver tablet" className="w-full justify-start"/></div>}
            {activeTab === "more" && <DriverKioskMore session={session} selectTab={selectTab} onReport={()=>setIsReportOpen(true)} unread={hasUnreadChat} onHelp={()=>selectTab("help")} onNameSign={()=>showNameSign(null)}/>}

          </section>
        )}
      </main>

      <nav className="shrink-0 grid grid-cols-3 border-t border-border bg-background/95 backdrop-blur safe-area-bottom" aria-label="Driver sections">
        {(landscape ? LANDSCAPE_TABS : DRIVER_TABS).map(({ id, label, icon: Icon }) => {
          const active = id==="more" ? !(landscape ? ["track","passengers","stops","chat"] : ["track","passengers"]).includes(activeTab) : activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => selectTab(id)}
              aria-current={active ? "page" : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 h-16 text-body-sm font-semibold transition-colors ${active ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {active && <span className="absolute top-0 left-1/2 -translate-x-1/2 h-[3px] w-12 rounded-b-full bg-primary" aria-hidden="true" />}
              <Icon className="w-6 h-6" strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
              {label}
              {id === (landscape ? "chat" : "more") && hasUnreadChat && <span className="absolute top-2.5 left-1/2 ml-2.5 w-2.5 h-2.5 rounded-full bg-danger" aria-label="Unread messages" />}
            </button>
          );
        })}
      </nav>

      <DriverMessageAlert alert={alert} onAcknowledge={() => setAlert(null)} onReply={handleAlertReply} />
      <NewCheckInAlert checkIn={checkInAlert} onDismiss={() => setCheckInAlerts(previous => previous.slice(1))} />
      <JobAlert onAccept={async job=>{await invoke("accept_job",{trip_id:job.id});await refresh();}} alert={jobAlerts[0] || null} onDismiss={() => setJobAlerts((previous) => previous.slice(1))} onOpen={() => selectTab("trips")} />
      <SentInspectionPrompt pending={promptPending} onStart={(t) => openInspection(t, { from: "unlock" })} />

      <DriverFuelSheet open={isFuelOpen} onOpenChange={setIsFuelOpen} invoke={invoke} vehicle={session.vehicle} />
      <Sheet open={isReportOpen} onOpenChange={setIsReportOpen}>
        <SheetContent side="bottom" className="max-w-3xl mx-auto rounded-t-2xl max-h-[90dvh] overflow-y-auto">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-destructive" />
              Report an incident
            </SheetTitle>
          </SheetHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Type</Label>
              <Select value={incidentType} onValueChange={setIncidentType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="breakdown">Mechanical breakdown</SelectItem>
                  <SelectItem value="accident">Accident</SelectItem>
                  <SelectItem value="delay">Delay</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Details</Label>
              <Textarea
                value={incidentDetails}
                onChange={(e) => setIncidentDetails(e.target.value)}
                placeholder="Describe what happened..."
                rows={4}
              />
            </div>
            <Button className="w-full" onClick={submitIncidentReport} disabled={isSubmittingIncident}>
              {isSubmittingIncident ? "Submitting..." : "Submit report"}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}