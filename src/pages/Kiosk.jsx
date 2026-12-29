import { setTabletFullscreen } from "@/lib/tabletRecovery";
import { returnAdViews, takeAdViews } from "@/lib/adViews";
import { App } from "@capacitor/app";
import { handleTabletSupport, handleTabletRecordings } from "@/lib/nativeTabletSupport";
import { handleTabletControl } from "@/lib/nativeTabletControl";
import { createPollBudget, startTabletPoll } from "@/lib/tabletPolling";
import { useKeepAwake } from "@/hooks/useKeepAwake";
import { useBlockOtherSites } from "@/lib/kioskLinkLock";
import { saveBoardingDirectory, localCardLookup } from "@/lib/boardingDirectory";
import { deviceRequest, saveDeviceToken, forgetDeviceToken, pairingProfile } from "@/lib/deviceAuth";
import React, { useState, useEffect, useRef, useCallback } from "react";
import { Link } from "react-router-dom";
import { rememberTabletMode } from "@/lib/kioskApp";
import { CHOOSE_SCREEN_PATH, pairingPath, screenForCode } from "@/lib/tabletPairing";
import useNoPageZoom from "@/hooks/useNoPageZoom";
import JourneyLoading from "@/components/JourneyLoading";
import { base44 } from "@/api/base44Client";
import { Bus, Building2, DoorOpen, CreditCard, CheckCircle2, AlertCircle, WifiOff, PenLine } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import BusBoardingKiosk from "@/components/kiosk/BusBoardingKiosk";
import BusInfoDisplay from "@/components/kiosk/BusInfoDisplay";
import { boardingLayout, KIOSK_LAYOUT_KEY } from "@/lib/kioskLayout";
import JobSigningKiosk from "@/components/kiosk/JobSigningKiosk";
import KioskConnectionBadge from "@/components/kiosk/KioskConnectionBadge";
import TabletBattery from "@/components/kiosk/TabletBattery";
import { saveDevice, loadDevice, forgetTablet, saveDirectory, directoryInfo, warmPhotos, offlineLookup, noteStatus } from "@/lib/kioskOffline";
import { isNetworkFailure } from "@/lib/offlineQueue";
import { httpStatus } from "@/lib/requestError";
import { helperHealthPayload } from "@/lib/helperHealth";
import { appHealthPayload, noteGpsFix } from "@/lib/appHealth";
import { idleFor, useTabletUpdates } from "@/lib/tabletUpdate";
import { handleNetworkCommand, networkAckPayload, withoutNetworkCommand } from "@/lib/tabletNetwork";

const TYPE_META = {
  bus_boarding: { label: "Bus boarding", icon: Bus },
  front_desk: { label: "Retired kiosk mode", icon: DoorOpen },
  badge_registry: { label: "Retired kiosk mode", icon: CreditCard },
  job_signing: { label: "Signing tablet", icon: PenLine },
};

const HEARTBEAT_MS = 30000;

const CODE_LOOKUP_WAIT_MS = 10000;
const withTimeout = (promise, ms) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(Object.assign(new Error("Timed out"), { timedOut: true })), ms);
  promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});
const DIRECTORY_MS = 5 * 60 * 1000;

const initialStoredId = () => { try { return localStorage.getItem("tt_kiosk_device_id"); } catch { return null; } };

