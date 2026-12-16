import { tabletSupportFailure } from "@/lib/tabletSupportFailure";
import { liveViewStatus, tabletCanStream } from "@/lib/liveViewStatus";
import { createSupportViewer } from "@/lib/directTabletViewer";
import { canAutoReconnect, isTransient, reconnectDelay, VIEW_REFRESH_MS } from "@/lib/viewReconnect";
import { ageText, isStale } from "@/lib/snapshotMode";
import React, { useEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
const RENEW_EVERY_MS = 120000;
const ended = s => ["ended", "expired", "failed", "denied"].includes(s);
const labels = {screen: "View screen", camera_front: "View front camera", camera_back: "View back camera"};
async function invoke(operation, extra = {}) {
 const r = await base44.functions.invoke("tabletSupport", {operation, ...extra});
 if (r.data?.error) throw Object.assign(new Error(r.data.error), {server: true});
 return r.data;
}
// compact: the video inside a Fleet workspace bus box, with a button per
// camera. capabilities: which views to offer (default: screen and both
// cameras). start: a view to ask for as soon as viewing is available, so one
// tap on the bus starts it (the admin's tap is still the request).
export default function TabletRemoteViewer({device, compact = false, capabilities = null, start = null, quality = "grid", snapshotEverySec = 0, routine = false}) {
 const [relay, setRelay] = useState(false), [enabled, setEnabled] = useState(null), [session, setSession] = useState(null);
 const [busy, setBusy] = useState(false), [error, setError] = useState(""), [live, setLive] = useState(false), [cap, setCap] = useState(null);
 const video = useRef(null), room = useRef(null), sessionRef = useRef(null), alive = useRef(false), connecting = useRef(false), epoch = useRef(0);
  const sessionListens = useRef(false), listenRef = useRef(false), [listen, setListen] = useState(false), [audioAvail, setAudioAvail] = useState(false);
  const sentQuality = useRef({}); // per session: the quality the tablet was last told
 const want = useRef({cap: null, attempts: 0, timer: null}), requestRef = useRef(null);
 const clearRoom = () => { const r = room.current; room.current = null; r?.close(); if (video.current) video.current.srcObject = null; };
 useEffect(() => {
  alive.current = true;
  invoke("config").then(r => { if (alive.current) {setEnabled(r.enabled === true);setRelay(r.relay_configured === true);setAudioAvail(r.audio_available === true);} }).catch(() => { if (alive.current) setError("Could not check viewing availability."); });
  return () => { alive.current = false; clearTimeout(want.current.timer); want.current.cap = null; epoch.current++; clearRoom(); const s = sessionRef.current; sessionRef.current = null; if(s) void invoke("end", {session_id:s.id}).catch(()=>{}); };
 }, []);
 const stop = async () => {
  const s = sessionRef.current;
  clearTimeout(want.current.timer); want.current.cap = null;
  epoch.current++; clearRoom(); setLive(false); setBusy(true);
  try { if (s) await invoke("end", {session_id:s.id}); sessionRef.current = null; setSession(null); }
  catch { setError("Viewer closed. Could not confirm tablet shutdown; its authorization check and expiry remain active."); }
  finally { if(alive.current) setBusy(false); }
 };
 // Ask for a view. auto: a restart after a dropped connection, not a new tap by the admin.
 const request = async (capability, auto = false) => {
  clearTimeout(want.current.timer);
  if (!auto) want.current.attempts = 0;
  want.current.cap = canAutoReconnect(capability) ? capability : null;
  const listenWanted = !compact && audioAvail && capability !== "screen" && listenRef.current;
  sessionListens.current = listenWanted;
  setBusy(true); setError(""); setCap(capability);
  try {
   const r = await invoke("request", {device_id:device.id, capability, ...(routine ? {routine:true} : {}), ...(listenWanted ? {listen:true} : {})});
   if(!alive.current || (auto && want.current.cap !== capability)) { await invoke("end", {session_id:r.session.id}); return; }
   sessionRef.current = r.session; setSession(r.session);
  } catch(e) {
   if(!alive.current) return;
   // A network failure or a still-closing earlier session is worth retrying. Anything else the server
   // refused (permission removed, viewing disabled, tablet not ready) is shown and stops the retries.
   const transient = isTransient(e);
   if(auto && transient && want.current.cap === capability) retryLater(capability, "Reconnecting");
   else { want.current.cap = null; setError(e.message || "Could not request viewing."); }
  }
  finally { if(alive.current) setBusy(false); }
 };
 // Try again later, quietly, until the admin stops viewing. Backs off so a dead network uses no data.
 const retryLater = (capability, why) => {
  const w = want.current;
  if (!alive.current || w.cap !== capability) return;
  const wait = reconnectDelay(w.attempts++);
  setError(`${why}… next try in ${Math.round(wait / 1000)}s.`);
  clearTimeout(w.timer);
  w.timer = setTimeout(() => { if (alive.current && w.cap === capability) void requestRef.current(capability, true); }, wait);
 };
 requestRef.current = request;
 // The connection is gone. Close it and, for cameras, start again by itself.
 const lost = (sessionId, why) => {
  clearRoom(); setLive(false);
  void invoke("end", {session_id:sessionId}).catch(()=>{});
  sessionRef.current = null; setSession(null);
  const capability = want.current.cap;
  if (capability) retryLater(capability, why); else setError(why);
 };
 // Relay credentials last an hour. A camera view that is still wanted starts a fresh session shortly
 // before then, so a long view never dies when the credential does.
 useEffect(() => {
  if (!session?.id) return undefined;
  const id = session.id;
  const timer = setTimeout(() => { if (alive.current && want.current.cap && sessionRef.current?.id === id) { want.current.attempts = 0; lost(id, "Refreshing the connection"); } }, VIEW_REFRESH_MS);
  return () => clearTimeout(timer);
 }, [session?.id]);
 useEffect(() => {
  if (!session?.id) return undefined;
  let cancelled = false, timer, polling = false, lastRenew = Date.now();
  const generation = epoch.current, isCancelled = () => cancelled || generation !== epoch.current;
  const tick = async () => {
   if(isCancelled() || polling) return;
   polling = true;
   try {
    const result = await invoke("status", {session_id:session.id});
    if(isCancelled()) return;
    const s = result.session; setSession(s);
    if(ended(s.state) || Date.parse(s.expires_at) <= Date.now()) {
     if(want.current.cap && ["ended","expired","failed"].includes(s.state)) { lost(s.id, "Viewing session ended"); return; }
     clearRoom(); setLive(false); sessionRef.current = null; return;
    }
    // Keep the lease alive while this admin is watching; it ends when they stop, leave or lose permission.
    if(["connecting","active"].includes(s.state) && Date.now() - lastRenew > RENEW_EVERY_MS) {
     const renewed = await invoke("renew", {session_id:s.id});
     if(isCancelled()) return;
     lastRenew = Date.now(); setSession(renewed.session);
    }
    if(result.offer_ready === true && !room.current && !connecting.current) {
     connecting.current = true;
     try {
      const auth = await invoke("viewer", {session_id:s.id});
      if(isCancelled()) return;
      const r = createSupportViewer({video:video.current,audio:sessionListens.current,isCancelled,onEnded:()=>{
       if(!isCancelled()) lost(s.id, "Video connection ended");
      }});
      room.current = r;
      await r.connect(auth, sdp => invoke("answer",{session_id:s.id,sdp}));
      if(isCancelled()) r.close();
     } finally { connecting.current = false; }
    }
   } catch {
    if(!isCancelled()) { lost(session.id, "Viewing connection lost"); return; }
   } finally { polling = false; }
   if(!isCancelled()) timer = setTimeout(tick, 5000);
  };
  void tick();
  return () => { cancelled = true; clearTimeout(timer); clearRoom(); };
 }, [session?.id]);
 // Enlarged views get a better picture; back in the grid they drop to the low-data one. The tablet follows
 // on its next check-in, without reconnecting. New sessions always start low and are raised if still enlarged.
 useEffect(() => {
  if (!session?.id || ended(session.state) || cap === "screen") return;
  if ((sentQuality.current[session.id] || "grid") === quality) return;
  sentQuality.current[session.id] = quality;
  void invoke("quality", {session_id: session.id, quality}).catch(() => { delete sentQuality.current[session.id]; });
 }, [session?.id, session?.state, quality, cap]);
// Snapshot mode: connect briefly, keep one frame, close the view, and connect again after the interval.
 // The picture is always labelled as a snapshot with its age, and never as live video.
 const snap = snapshotEverySec > 0;
 const [shot, setShot] = useState(null), [, setTick] = useState(0);
 const snapTimer = useRef(null);
 useEffect(() => () => clearTimeout(snapTimer.current), []);
 useEffect(() => { if (!snap) return undefined; const t = setInterval(() => setTick(n => n + 1), 5000); return () => clearInterval(t); }, [snap]);
 useEffect(() => {
  if (!snap || !live) return undefined;
  const capability = cap;
  const t = setInterval(async () => {
   const v = video.current;
   if (!v || !v.videoWidth || v.readyState < 2) return;
   clearInterval(t);
   try {
    const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d").drawImage(v, 0, 0);
    setShot({url: c.toDataURL("image/jpeg", 0.7), at: Date.now()});
   } catch { return; }
   await stop();
   if (alive.current) snapTimer.current = setTimeout(() => { if (alive.current) void requestRef.current(capability, true); }, snapshotEverySec * 1000);
  }, 300);
  return () => clearInterval(t);
 }, [snap, live]);
 const active = session && !ended(session.state);
 // In the order asked for (the Fleet workspace puts the back camera first).
 const offered = capabilities ? capabilities.filter(key => labels[key]).map(key => [key, labels[key]]) : Object.entries(labels);
 const ready = enabled === true && tabletCanStream(device);
 const autoStarted = useRef(false);
 useEffect(() => {
  if (!start || !ready || autoStarted.current) return;
  autoStarted.current = true;
  void request(start);
 }, [start, ready]); // once, when viewing becomes available
 // One tap to change camera: end the current view, then ask for the other.
 const switchTo = async capability => {
  if (busy || (active && cap === capability)) return;
  if (sessionRef.current) await stop();
  await request(capability);
 };
 if (compact) {
  const camName = key => (key === "camera_front" ? "Front camera" : key === "camera_back" ? "Back camera" : "Screen");
  return <section className="space-y-2" aria-label="Remote tablet viewing">
   <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-black">
    {snap && shot && <img src={shot.url} alt="Latest snapshot, not live" className="h-full w-full object-contain" />}
    <video ref={video} onPlaying={() => { if(room.current && video.current?.readyState >= 2) { want.current.attempts = 0; setLive(true); } }} autoPlay playsInline muted aria-label="Tablet live video" className={snap ? "pointer-events-none absolute h-1 w-1 opacity-0" : live ? "h-full w-full object-contain" : "hidden"} />
    {snap
     ? <span className={`absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-caption font-semibold text-white ${shot && isStale(Date.now() - shot.at, snapshotEverySec) ? "bg-warning/90" : "bg-black/65"}`}>{shot ? `Snapshot · ${ageText(Date.now() - shot.at)}${isStale(Date.now() - shot.at, snapshotEverySec) ? " · out of date" : ""} · not live` : "Snapshot · waiting for the first picture"}</span>
     : live
     ? <span className="absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-full bg-black/65 px-2 py-0.5 text-caption font-semibold text-white"><span className="h-2 w-2 rounded-full bg-danger" aria-hidden="true" />Live · {camName(cap).toLowerCase()}</span>
     : <p role="status" className="absolute inset-0 grid place-items-center p-3 text-center text-body-sm text-white">{liveViewStatus({enabled, device, busy, session})}</p>}
   </div>
   <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Camera">
    {offered.map(([key]) => <button key={key} type="button" aria-pressed={!!active && cap === key} disabled={busy || !ready} onClick={() => switchTo(key)} className={`min-h-9 rounded-lg border px-2.5 text-caption font-semibold disabled:opacity-50 ${active && cap === key ? "border-primary bg-primary/10" : "border-border hover:bg-accent"}`}>{camName(key)}</button>)}
    {active && !snap && <span className="ml-auto text-caption text-muted-foreground">Stays live until stopped</span>}
    {snap && <span className="ml-auto text-caption text-muted-foreground">Snapshot every {snapshotEverySec >= 60 ? `${snapshotEverySec / 60} min` : `${snapshotEverySec} s`}</span>}
   </div>
   {error && <p role="alert" className="text-caption text-destructive">{error}</p>}
  </section>;
 }
 return <section className={compact ? "space-y-2" : "space-y-3 border rounded-xl p-3"} aria-label="Remote tablet viewing">
  {!compact && <h3 className="font-semibold">Screen & camera</h3>}
  {!compact && <p className="text-sm text-muted-foreground">Admin-only live viewing. Updated fleet tablets accept requests automatically. Android may still ask for camera or screen-sharing permission. A Stop button stays visible. Live viewing continues until you stop it. Live sessions are not recorded here. Saved dashcam videos are under Saved recordings.</p>}
  {enabled === false && <p role="status" className="text-sm">Direct remote viewing is not enabled yet.</p>}
  {enabled === true && !relay && <p className="text-sm">Direct connection mode. Some mobile and Wi-Fi networks need a relay before video can connect.</p>}
  {device.helper_health?.support_transport !== "webrtc" && <p className="text-sm">Requires the direct-viewing kiosk update.</p>}
  {audioAvail && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={listen} disabled={active} onChange={e => { listenRef.current = e.target.checked; setListen(e.target.checked); }} />Also listen to the bus (camera views only). The tablet shows that sound is on, and this is logged. Sound is never recorded.</label>}
  <div className="flex flex-wrap gap-2">{offered.map(([key,label]) => <Button key={key} variant="outline" disabled={busy || active || enabled !== true || device.helper_health?.support_available !== true || device.helper_health?.support_transport !== "webrtc" || !device.paired} onClick={()=>request(key)}>{label}</Button>)}</div>
  {session && <div className="space-y-2">
   <p role="status">{live ? "Live video" : session.state === "requested" ? "Waiting for tablet to check in" : session.state === "waiting_permission" ? "Waiting for tablet startup or Android permission" : ["connecting","active"].includes(session.state) ? "Connecting video…" : "Session " + session.state}</p>
   {session.state === "failed" && session.failure_code && <p role="alert" className="text-sm text-destructive">{tabletSupportFailure(session.failure_code)}</p>}
   {active && <p className="text-xs">Stays live until you stop it.{sessionListens.current ? " Listening to the bus: sound is on." : ""}</p>}
   <video ref={video} onPlaying={() => { if(room.current && video.current?.readyState >= 2) { want.current.attempts = 0; setLive(true); } }} autoPlay playsInline muted={!sessionListens.current} aria-label="Tablet live video" className={live ? "w-full max-h-[55dvh] bg-black rounded-lg object-contain" : "hidden"} />
   {active && <Button disabled={busy} variant="destructive" onClick={stop}>Stop viewing</Button>}
  </div>}
  {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
 </section>;
}
