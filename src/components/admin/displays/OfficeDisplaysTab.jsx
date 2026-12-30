import React, { useCallback, useEffect, useMemo, useState } from "react";
import { EyeOff, Eye, Link2, Maximize2, MonitorPlay, MonitorX, Moon, Plus, RefreshCw, ShieldOff, SquarePen, Tablet, Trash2, Tv, Video, VideoOff, X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { confirmAction } from "@/components/ConfirmHost";
import { EmptyState, PageActions, PageIntro, Panel, StatusChip } from "@/components/admin/kit";
import BusLoader from "@/components/BusLoader";
import { formatAge } from "@/components/system/status";
import { LAYOUT_NAMES, clock } from "@/lib/officeDisplay";
import { desktopDisplays } from "@/lib/officeDisplayDesktop";
import OfficeDisplayEditor from "./OfficeDisplayEditor";
import TvRemote from "./TvRemote";
import NotesPanel from "./NotesPanel";
import LiveBoards from "./LiveBoards";
import { useAuth } from "@/lib/AuthContext";
import { isMainAdmin } from "@/lib/mainAdmin";

// Admin → Office displays: office monitors and TVs showing a read-only view.
// "Monitor on this computer" displays open in their own window from
// McSween Transport Desktop; "paired screens" are another computer or a TV
// browser paired with a code. Server side: base44/functions/officeDisplay.

const REFRESH_MS = 10_000;
const errorText = (e, fallback) => e?.response?.data?.error || e?.data?.error || e?.message || fallback;
const call = async (action, extra = {}) => (await base44.functions.invoke("officeDisplay", { action, ...extra })).data;
const ENDED = new Set(["ended", "expired", "failed", "denied"]);
const PAIR_URL = "app.mcsweenstransport.com/display/pair";
const WALL_URL = "app.mcsweenstransport.com/tv-remote";

function screenLabel(s) {
  return `${s.label}${s.primary ? " (main screen)" : ""} · ${s.width}×${s.height}`;
}

function Status({ d, win, now }) {
  if (d.status === "revoked") return <StatusChip tone="neutral">Access revoked</StatusChip>;
  if (d.kind === "window") {
    if (win) return <StatusChip tone="success">{win.minimized ? "Open, minimized" : win.fullscreen ? "Open, full screen" : "Open in a window"}</StatusChip>;
    return <StatusChip tone="neutral">Not open</StatusChip>;
  }
  if (!d.connected) return <StatusChip tone="neutral">{d.paired_at ? "Not connected" : "Not paired yet"}</StatusChip>;
  if (d.online) return <StatusChip tone="success">Online · seen {formatAge(now - Date.parse(d.last_seen_at))}</StatusChip>;
  return <StatusChip tone="warning">Offline{d.last_seen_at ? ` · last seen ${formatAge(now - Date.parse(d.last_seen_at))}` : ""}</StatusChip>;
}

function CameraControls({ d, options, busy, act, now }) {
  const names = (d.camera_device_ids || []).map((id) => options.cameras.find((k) => k.id === id)).filter(Boolean);
  const live = (d.cameras || []).filter((c) => !ENDED.has(c.state) && Date.parse(c.expires_at) > now);
  const canStart = options.streaming && d.connected && d.status !== "revoked" && !d.blanked && names.length > 0;
  return (
    <div className="rounded-xl border border-border p-3">
      <p className="text-body-sm font-semibold">Cameras</p>
      {!names.length ? (
        <p className="text-caption text-muted-foreground">None chosen. Choose up to four in Change.</p>
      ) : (
        <ul className="mt-1 space-y-1 text-body-sm">
          {names.map((k) => {
            const s = (d.cameras || []).find((c) => c.device_id === k.id);
            const running = s && !ENDED.has(s.state) && Date.parse(s.expires_at) > now;
            return (
              <li key={k.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{k.vehicle_name} · {k.label}</span>
                {running ? <StatusChip tone="info">Viewing until {clock(s.expires_at)}</StatusChip> : s ? <StatusChip tone="neutral">Ended</StatusChip> : null}
              </li>
            );
          })}
        </ul>
      )}
      {!options.streaming && <p className="mt-2 text-caption text-muted-foreground">Direct camera viewing isn't turned on for this account yet.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" disabled={!canStart || busy} onClick={() => act("camera_start", d)}>
          <Video className="mr-1.5 h-4 w-4" aria-hidden="true" />{live.length ? "Start again" : "Start viewing"}
        </Button>
        {live.length > 0 && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act("camera_stop", d)}>
            <VideoOff className="mr-1.5 h-4 w-4" aria-hidden="true" />Stop viewing
          </Button>
        )}
      </div>
      <p className="mt-2 text-caption text-muted-foreground">Each view keeps running while the display is on and connected, stops when you stop it or the display goes away, and never restarts by itself. Muted, and nothing is recorded. Every start and stop is in the audit log.</p>
    </div>
  );
}

function DisplayCard({ d, options, bridge, win, screens, now, busy, act, onEdit, onPair, onPairWall, canManage }) {
  const [screenId, setScreenId] = useState("");
  useEffect(() => {
    if (screenId && screens.some((s) => s.id === screenId)) return;
    setScreenId(win?.screen_id || (screens.find((s) => !s.primary) || screens[0])?.id || "");
  }, [screens, win?.screen_id]);  
  const companies = options.companies.filter((c) => d.company_ids.includes(c.id)).map((c) => c.name).join(", ") || "No company";
  const scope = d.vehicle_ids.length ? `${d.vehicle_ids.length} bus${d.vehicle_ids.length === 1 ? "" : "es"}` : "All buses";
  const layouts = d.rotate ? d.rotate_layouts.map((l) => LAYOUT_NAMES[l]).join(", then ") : LAYOUT_NAMES[d.layout];
  return (
    <Panel
      title={d.name}
      icon={d.kind === "window" ? MonitorPlay : Tv}
      description={d.kind === "window" ? "Monitor or TV on a computer running McSween Transport Desktop" : "Paired screen: another computer or a TV browser"}
      actions={<><Status d={d} win={win} now={now} />{d.blanked && <StatusChip tone="warning">Blanked</StatusChip>}{!d.blanked && d.asleep && <StatusChip tone="neutral">Off: office hours</StatusChip>}</>}
    >
      <p className="text-body-sm">{layouts}</p>
      <p className="text-body-sm text-muted-foreground">{companies} · {scope} · {d.theme === "light" ? "Light" : "Dark"} · {d.text_size === "xlarge" ? "Extra large" : d.text_size === "normal" ? "Normal" : "Large"} text{d.show_guest_names ? " · Shows guest names" : ""}</p>

      {d.kind === "window" && (
        bridge ? (
          <div className="mt-4 flex flex-wrap items-end gap-2">
            <label className="flex min-w-[14rem] flex-col gap-1 text-caption font-semibold">
              Monitor
              <select className="h-10 rounded-xl border border-input bg-background px-3 text-body-sm" value={screenId} onChange={(e) => setScreenId(e.target.value)} disabled={busy}>
                {screens.map((s) => <option key={s.id} value={s.id}>{screenLabel(s)}</option>)}
              </select>
            </label>
            <Button disabled={busy || !screenId} onClick={() => act("open_window", d, { screenId })}>
              <MonitorPlay className="mr-1.5 h-4 w-4" aria-hidden="true" />{win ? "Move to this monitor" : "Open"}
            </Button>
            {win && (
              <>
                <Button variant="outline" disabled={busy} onClick={() => act("fullscreen", d)}><Maximize2 className="mr-1.5 h-4 w-4" aria-hidden="true" />{win.fullscreen ? "Leave full screen" : "Full screen"}</Button>
                <Button variant="outline" disabled={busy} onClick={() => act("refresh", d)}><RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />Refresh</Button>
                <Button variant="outline" disabled={busy} onClick={() => act("close_window", d)}><X className="mr-1.5 h-4 w-4" aria-hidden="true" />Close</Button>
              </>
            )}
            {screens.length < 2 && <p className="w-full text-caption text-muted-foreground">Only one screen is connected. Connect the TV and set Windows to Extend (see Setting up a TV below), or the display opens over this window.</p>}
          </div>
        ) : (
          <p className="mt-4 rounded-xl bg-secondary px-3 py-2 text-body-sm">Open this page in McSween Transport Desktop on the computer the TV is connected to, then choose Open.</p>
        )
      )}
      {d.kind === "paired" && canManage && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => onPair(d)}><Link2 className="mr-1.5 h-4 w-4" aria-hidden="true" />{d.connected ? "Pair a different screen" : "Pair a screen"}</Button>
          {d.connected && <Button variant="outline" disabled={busy} onClick={() => act("revoke", d)}><ShieldOff className="mr-1.5 h-4 w-4" aria-hidden="true" />Revoke access</Button>}
        </div>
      )}

      <div className="mt-4 rounded-xl border border-border px-3 py-3">
        <p className="flex items-center gap-2 text-body-sm font-semibold"><Tablet className="h-4 w-4" aria-hidden="true" />Wall iPad remote</p>
        <p className="mt-1 text-body-sm text-muted-foreground">
          {d.wall_remote
            ? `Paired${d.wall_remote.last_seen_at ? `, last used ${formatAge(now - Date.parse(d.wall_remote.last_seen_at))}` : ""}. It controls only this screen and the office notes.`
            : `An iPad by the TV that is only a remote for this screen. Open ${WALL_URL} on it and pair it with the code it shows.`}
        </p>
        {d.office_hours?.on && <p className="mt-1 flex items-center gap-1.5 text-body-sm text-muted-foreground"><Moon className="h-4 w-4" aria-hidden="true" />On {d.office_hours.start}–{d.office_hours.end}, off outside those hours</p>}
        {canManage && (
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onPairWall(d)}><Link2 className="mr-1.5 h-4 w-4" aria-hidden="true" />{d.wall_remote ? "Pair a different iPad" : "Pair a wall iPad"}</Button>
            {d.wall_remote && <Button size="sm" variant="outline" disabled={busy} onClick={() => act("remote_revoke", d)}><ShieldOff className="mr-1.5 h-4 w-4" aria-hidden="true" />Remove wall remote</Button>}
          </div>
        )}
      </div>

      {d.layout === "cameras" && <div className="mt-4"><CameraControls d={d} options={options} busy={busy} act={act} now={now} /></div>}

      <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
        {canManage && <Button variant="outline" size="sm" disabled={busy} onClick={() => onEdit(d)}><SquarePen className="mr-1.5 h-4 w-4" aria-hidden="true" />Change</Button>}
        <Button variant="outline" size="sm" disabled={busy} onClick={() => act("blank", d)}>
          {d.blanked ? <Eye className="mr-1.5 h-4 w-4" aria-hidden="true" /> : <EyeOff className="mr-1.5 h-4 w-4" aria-hidden="true" />}{d.blanked ? "Show screen" : "Blank screen"}
        </Button>
        {canManage && <Button variant="outline" size="sm" disabled={busy} onClick={() => act("delete", d)} className="text-destructive"><Trash2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Delete</Button>}
      </div>
    </Panel>
  );
}

