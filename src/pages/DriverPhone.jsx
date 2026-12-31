import { showPaperWarnings } from "@/lib/paperWarnings";
import useFutureAppearance from "@/hooks/useFutureAppearance";
import PullToRefresh from "@/components/PullToRefresh";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CalendarDays, LogOut, MessageSquare, TriangleAlert, User as UserIcon } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { cn } from "@/lib/utils";
import JourneyLoading from "@/components/JourneyLoading";
import Logo from "@/components/Logo";
import { OperatorLogo, OperatorName } from "@/components/OperatorBrand";
import { useToast } from "@/components/ui/use-toast";
import { requestPushToken, pushPermission, onForegroundMessage } from "@/lib/firebase";
import { NOTIFICATIONS_ALLOWED_EVENT } from "@/lib/appPermissions";
import { PUSH_FAILURE } from "@/hooks/usePushNotifications";
import { callDriverPhone, nextDrivingState, notADriver } from "@/lib/driverPhone";
import TodayTab from "@/components/driverPhone/TodayTab";
import MessagesTab from "@/components/driverPhone/MessagesTab";
import ReportTab from "@/components/driverPhone/ReportTab";
import MeTab from "@/components/driverPhone/MeTab";
import DrivingScreen from "@/components/driverPhone/DrivingScreen";
import StartShift from "@/components/driverPhone/StartShift";
import Walkaround from "@/components/driverPhone/Walkaround";
import Requests from "@/components/driverPhone/Requests";
import Expenses from "@/components/driverPhone/Expenses";
import { confirmAction } from "@/components/ConfirmHost";
import { base44 } from "@/api/base44Client";
import { MARKS, markNote } from "@/lib/rideMarks";
import { GPS_INTERVAL_MS } from "@/lib/mapbox";
import { loadScreen, saveScreen } from "@/lib/savedScreen";

const TABS = [
  { id: "today", label: "Today", icon: CalendarDays },
  { id: "messages", label: "Messages", icon: MessageSquare },
  { id: "report", label: "Report", icon: TriangleAlert },
  { id: "me", label: "Me", icon: UserIcon },
];
const BUS_KEY = "tt_phone_bus";
const SEEN_KEY = "tt_phone_seen";
const store = {
  get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const visible = () => typeof document === "undefined" || document.visibilityState !== "hidden";

// Refused accounts get one clear way out, never a half-loaded app.
function NotADriver({ email, message, onSignOut }) {
  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-md flex-col justify-center gap-4 px-4 py-10">
      <Logo />
      <h1 className="text-headline">This account isn't set up for the driver app</h1>
      <p className="text-body text-muted-foreground">{message}</p>
      {/* Drivers never use Google or email: only the username their admin made. */}
      <p className="text-body text-muted-foreground">Drivers sign in with the username and password from their administrator, not with Google or an email address.</p>
      {email && !/@login\.mcsweenstransport\.com$/i.test(email) && <p className="rounded-xl bg-secondary px-3 py-2 text-body-sm">Signed in as <span className="font-semibold">{email}</span></p>}
      <button type="button" onClick={onSignOut} className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-border font-semibold hover:bg-accent">
        <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out and use my username
      </button>
    </main>
  );
}