export default function Kiosk() {
  useNoPageZoom();
  useEffect(()=>{void setTabletFullscreen(true).catch(()=>{});let listener,closed=false;App.addListener("appStateChange",state=>{if(state.isActive)void setTabletFullscreen(true).catch(()=>{});}).then(value=>{if(closed)value.remove();else listener=value;}).catch(()=>{});return()=>{closed=true;listener?.remove();void setTabletFullscreen(false).catch(()=>{});};},[]);
  useKeepAwake();
  // Boarding tablets never leave TransitTrack for another website.
  useBlockOtherSites();
  // A tablet that has paired before opens straight from its saved setup, so
  // it still works when it starts up with no WiFi.
  const [device, setDevice] = useState(() => { const id = initialStoredId(); return id ? loadDevice(id) : null; });
  const [deviceId, setDeviceId] = useState(() => (device ? initialStoredId() : null));
  const [status, setStatus] = useState(() => (device ? "paired" : "pairing")); // pairing | paired | error
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const [savedList, setSavedList] = useState(() => directoryInfo());
  const [error, setError] = useState("");
  const [manualCode, setManualCode] = useState("");
  const [phoneWidth, setPhoneWidth] = useState(() => window.innerWidth);
  // A signing tablet moved to another bus stays paired: remember the new bus
  // (also on the tablet, for when it next starts with no signal).
  const moveToBus = useCallback((bus) => setDevice((d) => (d && bus?.id && d.vehicle_id !== bus.id ? { ...d, vehicle_id: bus.id, vehicle_name: bus.name || "", pickup_sign: null } : d)), []);
  const savedBus = useRef(device?.vehicle_id);
  useEffect(() => {
    if (!device || !deviceId || savedBus.current === device.vehicle_id) return;
    savedBus.current = device.vehicle_id;
    saveDevice({ ...device, device_id: deviceId });
  }, [device, deviceId]);
  useEffect(() => {
    const resize = () => setPhoneWidth(window.innerWidth);
    window.addEventListener("resize",resize);
    return () => window.removeEventListener("resize",resize);
  }, []);
  let savedLayout = "auto";
  try { savedLayout = localStorage.getItem(KIOSK_LAYOUT_KEY) || "auto"; } catch { /* auto */ }
  // A validator (card reader above the screen) is recognised from the model
  // the kiosk app reports.
  const deviceModel = typeof window !== "undefined" ? window.__ttNativeHealth?.model || "" : "";
  const layout = boardingLayout(device?.display_layout,savedLayout,phoneWidth,deviceModel);
  const [pairing, setPairing] = useState(false);
  const heartbeatId = useRef(null);
  const heartbeatBusy = useRef(false);
  const heartbeatBudget=useRef(createPollBudget());
  // New versions install themselves while the tablet is charging and nobody
  // has tapped it for a while; "Send update" in admin applies when idle.
  useTabletUpdates({ requestedAt: device?.update_requested_at, isIdle: () => idleFor(90 * 1000) });

  const code = new URLSearchParams(window.location.search).get("code");
  const storedId = localStorage.getItem("tt_kiosk_device_id");

  // Shared by the initial ?code= flow and the error screen's manual-entry
  // fallback — a tablet that's been sitting at its bare bookmarked /kiosk
  // URL (no ?code=) with no localStorage entry (cleared after its pairing
  // was revoked server-side) previously had NO way to recover without
  // someone physically typing a full pairing URL on it. This lets whoever's
  // standing at the tablet just type the code an admin reads out to them.
  const pairWithCode = (value) => {
    setPairing(true);
    setError("");
    base44.functions.invoke("pairKioskDevice", { pairing_code: value, expected_type: "kiosk" })
      .then((res) => {
        if (!res.data?.device_id) { setStatus("error"); setError("Pairing failed."); return; }
        saveDeviceToken(res.data.device_id, res.data.device_token);
        localStorage.setItem("tt_kiosk_device_id", res.data.device_id);
        saveDevice(pairingProfile(res.data));
        setDevice(pairingProfile(res.data));
        setDeviceId(res.data.device_id);
        setStatus("paired");
        setManualCode("");
        // The pairing code has done its job; keep it out of the address bar
        // (and out of anyone's view or screenshot of the tablet).
        if (new URLSearchParams(window.location.search).has("code")) window.history.replaceState(null, "", window.location.pathname);
        heartbeat(res.data.device_id);
        heartbeatId.current?.();
        heartbeatId.current = startTabletPoll(()=>heartbeat(res.data.device_id),HEARTBEAT_MS);
      })
      .catch((e) => {
        // A driver tablet's code: this tablet is becoming a driver tablet.
        // Open the driver screen, which pairs with the same code.
        if (screenForCode(e) === "driver") {
          rememberTabletMode("driver");
          window.location.replace(pairingPath("driver", value));
          return;
        }
        setStatus("error");
        setError(e?.response?.data?.error || "Invalid or expired pairing code.");
      })
      .finally(() => setPairing(false));
  };

  // Keeps `last_seen` fresh (admin's Kiosk Tablets screen shows this as
  // "Last seen: X ago") and re-syncs device details for the paired screen.
  // Without this, a paired kiosk looked perpetually stale to admin no matter
  // how actively it was being used — it only ever checked in once, at pairing.
  const heartbeat = (id) => {
    if (heartbeatBusy.current || !heartbeatBudget.current.allowed()) return;
    heartbeatBusy.current = true;
    // How often each ad showed since the last check-in (docs/ads.md); back
    // into the count if this check-in doesn't get through.
    const adViews = takeAdViews();
    return base44.functions
      .invoke("kioskHeartbeat", deviceRequest(id, { ...helperHealthPayload(), ...appHealthPayload("boarding"), ...networkAckPayload(), ...(Object.keys(adViews).length ? { ad_views: adViews } : {}) }))
      .then((rawRes) => {
        heartbeatBudget.current.succeeded();
        void handleTabletControl(id, rawRes.data?.control_notice).catch(() => {});
        void handleTabletRecordings(id, rawRes.data?.recordings_notice).catch(() => {});
        void handleTabletSupport(id, rawRes.data?.support_notice).catch(() => {});
        // A Wi-Fi change/scan from Admin → Kiosk tablets goes to the helper app;
        // check in again soon so Admin sees the result (and the command is deleted).
        handleNetworkCommand(rawRes.data?.network_command)
          .then((r) => { if (r === "sent") setTimeout(() => heartbeat(id), 12000); })
          .catch(() => {});
        const res = { ...rawRes, data: withoutNetworkCommand(rawRes.data) };
        if (res.data?.error) {
          setStatus("error");
          setError("This device is no longer paired. Ask your administrator for a new pairing link.");
          forgetDeviceToken(id);
          localStorage.removeItem("tt_kiosk_device_id");
          forgetTablet();
          if (heartbeatId.current) heartbeatId.current();
          return;
        }
        saveDevice({ ...res.data, device_id: id });
        setDevice(pairingProfile(res.data));
        setDeviceId(id);
        setStatus("paired");
        setOnline(true);
      })
      .catch((e) => {
        returnAdViews(adViews);
        heartbeatBudget.current.failed(e);
        // No connection: keep running from the saved setup. A real "no" from
        // the server (e.g. device removed) arrives as res.data.error above,
        // or as a 4xx here. A busy server (429) or a server error still
        // answered, so the tablet stays online and checks in again next time
        // instead of flashing "Offline".
        const status=httpStatus(e);
        if(status===429 || status>=500)return;
        if (!status) { setOnline(false); return; }
        if (isNetworkFailure(e)) return;
        if (status === 404 || status === 401) {
          setStatus("error");
          setError("This device is no longer paired. Ask your administrator for a new pairing link.");
          forgetDeviceToken(id);
          localStorage.removeItem("tt_kiosk_device_id");
          forgetTablet();
          if (heartbeatId.current) heartbeatId.current();
        }
      })
      .finally(() => { heartbeatBusy.current = false; });
  };

  useEffect(() => {
    if (!code && !storedId) {
      setStatus("error");
      // Keep a more specific reason (e.g. "no longer paired") if one is showing.
      setError((prev) => prev || "No pairing code in the URL. Ask your administrator for the kiosk link.");
      return;
    }

    if (storedId) {
      heartbeat(storedId);
      heartbeatId.current?.();
      heartbeatId.current = startTabletPoll(()=>heartbeat(storedId),HEARTBEAT_MS);
      return () => { if (heartbeatId.current) heartbeatId.current(); };
    }

    pairWithCode(code);

    return () => { if (heartbeatId.current) heartbeatId.current(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, storedId]);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);

  // The GPS this tablet is getting (the helper's USB receiver on a bus tablet,
  // or the tablet's own) is recorded here and passed on in every heartbeat, so
  // admin sees the coordinates on the tablet's card in Admin → Kiosk Tablets.
  useEffect(() => {
    if (!navigator.geolocation) return undefined;
    const id = navigator.geolocation.watchPosition(
      (p) => noteGpsFix(Date.now(), p.coords.latitude, p.coords.longitude),
      () => { /* no fix yet — keep the last one we had */ },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  // Refresh credential-free display metadata and replace any legacy directory.
  // An information screen only shows: it keeps no passenger list.
  const isBoarding = device?.kiosk_type === "bus_boarding" && layout !== "info";
  const sentAt = device?.directory_sent_at || null;
  useEffect(() => {
    if (!deviceId || !isBoarding) return undefined;
    let stopped = false, refreshing = false;
    const budget=createPollBudget();
    const refresh = () => {
      if (stopped || refreshing || !budget.allowed()) return;
      refreshing = true;
      return base44.functions.invoke("kioskCheckIn", deviceRequest(deviceId, { action: "offline_directory" }))
        .then((res) => {
          budget.succeeded();
          if (stopped || !res.data?.staff) return;
          saveBoardingDirectory(res.data, device);
          saveDirectory(res.data);
          setSavedList(directoryInfo());
          warmPhotos(res.data.staff);
        })
        .catch(error => { budget.failed(error); /* keep the saved list */ })
        .finally(() => { refreshing = false; });
    };
    refresh();
    const stopPoll = startTabletPoll(refresh,DIRECTORY_MS);
    const onUp = () => refresh();
    window.addEventListener("online", onUp);
    return () => { stopped = true; stopPoll(); window.removeEventListener("online", onUp); };
  }, [deviceId, isBoarding, sentAt, device?.company_id, device?.vehicle_id]);

  // Every kiosk action (search/lookup/check-in/register/sign-in) goes
  // through this one backend function, keyed by device_id like driverSession.
  // NFC uses the scoped local index first. Codes still require the server.
  // A card tap that records by itself (tap on, tap again to get off) asks the
  // server first: it knows taps from every tablet on the bus and the driver's
  // corrections. The saved list answers when the server can't.
  const invoke = useCallback(async (action, payload = {}) => {
    const cardTap = action === "lookup_tag" && device?.kiosk_type === "bus_boarding";
    const automatic = cardTap && payload.auto_toggle === true;
    if (cardTap && !automatic) {
      const local = await localCardLookup(payload.card_tag, device);
      if (local) return local;
    }
    try {
      // A request that never answers (bus WiFi connected but no internet)
      // counts as offline after a few seconds, so card lookups fall back to
      // the saved list and check-ins are queued instead of hanging. A code
      // (QR, keypad, Bluetooth or sound) has no saved-list answer and the
      // server often takes 3-5 s to check one (2 Dec 2026), so it waits 10 s:
      // at 4 s a slow answer showed "Connect to WiFi" and a red Wi-Fi badge.
      const ms = action === "lookup_tag" ? 4000 : action === "lookup_code" ? CODE_LOOKUP_WAIT_MS : action === "check_in" ? 12000 : 20000;
      const res = await withTimeout(base44.functions.invoke("kioskCheckIn", deviceRequest(deviceId, { ...payload, action })), ms);
      if (action === "check_in" && payload.staff_id) noteStatus(payload.staff_id, res.data?.record?.status || payload.status, res.data?.record?.boarded_at || payload.occurred_at || Date.now());
      setOnline(true);
      return res.data;
    } catch (e) {
      // "Too many attempts" (429) is the server answering, not a lost
      // connection: show it as it is rather than falling back offline.
      // For automatic card taps a busy server is answered from the saved
      // list too (the card is checked against this tablet's own list); with
      // no saved list the rider still sees "Too many attempts".
      const busy = httpStatus(e) === 429;
      if (isNetworkFailure(e) && (!busy || automatic) && (action === "lookup_tag" || action === "lookup_code")) {
        // Only a request with no answer means the connection is gone; a
        // server error still uses the saved list but keeps the tablet online.
        if (!e?.response) setOnline(false);
        const saved = automatic ? await localCardLookup(payload.card_tag, device, { automatic: true }) : null;
        if (saved) return saved;
        if (busy) throw e;
        const local = offlineLookup(action, payload);
        if (local) return local;
      }
      throw e;
    }
  }, [deviceId, device?.company_id, device?.vehicle_id, device?.kiosk_type, device?.reader_mode]);

  const meta = device ? (TYPE_META[device.kiosk_type] || TYPE_META.bus_boarding) : null;
  const Icon = meta?.icon || Bus;

  if (status === "pairing")
    return (
      <JourneyLoading battery context="Boarding tablet" label="Connecting this tablet…" company={device?.company_name ? {name:device.company_name,logo_url:device.company_logo_url} : null} vehicle={device?.context?.vehicle} onRetry={() => window.location.reload()} />
    );

  if (status === "error")
    return (
      <div className="min-h-[100dvh] flex items-center justify-center p-4 bg-gradient-to-br from-primary/15 via-background to-background">
        <Card className="max-w-md w-full rounded-3xl shadow-xl border-border/60 animate-in fade-in zoom-in-95 duration-300">
          <CardContent className="pt-8 pb-8 text-center space-y-5">
            <div className="mx-auto w-16 h-16 rounded-full bg-destructive/10 grid place-items-center">
              <AlertCircle className="w-9 h-9 text-destructive" />
            </div>
            <p className="text-sm text-muted-foreground">{error}</p>
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">Have a pairing code? Enter it below to reconnect this tablet.</p>
              <div className="flex gap-2">
                <Input
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value.toUpperCase())}
                  placeholder="Pairing code"
                  className="text-center tracking-widest h-12 text-lg"
                  onKeyDown={(e) => { if (e.key === "Enter" && manualCode.trim()) pairWithCode(manualCode.trim()); }}
                />
                <Button className="h-12 px-6" onClick={() => pairWithCode(manualCode.trim())} disabled={!manualCode.trim() || pairing}>
                  {pairing ? "Pairing…" : "Pair"}
                </Button>
              </div>
            </div>
            <Button variant="outline" className="w-full h-11" onClick={() => { forgetDeviceToken(deviceId); localStorage.removeItem("tt_kiosk_device_id"); forgetTablet(); window.location.reload(); }}>Retry</Button>
            {/* A tablet set up for the wrong job (say, now a driver tablet). */}
            <Button asChild variant="ghost" className="w-full h-11"><Link to={CHOOSE_SCREEN_PATH}>Choose tablet screen</Link></Button>
          </CardContent>
        </Card>
      </div>
    );

  // bus_boarding owns the whole viewport (top status bar, live map backdrop,
  // two-panel layout) — it doesn't fit inside the generic small centered
  // card the other two kiosk types use, and a big tablet has room to spare.
  // The signing tablet is the guests' own screen for signing for jobs (it
  // shows the driver's name sign itself, in front of its job controls).
  if (device?.kiosk_type === "job_signing") return <JobSigningKiosk device={device} deviceId={deviceId} online={online} onBusChanged={moveToBus} />;

  if (device?.kiosk_type === "bus_boarding" && layout === "info") return <BusInfoDisplay device={device} online={online} invoke={invoke} />;

  if (device?.kiosk_type === "bus_boarding") {
    return (
      <>
        <BusBoardingKiosk invoke={invoke} device={device} directoryInfo={savedList} online={online} layout={layout} />
        {!online && <OfflineChip savedList={savedList} />}
      </>
    );
  }

  return (
    <div className="min-h-[100dvh] flex items-center justify-center p-4 bg-gradient-to-br from-primary/15 via-background to-background">
      <div className="max-w-md w-full space-y-4">
        <Card className="relative rounded-3xl shadow-xl border-border/60 overflow-hidden animate-in fade-in slide-in-from-top-4 duration-500">
          <div className="absolute top-3 right-3 z-10 flex items-center gap-2"><TabletBattery /><KioskConnectionBadge online={online} /></div>
          <CardHeader className="text-center pb-4 pt-6">
            {device?.company_logo_url ? (
              <img
                src={device.company_logo_url}
                alt={device.company_name || "Company logo"}
                className="mx-auto w-16 h-16 rounded-2xl object-cover shadow-md mb-2"
              />
            ) : (
              <div className="mx-auto w-14 h-14 rounded-2xl bg-gradient-to-br from-primary to-primary/60 grid place-items-center mb-2 shadow-md">
                <CheckCircle2 className="w-7 h-7 text-primary-foreground" />
              </div>
            )}
            <CardTitle className="text-lg flex items-center justify-center gap-2">
              <Icon className="w-5 h-5 text-primary" /> {meta?.label || "Kiosk"}
            </CardTitle>
          </CardHeader>
          {(device?.company_name || device?.vehicle_name) && (
            <CardContent className="pt-0 pb-5 flex flex-wrap justify-center gap-2 text-sm text-muted-foreground">
              {device?.company_name && (
                <span className="flex items-center gap-1.5 font-medium"><Building2 className="w-4 h-4" /> {device.company_name}</span>
              )}
              {device?.vehicle_name && (
                <span className="flex items-center gap-1.5"><Bus className="w-4 h-4" /> {device.vehicle_name}</span>
              )}
            </CardContent>
          )}
        </Card>

        <div key={device?.kiosk_type} className="animate-in fade-in zoom-in-95 duration-300">
          {["badge_registry", "front_desk"].includes(device?.kiosk_type) && (
            <div className="rounded-3xl border border-border bg-card p-8 text-center space-y-2 shadow-xl">
              <CreditCard className="w-10 h-10 mx-auto text-muted-foreground" />
              <p className="text-xl font-semibold">This kiosk mode has been retired</p>
              <p className="text-muted-foreground max-w-md mx-auto">
                {device?.kiosk_type === "front_desk" ? "Front-desk sign-in is no longer used: hotel front desks confirm pickups and drop-offs on the boarding/sign-in device." : "Passenger cards are now issued by an administrator in Admin → Card issuing."} Ask your administrator to switch this tablet to
                <b> Bus boarding</b> in Admin → Kiosk tablets.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function OfflineChip({ savedList }) {
  const usable = savedList?.expires && Date.parse(savedList.expires) > Date.now();
  return (
    <div role="status" className="fixed bottom-3 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-full bg-warning text-black px-4 py-2 text-sm font-semibold shadow-lg">
      <WifiOff className="w-4 h-4" />
      {usable ? "Offline — saved NFC card list available. Check-ins will sync." : "Offline — connect to download a current card list."}
    </div>
  );
}