function PairDialog({ display, onClose, onDone, wall = false }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { setCode(""); setError(""); }, [display?.id]);
  const submit = async (e) => {
    e?.preventDefault();
    setBusy(true); setError("");
    try { await call(wall ? "remote_pair_approve" : "pair_approve", { display_id: display.id, code }); onDone(); }
    catch (err) { setError(errorText(err, wall ? "Couldn't pair that iPad." : "Couldn't pair that screen.")); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={!!display} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{wall ? `Pair the wall iPad for ${display?.name}` : `Pair a screen as ${display?.name}`}</DialogTitle>
            <DialogDescription>
              {wall
                ? <>On the iPad, open <span className="font-semibold text-foreground">{WALL_URL}</span> in Safari. It shows a 6-character code that works once, for 10 minutes. That iPad then controls only this screen and the office notes; it can't open anything else.</>
                : <>On the TV or computer, open <span className="font-semibold text-foreground">{PAIR_URL}</span>. It shows a 6-character code that works once, for 10 minutes. Cameras never start from pairing.</>}
            </DialogDescription>
          </DialogHeader>
          <Input className="my-4 h-14 text-center font-display text-headline uppercase tracking-[0.3em]" value={code} maxLength={8} autoFocus autoComplete="off"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} aria-label={wall ? "Code shown on the iPad" : "Code shown on the screen"} placeholder="K7Q4MZ" />
          {wall && display?.wall_remote && <p className="mb-3 text-caption text-muted-foreground">The iPad paired before stops being the remote.</p>}
          {!wall && display?.connected && <p className="mb-3 text-caption text-muted-foreground">The screen paired now stops showing this display.</p>}
          {error && <p role="alert" className="mb-3 text-body-sm font-semibold text-destructive">{error}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy || code.length !== 6} disabledReason={code.length !== 6 ? "Enter the 6-digit code" : undefined}>{busy ? "Pairing…" : wall ? "Pair iPad" : "Pair screen"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SetupHelp() {
  return (
    <Panel title="Setting up a TV or second monitor" icon={Tv} className="mt-6">
      <ol className="list-decimal space-y-1.5 pl-5 text-body-sm">
        <li>Connect the TV or monitor to the office computer (HDMI or DisplayPort).</li>
        <li>On that computer press <kbd className="rounded border border-border px-1.5">Windows</kbd> + <kbd className="rounded border border-border px-1.5">P</kbd> and choose <span className="font-semibold">Extend</span>. Duplicate would show your own work on the TV. This app never changes Windows display settings for you.</li>
        <li>Optional: in Windows Settings → System → Display, choose Identify to see which number the TV is, and set its scale (100% or 150% both work).</li>
        <li>Here, add a display as a monitor on this computer, choose the TV under Monitor, and select Open. It opens full screen; F11 switches full screen, Esc leaves it.</li>
      </ol>
      <p className="mt-3 text-body-sm text-muted-foreground">
        TV browsers: pairing works in up-to-date Chrome, Edge and Firefox. Many smart-TV browsers are slow or lack the 3D map or live video; if a TV struggles, connect it to a small computer instead. Display windows close when you sign out or close the main window, and a paired screen hides what it shows after 15 minutes without a connection.
      </p>
    </Panel>
  );
}

export default function OfficeDisplaysTab() {
  const { toast } = useToast();
  // Adding, changing, pairing and deleting displays is a main admin's
  // (lib/mainAdmin.js); every admin opens, blanks and closes them.
  const { user } = useAuth();
  const canManage = isMainAdmin(user);
  const bridge = desktopDisplays();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [editing, setEditing] = useState(null); // display, or {} for a new one
  const [pairing, setPairing] = useState(null);
  const [wallPairing, setWallPairing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [screens, setScreens] = useState([]);
  const [windows, setWindows] = useState([]);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    try { setData(await call("list")); setLoadError(""); setNow(Date.now()); }
    catch (e) { setLoadError(errorText(e, "Couldn't load office displays.")); }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (!bridge) return undefined;
    const sync = () => {
      Promise.resolve(bridge.screens()).then((s) => setScreens(s || [])).catch(() => {});
      Promise.resolve(bridge.list()).then((l) => setWindows(l || [])).catch(() => {});
    };
    sync();
    const off = bridge.onChange?.((list) => { setWindows(list || []); Promise.resolve(bridge.screens()).then((s) => setScreens(s || [])).catch(() => {}); });
    return () => off?.();
  }, [bridge]);

  const options = useMemo(() => ({
    companies: data?.companies || [], vehicles: data?.vehicles || [], cameras: data?.cameras || [], streaming: !!data?.streaming, limits: data?.limits || {},
  }), [data]);
  const replace = (display) => setData((p) => (p ? { ...p, displays: p.displays.map((x) => (x.id === display.id ? display : x)) } : p));

  const act = async (what, d, extra = {}) => {
    if (what === "delete" && !(await confirmAction({ title: `Delete ${d.name}?`, description: "The screen stops showing anything straight away. This can't be undone.", confirmLabel: "Delete display" }))) return;
    if (what === "remote_revoke" && !(await confirmAction({ title: `Remove the wall remote for ${d.name}?`, description: "That iPad stops controlling the TV straight away. Pair it again with a new code to use it.", confirmLabel: "Remove wall remote" }))) return;
    if (what === "revoke" && !(await confirmAction({ title: `Revoke ${d.name}'s access?`, description: "The paired screen goes blank straight away. Pair it again with a new code to use it.", confirmLabel: "Revoke access" }))) return;
    setBusyId(d.id);
    try {
      if (what === "open_window") {
        const r = await call("window_open", { display_id: d.id });
        await bridge.open({ id: d.id, token: r.display_token, name: d.name, screen_id: extra.screenId });
      } else if (what === "close_window") {
        await Promise.resolve(bridge.close(d.id));
        await call("window_close", { display_id: d.id });
      } else if (what === "fullscreen") await bridge.fullscreen(d.id);
      else if (what === "refresh") await bridge.refresh(d.id);
      else if (what === "blank") replace((await call("blank", { display_id: d.id, blanked: !d.blanked })).display);
      else if (what === "revoke") replace((await call("revoke", { display_id: d.id })).display);
      else if (what === "remote_revoke") replace((await call("remote_revoke", { display_id: d.id })).display);
      else if (what === "delete") {
        if (windows.some((w) => w.id === d.id)) await Promise.resolve(bridge.close(d.id)).catch(() => {});
        await call("delete", { display_id: d.id });
        setData((p) => ({ ...p, displays: p.displays.filter((x) => x.id !== d.id) }));
      } else if (what === "camera_start") {
        const r = await call("camera_start", { display_id: d.id });
        replace(r.display);
        const failed = (r.results || []).filter((x) => !x.ok);
        if (failed.length) toast({ title: `${failed.length} camera${failed.length === 1 ? "" : "s"} didn't start`, description: failed.map((x) => x.error).join(" "), variant: "destructive" });
      } else if (what === "camera_stop") replace((await call("camera_stop", { display_id: d.id })).display);
      await load();
    } catch (e) {
      toast({ title: "That didn't work", description: errorText(e, "Try again."), variant: "destructive" });
    } finally { setBusyId(""); }
  };

  // The iPad remote: change what a screen shows now (cameras start with it).
  const show = async (d, layout) => {
    setBusyId(d.id);
    try {
      const r = await call("show", { display_id: d.id, layout });
      replace(r.display);
      await load();
      if (layout === "cameras") await act("camera_start", r.display);
    } catch (e) {
      toast({ title: "Couldn't change the screen", description: errorText(e, "Try again."), variant: "destructive" });
    } finally { setBusyId(""); }
  };

  // The remote's other buttons: Next/Back switch the screen, Refresh and
  // Show on TV are one-off commands the screen carries out once.
  const command = async (d, name, extra = {}) => {
    setBusyId(d.id);
    try {
      const r = await call("command", { display_id: d.id, command: name, ...(extra.app ? { app: extra.app } : {}), ...(extra.board ? { board: extra.board } : {}) });
      replace(r.display);
      if (name === "refresh") toast({ title: `Refreshing ${d.name}`, description: "It reloads within a few seconds." });
      if (name === "front") toast({ title: `Bringing McSween TV to the front`, description: "Works on a TV running the McSween TV app." });
      if (name === "home") toast({ title: `Going to the TV's home screen`, description: "Works on a TV running the McSween TV app." });
      if (name === "open_app") toast({ title: `Opening ${extra.label || "the app"} on ${d.name}` });
      if (name === "web") toast({ title: `Showing ${extra.label || "the airport board"} on ${d.name}`, description: "Press Back on the TV remote to close it. Works on a TV running the McSween TV app." });
      await load();
      if (r.display?.layout === "cameras" && (name === "next" || name === "previous")) await act("camera_start", r.display);
    } catch (e) {
      toast({ title: "Couldn't do that", description: errorText(e, "Try again."), variant: "destructive" });
    } finally { setBusyId(""); }
  };
  // Which screens take turns, and a message across the TV. Return true when done.
  const rotation = async (d, opts) => {
    setBusyId(d.id);
    try {
      replace((await call("rotation", { display_id: d.id, ...opts })).display);
      toast({ title: opts.on === false ? "Stopped taking turns" : `${d.name} takes turns`, description: opts.on === false ? "It stays on the screen it's showing." : `${opts.layouts.map((l) => LAYOUT_NAMES[l]).join(", ")}` });
      await load();
      return true;
    } catch (e) {
      toast({ title: "Couldn't do that", description: errorText(e, "Try again."), variant: "destructive" });
      return false;
    } finally { setBusyId(""); }
  };
  const message = async (d, opts) => {
    setBusyId(d.id);
    try {
      replace((await call("message", { display_id: d.id, ...opts })).display);
      toast({ title: opts.clear ? "Message taken down" : "Message on the TV", description: opts.clear ? undefined : opts.text });
      await load();
      return true;
    } catch (e) {
      toast({ title: "Couldn't do that", description: errorText(e, "Try again."), variant: "destructive" });
      return false;
    } finally { setBusyId(""); }
  };
  const video = async (d, opts) => {
    setBusyId(d.id);
    try {
      replace((await call("video", { display_id: d.id, ...opts })).display);
      toast({ title: opts.clear ? "Video stopped" : "Playing on the TV" });
      await load();
      return true;
    } catch (e) {
      toast({ title: "Couldn't do that", description: errorText(e, "Try again."), variant: "destructive" });
      return false;
    } finally { setBusyId(""); }
  };
  const blank = async (d, blanked) => {
    setBusyId(d.id);
    try { replace((await call("blank", { display_id: d.id, blanked })).display); await load(); }
    catch (e) { toast({ title: "Couldn't do that", description: errorText(e, "Try again."), variant: "destructive" }); }
    finally { setBusyId(""); }
  };

  const save = async (settings) => {
    setSaving(true);
    try {
      const r = await call("save", { display_id: editing?.id, settings });
      setEditing(null);
      await load();
      if (!editing?.id && r.display?.kind === "paired") setPairing(r.display);
      return null;
    } catch (e) { return { error: errorText(e, "Couldn't save the display.") }; }
    finally { setSaving(false); }
  };

  if (!data && !loadError) return <BusLoader label="Loading office displays" />;
  return (
    <div>
      <PageIntro>Show a read-only view of the fleet on office monitors and TVs. A display never uses your sign-in, and it only receives what you allow for it.</PageIntro>
      {canManage ? (
        <PageActions>
          <Button onClick={() => setEditing({})} disabled={!data || data.displays.length >= (data.limits?.max_displays || 20)}><Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />Add display</Button>
        </PageActions>
      ) : (
        <p role="note" className="mb-4 text-body-sm text-muted-foreground">You can open, blank and close the displays. Adding, changing, pairing and deleting them is for the main admin.</p>
      )}
      {loadError && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-body-sm">
          <span>{loadError}</span>
          <Button size="sm" variant="outline" onClick={load}>Try again</Button>
        </div>
      )}
      {data && <TvRemote displays={data.displays} busyId={busyId} onShow={show} onCommand={command} onBlank={blank} onRotation={rotation} onMessage={message} onVideo={video} />}
      {data && <NotesPanel />}
      {data && <LiveBoards displays={data.displays} busyId={busyId} onShow={(d, b) => command(d, "web", { board: b.id, label: b.name })} />}
      {data && !data.displays.length ? (
        <EmptyState icon={MonitorX} title="No office displays yet" action={canManage ? <Button onClick={() => setEditing({})}><Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />Add display</Button> : null}>
          Add one for a TV on this computer or for a screen elsewhere in the office.
        </EmptyState>
      ) : data && (
        <div className="grid gap-4 xl:grid-cols-2">
          {data.displays.map((d) => (
            <DisplayCard key={d.id} d={d} options={options} bridge={bridge} win={windows.find((w) => w.id === d.id)} screens={screens} now={now}
              busy={busyId === d.id} act={act} onEdit={setEditing} onPair={setPairing} onPairWall={setWallPairing} canManage={canManage} />
          ))}
        </div>
      )}
      {canManage && <SetupHelp />}
      <OfficeDisplayEditor open={!!editing} display={editing?.id ? editing : null} options={options} busy={saving} onClose={() => setEditing(null)} onSave={save} />
      <PairDialog wall display={wallPairing} onClose={() => setWallPairing(null)} onDone={async () => { setWallPairing(null); await load(); toast({ title: "Wall iPad paired", description: "It shows the remote for this screen within a few seconds." }); }} />
      <PairDialog display={pairing} onClose={() => setPairing(null)} onDone={async () => { setPairing(null); await load(); toast({ title: "Screen paired", description: "It starts showing the display within a few seconds." }); }} />
    </div>
  );
}
