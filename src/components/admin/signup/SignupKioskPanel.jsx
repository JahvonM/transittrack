import React, { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { AlertCircle, Check, CheckCircle2, Eye, Film, Hand, KeyRound, ListChecks, Loader2, Lock, MessageSquare, Plus, QrCode, RotateCcw, ShieldCheck, Tablet, Trash2, Unplug, Upload, X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { confirmAction } from "@/components/ConfirmHost";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/use-toast";
import { MAX_VIDEO_BYTES, pairLink } from "@/lib/signupKiosk";
import { Segmented } from "@/components/admin/kit";
import { Textarea } from "@/components/ui/textarea";
import ListSkeleton from "@/components/ListSkeleton";
import { siteOrigin } from "@/lib/appOrigin";
import { useAuth } from "@/lib/AuthContext";
import { isMainAdmin } from "@/lib/mainAdmin";

// Admin → Sign-up day → Sign-up iPads: connect iPads by QR, watch what each
// one is typing as it is typed, and choose what they show (functions signupKiosk).

const STEP = { welcome: "Waiting for someone", details: "Typing their details", waiting: "Waiting for you to approve them", photo: "Taking their photo", codes: "Looking at their codes", pickup: "Choosing a pickup spot", done: "Finished" };
const SCREEN = { company_code: "Company code", join_qr: "Join QR", message: "Message", lock: "Locked" };
const REFRESH_MS = 2000;
const errorText = (e, fallback) => e?.response?.data?.error || e?.message || fallback;

function PairQr({ code, expiresAt, onClose }) {
  const [png, setPng] = useState("");
  const link = pairLink(siteOrigin(), code);
  useEffect(() => { QRCode.toDataURL(link, { width: 480, margin: 1 }).then(setPng).catch(() => setPng("")); }, [link]);
  return (
    <div className="space-y-3 rounded-xl border border-primary/40 bg-primary/5 p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">Scan this with the iPad's camera</p>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close the QR"><X className="h-4 w-4" /></Button>
      </div>
      {png ? <img loading="lazy" decoding="async" src={png} alt="QR to connect a sign-up iPad" className="h-56 w-56 rounded-lg bg-white p-2" /> : <div className="h-56 w-56 animate-pulse rounded-lg bg-muted" />}
      <p className="text-body-sm text-muted-foreground">It opens the sign-up screen and connects by itself. Or open <b>{siteOrigin()}/kiosk/signup</b> on the iPad and scan it there. Works until {new Date(expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.</p>
    </div>
  );
}

function KioskCard({ kiosk, onScreen, onRemove, canManage }) {
  const [message, setMessage] = useState("");
  const draft = kiosk.live?.draft || {};
  const typed = [["Name", draft.name], ["Email", draft.email], ["Phone", draft.phone], ["Staff number", draft.employee_id], ["Pickup spot", draft.pickup_name]].filter(([, v]) => v);
  const showing = SCREEN[kiosk.screen?.kind];
  const busy = !kiosk.paired;
  // They tapped Call the desk on the iPad. Anything put on its screen answers it.
  const help = kiosk.paired && kiosk.online && !!kiosk.live?.help;
  return (
    <li className={`space-y-3 rounded-xl border bg-card p-3 ${help ? "border-warning ring-2 ring-warning/40" : "border-border"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Tablet className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        <p className="font-semibold">{kiosk.label}</p>
        <span className={`rounded-full px-2 py-0.5 text-caption ${kiosk.online ? "bg-success/15 text-success" : "bg-secondary text-muted-foreground"}`}>{!kiosk.paired ? "Waiting to connect" : kiosk.online ? "Online" : "Offline"}</span>
        {showing && <span className="rounded-full bg-warning/15 px-2 py-0.5 text-caption text-warning">Showing: {showing}</span>}
      </div>
      {help && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg bg-warning/15 p-2.5">
          <Hand className="h-5 w-5 text-warning" aria-hidden="true" />
          <p className="flex-1 font-semibold">Needs help{draft.name ? `: ${draft.name}` : ""}</p>
          <Button size="sm" onClick={() => onScreen(kiosk, { kind: "message", text: "Someone from the desk is on the way" })}>I'm on my way</Button>
        </div>
      )}
      {kiosk.paired && (
        <div className="rounded-lg bg-secondary/60 p-2.5" aria-live="polite">
          <p className="flex items-center gap-1.5 text-body-sm font-medium"><Eye className="h-4 w-4" aria-hidden="true" />{STEP[kiosk.live?.step] || "Waiting for someone"}</p>
          {typed.length > 0 && <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-body-sm">{typed.map(([k, v]) => <React.Fragment key={k}><dt className="text-muted-foreground">{k}</dt><dd className="break-all">{v}</dd></React.Fragment>)}</dl>}
        </div>
      )}
      {kiosk.paired && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onScreen(kiosk, { kind: "company_code" })}><KeyRound className="h-4 w-4" aria-hidden="true" /> Show company code</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onScreen(kiosk, { kind: "join_qr" })}><QrCode className="h-4 w-4" aria-hidden="true" /> Show join QR</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onScreen(kiosk, { kind: "lock" })}><Lock className="h-4 w-4" aria-hidden="true" /> Lock</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onScreen(kiosk, { kind: "start" })}><RotateCcw className="h-4 w-4" aria-hidden="true" /> Back to start</Button>
          {showing && <Button size="sm" disabled={busy} onClick={() => onScreen(kiosk, { kind: "none" })}><X className="h-4 w-4" aria-hidden="true" /> Clear the screen</Button>}
        </div>
      )}
      {kiosk.paired && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (message.trim()) { onScreen(kiosk, { kind: "message", text: message.trim() }); setMessage(""); } }}>
          <Input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Message for this iPad, e.g. Please see the desk" aria-label={`Message for ${kiosk.label}`} />
          <Button type="submit" size="sm" variant="outline" disabled={!message.trim()}><MessageSquare className="h-4 w-4" aria-hidden="true" /> Show</Button>
        </form>
      )}
      {canManage && <Button size="sm" variant="ghost" className="text-danger" onClick={() => onRemove(kiosk)}><Unplug className="h-4 w-4" aria-hidden="true" /> Disconnect</Button>}
    </li>
  );
}

// The videos every iPad of this hotel plays while nobody is using it.
function KioskVideos({ hotelId }) {
  const [videos, setVideos] = useState(null);
  const [busy, setBusy] = useState("");
  // What happened to the last upload, shown in the box until the next one:
  // { kind: "working" | "done" | "error", text }
  const [status, setStatus] = useState(null);
  const [newUri, setNewUri] = useState("");
  const call = async (action, extra = {}) => (await base44.functions.invoke("signupKiosk", { action, company_id: hotelId, ...extra })).data;
  useEffect(() => { let on = true; call("videos").then((d) => { if (on) setVideos(d.videos || []); }).catch(() => { if (on) setVideos([]); }); return () => { on = false; }; }, [hotelId]);  
  const upload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const fail = (title, text) => { setStatus({ kind: "error", text: `${title}. ${text}` }); toast({ title, description: text, variant: "destructive" }); };
    if (!/^video\/(mp4|quicktime|webm)$/.test(file.type)) return fail(`${file.name} isn't a video the iPads can play`, "Choose an MP4, MOV or WebM video.");
    if (file.size > MAX_VIDEO_BYTES) return fail(`${file.name} is too big (${Math.round(file.size / 1048576)} MB)`, "Keep each video under 25 MB. A 30 to 60 second clip at 720p usually is.");
    const name = file.name.replace(/\.[^.]+$/, "").slice(0, 80);
    setBusy("upload"); setNewUri("");
    setStatus({ kind: "working", text: `Uploading ${file.name} (${Math.max(1, Math.round(file.size / 1048576))} MB). Keep this page open.` });
    try {
      const { file_uri } = await base44.integrations.Core.UploadPrivateFile({ file });
      setStatus({ kind: "working", text: `Adding ${name} to the iPads…` });
      const before = new Set((videos || []).map((v) => v.uri));
      const data = await call("video_add", { file_uri, name });
      setVideos(data.videos || []);
      setNewUri((data.videos || []).find((v) => !before.has(v.uri))?.uri || "");
      setStatus({ kind: "done", text: `${name} added. The iPads start playing it within a few minutes.` });
      toast({ title: "Video added", description: "The iPads start playing it within a few minutes." });
    } catch (err) { fail(`Couldn't add ${name}`, errorText(err, "Try again.")); }
    finally { setBusy(""); }
  };
  const remove = async (v) => {
    if (!(await confirmAction({ title: `Remove ${v.name}?`, description: "The iPads stop playing it.", confirmLabel: "Remove video" }))) return;
    setBusy(v.uri);
    try { setVideos((await call("video_remove", { uri: v.uri })).videos || []); }
    catch (err) { toast({ title: "Couldn't remove it", description: errorText(err, "Try again."), variant: "destructive" }); }
    finally { setBusy(""); }
  };
  return (
    <div className="space-y-2 rounded-xl border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto flex items-center gap-1.5 font-semibold"><Film className="h-4 w-4" aria-hidden="true" /> Videos when nobody is using an iPad</p>
        <label className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 text-sm font-medium ${busy === "upload" ? "pointer-events-none opacity-60" : ""}`}>
          {busy === "upload" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />} {busy === "upload" ? "Uploading…" : "Upload a video"}
          <input type="file" accept="video/mp4,video/quicktime,video/webm" className="sr-only" onChange={upload} aria-label="Upload a video for the iPads" />
        </label>
      </div>
      <p className="text-body-sm text-muted-foreground">They play silently, one after another, after 20 seconds without a touch. MP4, MOV or WebM, up to 25 MB each, at most 10.</p>
      {status && (
        <div role={status.kind === "error" ? "alert" : "status"} className={`flex items-start gap-2 rounded-lg px-3 py-2 text-body-sm ${status.kind === "error" ? "border border-destructive/50 bg-destructive/15" : status.kind === "done" ? "border border-success/50 bg-success/15" : "bg-secondary"} text-foreground}`}>
          {status.kind === "working" ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" aria-hidden="true" /> : status.kind === "done" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />}
          <span className="flex-1 font-medium">{status.text}</span>
          {status.kind !== "working" && <button type="button" className="shrink-0 opacity-70 hover:opacity-100" onClick={() => setStatus(null)} aria-label="Dismiss"><X className="h-4 w-4" /></button>}
        </div>
      )}
      {videos === null ? <ListSkeleton rows={2} rowClassName="h-10" label="Loading…" /> : videos.length === 0 ? <p className="text-body-sm text-muted-foreground">No videos yet.</p> : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {videos.map((v) => (
            <li key={v.uri} className={`flex items-center gap-2 rounded-lg p-2 ${v.uri === newUri ? "bg-success/10 ring-1 ring-success/40" : "bg-secondary/60"}`}>
              <video src={v.url} className="h-14 w-24 shrink-0 rounded bg-black object-cover" muted playsInline preload="metadata" />
              <span className="min-w-0 flex-1 truncate text-body-sm">{v.name}</span>
              {v.uri === newUri && <span className="shrink-0 rounded-full bg-success/15 px-2 py-0.5 text-caption font-medium text-success">New</span>}
              <Button size="icon" variant="ghost" className="text-danger" disabled={busy === v.uri} onClick={() => remove(v)} aria-label={`Remove ${v.name}`}><Trash2 className="h-4 w-4" /></Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Sign-ups on the iPads that wait for the desk: approve or refuse each.
const REASON = { not_on_list: "Staff number not on the list", approval_on: "Every sign-up needs approval" };
function Waiting({ people, kiosks, onAnswer }) {
  if (!people.length) return null;
  const label = (id) => kiosks.find((k) => k.id === id)?.label || "An iPad";
  return (
    <div className="space-y-2 rounded-xl border border-warning bg-warning/10 p-3" role="region" aria-label="Waiting for approval">
      <p className="flex items-center gap-1.5 font-semibold"><ShieldCheck className="h-4 w-4" aria-hidden="true" /> Waiting for approval ({people.length})</p>
      <ul className="space-y-2">
        {people.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-card p-2.5">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{p.name}</p>
              <p className="break-all text-body-sm text-muted-foreground">{[p.email, p.employee_id && `Staff number ${p.employee_id}`, label(p.device_id)].filter(Boolean).join(" · ")}</p>
              <p className="text-caption text-warning">{REASON[p.reason] || REASON.approval_on}</p>
            </div>
            <Button size="sm" onClick={() => onAnswer(p, true)}><Check className="h-4 w-4" aria-hidden="true" /> Approve</Button>
            <Button size="sm" variant="outline" onClick={() => onAnswer(p, false)}><X className="h-4 w-4" aria-hidden="true" /> Refuse</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Who can sign up on this hotel's iPads: its staff number list, and approval.
function KioskRules({ hotelId }) {
  const [rules, setRules] = useState(null);
  const [ids, setIds] = useState("");
  const [busy, setBusy] = useState(false);
  const call = async (action, extra = {}) => (await base44.functions.invoke("signupKiosk", { action, company_id: hotelId, ...extra })).data;
  useEffect(() => {
    let on = true;
    setRules(null);
    call("rules").then((d) => { if (on) { setRules(d); setIds((d.staff_ids || []).join("\n")); } }).catch(() => { if (on) setRules({ check: "off", approval: false, staff_ids: [], failed: true }); });
    return () => { on = false; };
  }, [hotelId]);  
  const save = async (patch, done) => {
    setBusy(true);
    try { const d = await call("save_rules", patch); setRules(d); setIds((d.staff_ids || []).join("\n")); toast({ title: done }); }
    catch (e) { toast({ title: "Couldn't save that", description: errorText(e, "Try again."), variant: "destructive" }); }
    finally { setBusy(false); }
  };
  const readFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) setIds((await file.text()).split(/\r?\n/).map((line) => line.split(/[,;\t]/)[0]).join("\n"));
  };
  if (!rules) return <ListSkeleton rows={1} rowClassName="h-10" label="Loading…" />;
  const count = rules.staff_ids?.length || 0;
  return (
    <details className="rounded-xl border border-border p-3" open={rules.check !== "off" || rules.approval || undefined}>
      <summary className="cursor-pointer font-semibold"><ListChecks className="mr-1.5 inline h-4 w-4" aria-hidden="true" />Who can sign up on the iPads</summary>
      <div className="mt-3 space-y-4">
        <div className="space-y-2">
          <p className="text-body-sm font-semibold">Check staff numbers</p>
          <Segmented label="Check staff numbers" value={rules.check} onChange={(v) => save({ check: v }, v === "off" ? "Staff numbers aren't checked" : "Saved")}
            options={[{ value: "off", label: "Don't check" }, { value: "flag", label: "Ask me if not on the list" }, { value: "require", label: "Only people on the list" }]} />
          <p className="text-body-sm text-muted-foreground">{rules.check === "require" ? "Someone whose staff number isn't on the list can't sign up on an iPad." : rules.check === "flag" ? "Someone whose staff number isn't on the list waits on the iPad until you approve them here." : "Anyone can sign up on the iPads while a sign-up day is running."}{rules.check !== "off" && !count ? " Add the hotel's staff numbers below first: with no list, nobody is checked." : ""}</p>
        </div>
        <div className="space-y-2">
          <label htmlFor={`staff-ids-${hotelId}`} className="text-body-sm font-semibold">The hotel's staff numbers ({count})</label>
          <Textarea id={`staff-ids-${hotelId}`} rows={5} value={ids} onChange={(e) => setIds(e.target.value)} placeholder={"One per line, or paste a column from a spreadsheet\nE1024\nE1025"} className="font-mono text-body-sm" />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => save({ staff_ids: ids }, "Staff numbers saved")}>{busy ? "Saving…" : "Save staff numbers"}</Button>
            <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 text-sm font-medium">
              <Upload className="h-4 w-4" aria-hidden="true" /> Read a CSV file
              <input type="file" accept=".csv,.txt,text/csv,text/plain" className="sr-only" onChange={readFile} aria-label="Read staff numbers from a CSV file" />
            </label>
          </div>
          <p className="text-caption text-muted-foreground">Spaces and dashes don't matter: E-1024 and e1024 match. From a CSV, the first column is used.</p>
        </div>
        <label className="flex items-start gap-2 text-body-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={rules.approval} disabled={busy} onChange={(e) => save({ approval: e.target.checked }, e.target.checked ? "Every sign-up now waits for you" : "Sign-ups go ahead without approval")} />
          <span><b>Approve every sign-up here first.</b> Nothing is made until you tap Approve; then their codes show on the iPad.</span>
        </label>
      </div>
    </details>
  );
}

export default function SignupKioskPanel({ hotelId, onKiosks }) {
  // Connecting and disconnecting iPads is a main admin's (lib/mainAdmin.js);
  // every admin runs the sign-up day on the iPads already connected.
  const { user } = useAuth();
  const canManage = isMainAdmin(user);
  const [kiosks, setKiosks] = useState(null);
  const [pairing, setPairing] = useState(null);
  const [open, setOpen] = useState(true);
  const [waiting, setWaiting] = useState([]);
  const call = useCallback(async (action, extra = {}) => (await base44.functions.invoke("signupKiosk", { action, ...extra })).data, []);
  const load = useCallback(async () => {
    try {
      const data = await call("list", { company_id: hotelId });
      const list = data.kiosks || [];
      setKiosks(list); onKiosks?.(list);
      setOpen(data.open !== false); setWaiting(data.waiting || []);
    } catch { /* keep the last list */ }
  }, [call, hotelId, onKiosks]);
  useEffect(() => {
    setKiosks(null); load();
    const id = setInterval(() => { if (document.visibilityState === "visible") load(); }, REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  const add = async () => {
    try { const data = await call("pair_start", { company_id: hotelId }); setPairing(data); load(); }
    catch (e) { toast({ title: "Couldn't add an iPad", description: errorText(e, "Try again."), variant: "destructive" }); }
  };
  const onScreen = async (kiosk, screen) => {
    try { await call("screen", { device_id: kiosk.id, screen }); load(); }
    catch (e) { toast({ title: "Couldn't change that iPad's screen", description: errorText(e, "Try again."), variant: "destructive" }); }
  };
  const all = async (screen) => { for (const k of (kiosks || []).filter((k) => k.paired)) await onScreen(k, screen); };
  const onRemove = async (kiosk) => {
    if (!(await confirmAction({ title: `Disconnect ${kiosk.label}?`, description: "It stops working until you connect it again with a new QR.", confirmLabel: "Disconnect" }))) return;
    try { await call("remove", { device_id: kiosk.id }); load(); } catch (e) { toast({ title: "Couldn't disconnect it", description: errorText(e, "Try again."), variant: "destructive" }); }
  };
  const onAnswer = async (person, approve) => {
    try { await call("approve", { person_id: person.id, approve }); toast({ title: approve ? `${person.name} approved` : `${person.name} refused`, description: approve ? "Their codes are on the iPad now." : "The iPad asks them to see the desk." }); load(); }
    catch (e) { toast({ title: "Couldn't answer that", description: errorText(e, "Try again."), variant: "destructive" }); load(); }
  };
  const paired = (kiosks || []).filter((k) => k.paired);

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-3" aria-label="Sign-up iPads">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-title-sm font-bold">Sign-up iPads</h2>
        {paired.length > 1 && (
          <>
            <Button size="sm" variant="outline" onClick={() => all({ kind: "company_code" })}>All: company code</Button>
            <Button size="sm" variant="outline" onClick={() => all({ kind: "none" })}>All: clear</Button>
          </>
        )}
        {canManage && <Button size="sm" onClick={add}><Plus className="h-4 w-4" aria-hidden="true" /> Add an iPad</Button>}
      </div>
      {!canManage && <p role="note" className="text-body-sm text-muted-foreground">You can run the sign-up day on the iPads already connected. Connecting or disconnecting an iPad is for the main admin.</p>}
      {!open && <p role="note" className="flex items-center gap-2 rounded-lg bg-secondary p-2.5 text-body-sm"><Lock className="h-4 w-4 shrink-0" aria-hidden="true" />Sign-up is closed on the iPads until you start a sign-up day.</p>}
      <Waiting people={waiting} kiosks={kiosks || []} onAnswer={onAnswer} />
      {pairing && <PairQr code={pairing.pairing_code} expiresAt={pairing.expires_at} onClose={() => setPairing(null)} />}
      <KioskRules hotelId={hotelId} />
      <KioskVideos hotelId={hotelId} />
      <details className="rounded-xl border border-border p-3 text-body-sm">
        <summary className="cursor-pointer font-semibold">Setting up an iPad, and locking it to the sign-up screen</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>Plug the iPad in and connect it to Wi-Fi.</li>
          <li>Make it full screen: on the iPad open <b>{siteOrigin()}/kiosk/signup</b> in Safari, tap Share, then <b>Add to Home Screen</b>, then Add. Open the new <b>Sign-up</b> icon: it fills the screen with no Safari bars.</li>
          <li>Connect it from inside that icon: tap <b>Add an iPad</b> here and point the iPad at the QR on this screen (the Sign-up icon opens its own camera). A Home Screen icon keeps its own connection, so an iPad connected in Safari is connected again this way.</li>
          <li>Keep the screen on: Settings → Display &amp; Brightness → Auto-Lock → Never.</li>
          <li>Lock it to this screen: Settings → Accessibility → Guided Access → turn it on and set a passcode.</li>
          <li>Back on the sign-up screen, press the top (or home) button three times and tap <b>Start</b>. People can't leave the sign-up screen until you press it three times again and type the passcode.</li>
          <li>Each iPad stays connected for 3 days, and is disconnected when you end the sign-up day. Connect it again with a new QR next time.</li>
        </ol>
      </details>
      {kiosks === null ? <ListSkeleton rows={2} rowClassName="h-10" label="Loading…" />
        : kiosks.length === 0 ? <p className="text-body-sm text-muted-foreground">{canManage ? "No iPads yet. Add one, and staff can sign themselves up on it. What they type shows here as they type." : "No iPads connected yet. The main admin connects them."}</p>
        : <ul className="grid gap-3 lg:grid-cols-2">{kiosks.map((k) => <KioskCard key={k.id} kiosk={k} onScreen={onScreen} onRemove={onRemove} canManage={canManage} />)}</ul>}
    </section>
  );
}