export default function DriverPhone() {
  useFutureAppearance();
  const { user, logout } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const { tab: tabParam } = useParams();
  const [searchParams] = useSearchParams();
  // Start shift and the walk-around are screens of their own under Today.
  const screen = ["start", "walkaround", "requests", "expenses"].includes(tabParam) ? tabParam : null;
  const tab = TABS.some((t) => t.id === tabParam) ? tabParam : screen === "requests" || screen === "expenses" ? "me" : "today";
  const [shifts, setShifts] = useState(null);
  const [startAfterWalk, setStartAfterWalk] = useState(false);
  // Opens with the bus, pickups and messages this driver saw last time (up to
  // a day old); the fresh ones replace them as soon as they arrive.
  const [saved] = useState(() => loadScreen("driver-phone", user?.id));
  const [fresh, setFresh] = useState(false);
  const [status, setStatus] = useState(saved ? "ready" : "loading");
  const [refusal, setRefusal] = useState("");
  const [me, setMe] = useState(() => saved?.me || null);
  const [today, setToday] = useState(() => saved?.today || null);
  const [busId, setBusId] = useState(() => store.get(BUS_KEY));
  const [messages, setMessages] = useState(() => saved?.messages || []);
  const [messagesLoaded, setMessagesLoaded] = useState(!!saved);
  const [documents, setDocuments] = useState([]);
  const [docsLoaded, setDocsLoaded] = useState(false);
  const [seen, setSeen] = useState(() => store.get(SEEN_KEY));
  const [notifications, setNotifications] = useState("off");
  const [driving, setDriving] = useState(false);
  const busRef = useRef(busId);
  busRef.current = busId;

  const refused = useCallback((error) => {
    if (error?.code === "PASSWORD_CHANGE_REQUIRED") {
      navigate("/driver-password", { replace: true });
      return true;
    }
    if (!notADriver(error)) return false;
    setRefusal(error.message);
    setStatus("refused");
    return true;
  }, [navigate]);

  const loadToday = useCallback(async () => {
    try {
      const data = await callDriverPhone("today", busRef.current ? { vehicle_id: busRef.current } : {});
      setToday(data);
      if (data.bus && data.bus.id !== busRef.current) { setBusId(data.bus.id); store.set(BUS_KEY, data.bus.id); }
      return data;
    } catch (error) {
      if (refused(error)) return null;
      // A bus that was taken off this driver: fall back to their first bus.
      if (error.status === 403 && busRef.current) { busRef.current = ""; setBusId(""); store.set(BUS_KEY, ""); return loadToday(); }
      throw error;
    }
  }, [refused]);

  const loadMessages = useCallback(async () => {
    try {
      const data = await callDriverPhone("messages", busRef.current ? { vehicle_id: busRef.current } : {});
      setMessages(data.messages || []);
      setMessagesLoaded(true);
    } catch (error) {
      refused(error);
    }
  }, [refused]);

  const loadDocs = useCallback(async () => {
    try {
      const data = await callDriverPhone("documents");
      setDocuments(data.documents || []);
      return data.documents || [];
    } catch (error) {
      if (!refused(error)) toast({ title: "Couldn't load your documents", description: error.message, variant: "destructive" });
      return null;
    } finally {
      setDocsLoaded(true);
    }
  }, [refused, toast]);

  // First load: the profile, today's bus and the messages all at once.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        // The profile shows as soon as it arrives (the loading screen names the
        // company), without waiting for the other two.
        await Promise.all([callDriverPhone("me").then((profile) => { if (alive) setMe(profile); }), loadToday(), loadMessages()]);
        if (!alive) return;
        setStatus((s) => (s === "refused" ? s : "ready"));
        setFresh(true);
      } catch (error) {
        // No signal but last time's screen is up: keep it rather than an error page.
        if (alive && !refused(error)) setStatus((s) => (s === "ready" ? s : "error"));
      }
    })();
    return () => { alive = false; };
  }, [loadToday, loadMessages, refused]);

  useEffect(() => {
    if (fresh && status === "ready" && me) saveScreen("driver-phone", user?.id, { me, today, messages });
  }, [fresh, status, me, today, messages, user?.id]);

  // Keep things fresh without hammering the server: messages every 20 s while
  // they're on screen, otherwise once a minute; nothing while the screen is off.
  useEffect(() => {
    if (status !== "ready") return undefined;
    const fast = tab === "messages";
    const id = setInterval(() => { if (visible()) loadMessages(); }, fast ? 20_000 : 60_000);
    const id2 = setInterval(() => { if (visible()) loadToday().catch(() => {}); }, 60_000);
    const onShow = () => { if (visible()) { loadMessages(); loadToday().catch(() => {}); } };
    document.addEventListener("visibilitychange", onShow);
    return () => { clearInterval(id); clearInterval(id2); document.removeEventListener("visibilitychange", onShow); };
  }, [status, tab, loadMessages, loadToday]);

  // Unread: messages from others since the Messages tab was last open.
  const latest = messages.length ? messages[messages.length - 1].created_date || "" : "";
  useEffect(() => {
    if (tab !== "messages" || !latest) return;
    setSeen(latest);
    store.set(SEEN_KEY, latest);
  }, [tab, latest]);
  const unread = messages.filter((m) => !m.mine && (m.created_date || "") > seen).length;

  // Push: re-register quietly if this phone already allowed notifications.
  const registerPush = useCallback(async ({ prompt }) => {
    const { token, reason } = await requestPushToken({ prompt });
    if (!token) return reason || "error";
    try { await callDriverPhone("register_push", { token }); } catch { return "not_saved"; }
    setNotifications("on");
    return "";
  }, []);
  useEffect(() => {
    if (status !== "ready") return;
    let cancelled=false;
    pushPermission().then(p=>{if(!cancelled&&p==="granted")registerPush({prompt:false}).catch(()=>{});});
    // Allowed on the first-open screen: register straight away.
    const allowed=()=>{if(!cancelled)registerPush({prompt:false}).catch(()=>{});};
    window.addEventListener(NOTIFICATIONS_ALLOWED_EVENT,allowed);
    return()=>{cancelled=true;window.removeEventListener(NOTIFICATIONS_ALLOWED_EVENT,allowed);};
  }, [status, registerPush]);
  useEffect(() => onForegroundMessage((payload) => {
    const { title, body } = payload.notification || {};
    toast({ title: title || "New message", description: body });
    loadMessages();
  }), [toast, loadMessages]);
  const enableNotifications = async () => {
    const failure = await registerPush({ prompt: true }).catch(() => "error");
    if (failure) toast({ ...(PUSH_FAILURE[failure] || PUSH_FAILURE.error), variant: "destructive" });
    else toast({ title: "Notifications on", description: "New messages will alert this phone." });
  };

  // Backup GPS: only while dispatch has switched it on for this driver's open
  // shift (the bus tablet has failed), the phone sends the bus position at the
  // tablet's pace and keeps the screen awake. The server checks both again.
  const backupOn = !!today?.backup_gps && !!today?.shift?.mine;
  const [backupSentAt, setBackupSentAt] = useState(null);
  useEffect(() => {
    if (!backupOn || !navigator.geolocation?.watchPosition) return undefined;
    let last = 0;
    let lock = null;
    const wake = async () => { try { lock = await navigator.wakeLock?.request("screen"); } catch { /* not supported */ } };
    const onShow = () => { if (visible()) wake(); };
    wake();
    document.addEventListener("visibilitychange", onShow);
    const id = navigator.geolocation.watchPosition((pos) => {
      const now = Date.now();
      if (now - last < GPS_INTERVAL_MS) return;
      last = now;
      const { latitude: lat, longitude: lng, speed } = pos.coords;
      callDriverPhone("backup_location", {
        vehicle_id: busRef.current || undefined, lat, lng, recorded_at: new Date(pos.timestamp || now).toISOString(),
        ...(Number.isFinite(speed) && speed >= 0 && speed <= 100 ? { speed } : {}),
      }).then(() => setBackupSentAt(new Date())).catch((error) => { if (error.status === 409) loadToday().catch(() => {}); });
    }, () => {}, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    return () => {
      navigator.geolocation.clearWatch(id);
      document.removeEventListener("visibilitychange", onShow);
      lock?.release?.().catch(() => {});
    };
  }, [backupOn, loadToday]);

  // Driving screen: the phone's GPS is read only while a shift is open on the
  // bus. These readings stay on the phone (backup GPS above is separate).
  const onShift = !!today?.shift;
  useEffect(() => {
    if (!onShift || !navigator.geolocation?.watchPosition) { setDriving(false); return undefined; }
    let state = {};
    const id = navigator.geolocation.watchPosition(
      (pos) => { state = nextDrivingState(state, { speed: pos.coords.speed, at: pos.timestamp || Date.now() }); setDriving(state.driving); },
      () => {},
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [onShift]);

  const pickBus = (id) => {
    busRef.current = id; setBusId(id); store.set(BUS_KEY, id);
    setMessagesLoaded(false);
    loadToday().catch(() => {});
    loadMessages();
  };
  const send = async (channel, text) => {
    const { message } = await callDriverPhone("send", { vehicle_id: busRef.current || undefined, channel, text });
    setMessages((all) => [...all.filter(m=>m.id!==message.id), message]);
    return message;
  };
  const report = (body) => callDriverPhone("report", { vehicle_id: busRef.current || undefined, ...body });
  const loadHours = async () => {
    try { setShifts((await callDriverPhone("hours")).shifts || []); }
    catch (error) { if (!refused(error)) setShifts([]); }
  };
  const claim = async (code) => {
    const res = await callDriverPhone("claim_bus", { code });
    if (res.bus?.id) { busRef.current = res.bus.id; setBusId(res.bus.id); store.set(BUS_KEY, res.bus.id); }
    loadToday().catch(() => {});
    showPaperWarnings(toast, res?.paper_warnings);
    return res;
  };
  const walkaround = async (items) => {
    const res = await callDriverPhone("walkaround", { vehicle_id: busRef.current || undefined, items });
    loadToday().catch(() => {});
    return res;
  };
  const endShift = async () => {
    const ok = await confirmAction({ title: "End your shift?", description: `This ends your shift on ${today?.bus?.name || "the bus"} now. Anyone still checked in on the bus is checked out.`, confirmLabel: "End shift", slide: true });
    if (!ok) return;
    try {
      const { shift } = await callDriverPhone("end_shift", { vehicle_id: busRef.current || undefined });
      const mins = shift?.duration_minutes ?? 0;
      toast({ title: "Shift ended", description: `${Math.floor(mins / 60)} h ${mins % 60} min. Thanks, drive home safe.` });
      loadToday().catch(() => {});
      if (shifts) loadHours();
    } catch (error) {
      toast({ title: "Couldn't end your shift", description: error.message, variant: "destructive" });
    }
  };
  // Mark a passenger (didn't show, or got on / off without a tap), as on the
  // bus tablet. The list shows the new state straight away.
  const [markingRef, setMarkingRef] = useState("");
  const markRide = async (p, kind) => {
    const m = MARKS[kind];
    if (markingRef || !m) return;
    if (m.confirm && !(await confirmAction({ title: m.confirm(p.name), description: markNote(kind), confirmLabel: m.label }))) return;
    setMarkingRef(p.ref);
    try {
      const vehicleId = today?.bus?.id;
      const res = await callDriverPhone("ride_mark", { vehicle_id: vehicleId, ref: p.ref, kind });
      setToday((prev) => prev?.bus?.id === vehicleId ? { ...prev, pickups: (prev.pickups || []).map((x) => (x.ref === p.ref ? { ...x, ride: res.ride } : x)) } : prev);
      toast({ title: m.done(p.name) });
    } catch (error) {
      toast({ title: "Couldn't save that", description: error.message || "Check the connection and try again.", variant: "destructive" });
    } finally { setMarkingRef(""); }
  };
  // SOS: dispatch gets a phone alert and the bus shows as in an emergency.
  const sos = async () => {
    const vehicleId = today?.bus?.id;
    try {
      await callDriverPhone("sos", { vehicle_id: vehicleId });
      setToday((prev) => prev?.bus?.id === vehicleId ? { ...prev, sos: true } : prev);
      toast({ title: "SOS sent", description: "Dispatch has been alerted." });
    } catch (error) {
      toast({ title: "Couldn't send SOS", description: (error.message || "No connection.") + " Call dispatch now.", variant: "destructive" });
    }
  };
  const cancelSos = async () => {
    const vehicleId = today?.bus?.id;
    try {
      await callDriverPhone("cancel_sos", { vehicle_id: vehicleId });
      setToday((prev) => prev?.bus?.id === vehicleId ? { ...prev, sos: false } : prev);
      toast({ title: "SOS cancelled" });
    } catch (error) {
      toast({ title: "Couldn't cancel SOS", description: error.message, variant: "destructive" });
    }
  };
  // A job step (accept, on the way, arrived, completed), as on the bus tablet.
  const jobStep = async (job, step) => {
    const vehicleId = today?.bus?.id;
    try {
      const res = await callDriverPhone("job_step", { vehicle_id: vehicleId, trip_id: job.id, step });
      setToday((prev) => prev?.bus?.id === vehicleId ? { ...prev, jobs: (prev.jobs || []).map((j) => (j.id === job.id ? res.trip : j)).filter((j) => j.status !== "completed") } : prev);
      toast({ title: step === "accept" ? "Job accepted" : step === "completed" ? "Job completed" : step === "arrived" ? "Marked as arrived" : "On your way" });
    } catch (error) {
      toast({ title: "Couldn't update the job", description: error.message || "Check the connection and try again.", variant: "destructive" });
      if (error.code === "JOB_GONE") loadToday().catch(() => {});
    }
  };
  const signOut = () => logout(true);
  const deleteAccount = async () => {
    const ok = await confirmAction({ title: "Delete your account?", description: "This permanently removes your account and can't be undone. You'll be signed out immediately.", confirmLabel: "Delete account", hold: true });
    if (!ok) return;
    try {
      await base44.functions.invoke("deleteAccount", {});
      toast({ title: "Account deleted" });
      logout(true);
    } catch (e) {
      toast({ title: "Couldn't delete account", description: e?.message || "Try again, or ask the office.", variant: "destructive" });
    }
  };
  const go = (id) => navigate(id === "today" ? "/driver-phone" : `/driver-phone/${id}`);

  if (status === "loading") return <JourneyLoading label={me ? "Loading your bus and pickups…" : "Checking your driver account…"} context="Driver phone" company={me?.company} vehicle={today?.bus} onRetry={() => window.location.reload()} />;
  if (status === "refused") return <NotADriver email={user?.email} message={refusal} onSignOut={signOut} />;
  if (status === "error") {
    return (
      <main className="mx-auto flex min-h-[100dvh] max-w-md flex-col justify-center gap-4 px-4">
        <h1 className="text-headline">Couldn't reach McSween Transport</h1>
        <p className="text-muted-foreground">Check your signal, then try again.</p>
        <button type="button" onClick={() => window.location.reload()} className="min-h-[48px] rounded-xl bg-primary font-semibold text-primary-foreground">Try again</button>
      </main>
    );
  }

  return (
    <div className="tt-phone-future tt-driver-phone-reference min-h-[100dvh] bg-background">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-border bg-background/95 px-4 py-2 backdrop-blur-md safe-area-top">
        <div className="flex min-w-0 items-center gap-2">
          {me?.company?.logo_url ? <img src={me.company.logo_url} alt="" className="h-8 w-8 rounded-lg object-cover" /> : <OperatorLogo className="h-8 w-8" />}
          <span className="truncate font-semibold">{me?.company?.name || <OperatorName />}</span>
        </div>
        <span className="shrink-0 rounded-full bg-secondary px-2.5 py-0.5 text-caption font-semibold">Driver</span>
      </header>

      <main className="mx-auto max-w-xl px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-4">
        {screen === "start" && (
          <StartShift today={today} initialCode={searchParams.get("code") || ""} onClaim={claim}
            onWalkaround={() => { setStartAfterWalk(true); navigate("/driver-phone/walkaround"); }} onBack={() => navigate("/driver-phone")} />
        )}
        {screen === "walkaround" && (
          <Walkaround busName={today?.bus?.name} onSubmit={walkaround}
            onBack={() => { const back = startAfterWalk; setStartAfterWalk(false); navigate(back ? "/driver-phone/start" : "/driver-phone"); }} />
        )}
        {screen === "requests" && (
          <Requests load={() => callDriverPhone("requests")} onCreate={(body) => callDriverPhone("request", body)}
            onCancel={(id) => callDriverPhone("cancel_request", { request_id: id })} onBack={() => navigate("/driver-phone/me")} />
        )}
        {screen === "expenses" && (
          <Expenses load={() => callDriverPhone("expenses")} onCreate={(body) => callDriverPhone("add_expense", { ...body, vehicle_id: today?.bus?.id })}
            onCancel={(id) => callDriverPhone("cancel_expense", { expense_id: id })} onBack={() => navigate("/driver-phone/me")} />
        )}
        {!screen && tab === "today" && (
          <PullToRefresh onRefresh={loadToday}><TodayTab onDirectionChange={async (direction) => {
            const vehicleId = today?.bus?.id;
            const result = await callDriverPhone("set_direction", { vehicle_id: vehicleId, direction });
            if (!result?.ok) throw new Error("Couldn't save direction. Try again.");
            setToday(prev => prev?.bus?.id === vehicleId ? { ...prev, bus: { ...prev.bus, trip_direction: direction } } : prev);
          }} onMessages={() => navigate("/driver-phone/messages")} onDocuments={() => navigate("/driver-phone/me")} today={today} driverName={me?.driver?.name} onPickBus={pickBus} backupSentAt={backupSentAt}
            onStartShift={() => navigate("/driver-phone/start")} onEndShift={endShift} onWalkaround={() => navigate("/driver-phone/walkaround")}
            onMark={markRide} onSos={sos} onCancelSos={cancelSos} onJobStep={jobStep} driving={driving} markingRef={markingRef} /></PullToRefresh>
        )}
        {tab === "messages" && <PullToRefresh onRefresh={loadMessages}><MessagesTab messages={messages} loaded={messagesLoaded} hasBus={!!today?.bus} onSend={send} seen={seen} /></PullToRefresh>}
        {tab === "report" && <ReportTab busName={today?.bus?.name} onSend={report} />}
        {tab === "me" && (
          <MeTab me={me} documents={documents} docsLoaded={docsLoaded} onLoadDocs={loadDocs} shifts={shifts} onLoadHours={loadHours} onOpenRequests={() => navigate("/driver-phone/requests")} onOpenExpenses={() => navigate("/driver-phone/expenses")}
            notifications={notifications} onEnableNotifications={enableNotifications} onSignOut={signOut} onDeleteAccount={deleteAccount} />
        )}
      </main>

      <nav className="tt-hide-while-typing fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur-md safe-area-bottom" aria-label="Driver app sections">
        <ul className="mx-auto grid max-w-xl grid-cols-4">
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <li key={id}>
                <button type="button" onClick={() => go(id)} aria-current={active ? "page" : undefined}
                  className={cn("relative flex min-h-[64px] w-full flex-col items-center justify-center gap-1 text-caption font-semibold", active ? "text-foreground" : "text-muted-foreground")}>
                  {active && <span className="absolute left-1/2 top-0 h-[3px] w-10 -translate-x-1/2 rounded-b-full bg-primary" aria-hidden="true" />}
                  <span className="relative">
                    <Icon className="h-6 w-6" strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
                    {id === "messages" && unread > 0 && (
                      <span className="absolute -right-2.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-danger px-1 text-[11px] font-bold text-white">
                        {unread > 9 ? "9+" : unread}<span className="sr-only"> unread</span>
                      </span>
                    )}
                  </span>
                  {label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {driving && <DrivingScreen busName={today?.bus?.name} waiting={unread} sendingGps={backupOn} onSos={today?.bus ? sos : null} sosSent={!!today?.sos} />}
    </div>
  );
}