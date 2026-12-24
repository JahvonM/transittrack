import { cellularSummary, recoverySummary } from "@/lib/tabletHealthSummary";
import TabletManagementControls from "@/components/admin/TabletManagementControls";
import { tabletSetupBundle } from "@/lib/tabletSetupBundle";
import { helperLinkLost } from "@/lib/helperHealth";
import { PROTECTION_LABEL, protectionFromHealth } from "@/lib/kioskProtection";
import { passNote, passSummary } from "@/lib/tabletPass";
import React, { useState, useEffect } from "react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StatusChip } from "@/components/admin/kit";
import KioskDeviceDialog from "@/components/admin/KioskDeviceDialog";
import UsbDeviceSetup from "@/components/admin/UsbDeviceSetup";
import TabletAppDownload from "@/components/admin/TabletAppDownload";
import TabletNetworkControls from "@/components/admin/TabletNetworkControls";
import TabletGpsControls from "@/components/admin/TabletGpsControls";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Smartphone,
  DoorOpen,
  CreditCard,
  Bus,
  Plus,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  Pencil,
  Clock,
  Navigation,
  XCircle,
  Activity,
  Download,
  ArrowUpCircle,
  PenLine,
} from "lucide-react";
import { toast } from "@/components/ui/use-toast";
import { confirmAction } from "@/components/ConfirmHost";
import HowToVideo from "@/components/HowToVideo";
import { haptics } from "@/lib/haptics";
import ListSkeleton from "@/components/ListSkeleton";
import { siteOrigin } from "@/lib/appOrigin";


const TYPE_META = {
  bus_boarding: { label: "Bus boarding", icon: Bus },
  driver: { label: "Driver tablet", icon: Navigation },
  front_desk: { label: "Retired mode - edit to switch to Bus boarding", icon: DoorOpen },
  job_signing: { label: "Signing tablet", icon: PenLine },
  badge_registry: { label: "Retired mode - edit to switch to Bus boarding", icon: CreditCard },
};
// A driver's own phone running the store app (no kiosk parts).
const OWN_META = { label: "Driver's own device", icon: Smartphone };

function timeAgo(dateStr) {
  if (!dateStr) return "Never";
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

// Windows setup tool (public/tools): installs FreeKiosk, WebView and the
// TransitTrack Helper on a new tablet over USB and sets it up as a driver or
// bus boarding tablet. The per-tablet version comes pre-filled (type, pairing
// code, bus number) so it runs without typing.
const SETUP_TOOL = "/tools/TransitTrack-Tablet-Setup.bat";

// Admin-only: the signed TransitTrack Helper APK comes from the helperRelease
// backend function (never a public link), is checked against its SHA-256 and
// then built into the setup file — there is no separate APK to download.
async function fetchHelperApk() {
  const res = await base44.functions.invoke("helperRelease", {});
  const d = res?.data || {};
  if (!d.apk_base64) throw new Error(d.error || "No file");
  const bin = atob(d.apk_base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  if (hex !== d.sha256) throw new Error("The download was damaged — try again.");
  return { bytes, release: d, sha256: hex };
}
async function downloadSetupFile(device = null, typeLabel = "") {
  const res = await fetch(SETUP_TOOL, { cache: "no-store" });
  if (!res.ok) throw new Error("Setup tool not found");
  const { bytes: apk, release, sha256 } = await fetchHelperApk();
  const bundle = tabletSetupBundle(await res.text(), apk, release.version, device, typeLabel, sha256);
  const url = URL.createObjectURL(new Blob([bundle.bytes], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = bundle.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return release.version;
}

// Status reported by the TransitTrack Helper app on the tablet (battery, card
// reader, USB GPS, last card). Red when the battery is low or a device has a problem.
const OK_STATES = /^(connected|fix|paused|card reader off|gps off)/i;
function HelperHealthLine({ h }) {
  if (!h || !h.reported_at) return null;
  const stale = Date.now() - new Date(h.reported_at).getTime() > 10 * 60 * 1000;
  const parts = [];
  if (h.native_version) parts.push(`App hardware ${h.native_version}${h.version && !h.version.startsWith("native-") ? " + Helper " + h.version : ""}`);
  else if (h.version) parts.push(`Helper ${h.version}`);
  if (typeof h.battery === "number") parts.push(`Battery ${h.battery}%${h.charging ? " (charging)" : ""}`);
  if (Number.isFinite(h.battery_temperature)) parts.push(`Battery ${h.battery_temperature}°C`);
  if (Number.isFinite(h.free_storage_mb)) parts.push(`${(h.free_storage_mb / 1024).toFixed(1)} GB free`);
  if (h.network_type) parts.push(`Network: ${h.network_type}`);
  if (h.internet_validated === false) parts.push("Internet not verified by Android");
  const cellular = cellularSummary(h); if (cellular) parts.push(cellular);
  const recovery = recoverySummary(h); if (recovery) parts.push(recovery);
  if (h.model) parts.push(h.model);
  if (h.parked) parts.push("Parked");
  if (h.reader) parts.push(`Reader: ${h.reader}`);
  if (h.gps) parts.push(`GPS: ${h.gps}`);
  if (h.hotspot) parts.push(`Hotspot: ${h.hotspot}`);
  if (h.ble) parts.push(`Bluetooth: ${h.ble}`);
  if (h.last_card_at) parts.push(`Last card ${timeAgo(h.last_card_at)}`);
  if (stale) parts.push(`reported ${timeAgo(h.reported_at)}`);
  const lowBattery = typeof h.battery === "number" && h.battery <= 20 && !h.charging;
  const problem = (h.reader && !OK_STATES.test(h.reader)) || (h.gps && !OK_STATES.test(h.gps) && !/^searching/i.test(h.gps)) || (h.hotspot && /^(blocked|failed)/i.test(h.hotspot) && !h.parked);
  return (
    <div className={`text-sm flex items-start gap-2 mt-2 ${lowBattery || h.battery_temperature >= 45 || h.free_storage_mb < 200 || problem ? "text-destructive" : "text-muted-foreground"}`}>
      <Activity className="w-3 h-3 mt-0.5 shrink-0" />
      <span className="flex flex-wrap gap-x-4 gap-y-1 min-w-0">{parts.map(part => <span key={part} className="break-words">{part}</span>)}</span>
    </div>
  );
}

// The latitude and longitude this tablet's GPS is getting (the helper's USB
// receiver on a bus tablet, or the tablet's own), passed on in each heartbeat.
function GpsCoordsLine({ device }) {
  const { lat, lng } = device?.app_health || {};
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  return (
    <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
      <Navigation className="w-3 h-3 shrink-0" />
      <span className="font-mono">Lat {lat.toFixed(6)} · Lng {lng.toFixed(6)}</span>
    </div>
  );
}

// canManage: a main admin (lib/mainAdmin.js). Only they set up, pair, update
// and control tablets; other admins see each tablet's status here.
export default function KioskTablets({ vehicles, companies, onChange, canManage = false }) {
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editDevice, setEditDevice] = useState(null);
  const [presetType, setPresetType] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [downloadingSetup, setDownloadingSetup] = useState(false);
  const downloadBundle = async (device = null, label = "") => {
    setDownloadingSetup(true);
    try {
      const version = await downloadSetupFile(device, label);
      toast({ title: `Setup with Helper ${version} downloaded`, description: "One file with the Helper built in. Plug in the tablet, run it and choose Update." });
    } catch (e) {
      toast({ title: "Couldn't download setup", description: e?.response?.status === 403 ? "Only admins can download it." : e?.message || "Try again.", variant: "destructive" });
    } finally { setDownloadingSetup(false); }
  };

  const loadDevices = async () => {
    try {
      const list = await base44.entities.KioskDevice.list("-created_date");
      setDevices(list);
    } catch {
      toast({ title: "Couldn't load devices", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDevices();
  }, []);

  const copy = async (text, id) => {
    try {
      await navigator.clipboard.writeText(text); haptics.success();
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      toast({ title: "Couldn't copy", description: text });
    }
  };

  const regenerate = async (device) => {
    setBusyId(device.id);
    try {
      if (device.paired && !(await confirmAction({ title: "Replace this pairing?", description: "Replacing this pairing disconnects the tablet. Export or sync its saved work first.", confirmLabel: "Replace" }))) return;
      const res = await base44.functions.invoke("manageAccessCodes", { action: "issue_pairing", device_id: device.id, replace_existing: device.paired === true });
      toast({ title: "New pairing code generated", description: res.data.code });
      loadDevices();
    } catch {
      toast({ title: "Couldn't generate code", variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  };

  const removeDevice = async (device) => {
    setBusyId(device.id);
    try {
      await base44.entities.KioskDevice.delete(device.id);
      toast({ title: "Device removed", description: `${device.label} was deleted` });
      loadDevices();
      onChange?.();
    } catch {
      toast({ title: "Couldn't remove device", variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  };

  // The tablet reloads to the newest version the next time nobody is using
  // it (boarding: 1½ min without a tap; driver: bus stopped, 3 min untouched).
  // Tablets also do this by themselves while charging.
  const updatable = (d) => d.paired && d.status !== "revoked";
  const sendUpdate = async (list) => {
    const targets = list.filter(updatable);
    if (!targets.length) return;
    setBusyId(targets.length === 1 ? `upd-${targets[0].id}` : "upd-all");
    const now = new Date().toISOString();
    try {
      await Promise.all(targets.map((d) => base44.entities.KioskDevice.update(d.id, { update_requested_at: now })));
      toast({
        title: targets.length === 1 ? `Update sent to ${targets[0].label}` : `Update sent to ${targets.length} tablets`,
        description: "Each tablet reloads to the newest version the next time it's not being used (it needs internet).",
      });
      loadDevices();
    } catch {
      toast({ title: "Couldn't send the update", variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  };

  const revoke = async (device) => {
    setBusyId(device.id);
    try {
      await base44.functions.invoke("manageAccessCodes", { action: "revoke_device", device_id: device.id });
      toast({ title: "Device revoked", description: `${device.label} is unpaired` });
      loadDevices();
      onChange?.();
    } catch {
      toast({ title: "Couldn't revoke", variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  };

  // An admin extends a pass in its last 30 days, for a tablet they know is
  // still in use. The server checks the rest (same bus and company, online
  // this week) and records who renewed it.
  const renewPass = async (device) => {
    if (!(await confirmAction({
      title: `Renew ${device.label}'s pass?`,
      description: `It keeps working for 90 more days from today without a new pairing code. Only renew a tablet you know is in use${device.vehicle_name ? ` on ${device.vehicle_name}` : ""}.`,
      confirmLabel: "Renew pass",
    }))) return;
    setBusyId(device.id);
    try {
      const res = await base44.functions.invoke("manageAccessCodes", { action: "renew_pass", device_id: device.id });
      const until = new Date(res.data.expires_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
      toast({ title: "Pass renewed", description: `${device.label} works until ${until}.` });
      loadDevices();
    } catch (e) {
      toast({ title: "Couldn't renew the pass", description: e?.response?.data?.error || "Try again.", variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  };

  const reactivate = async (device) => {
    setBusyId(device.id);
    try {
      const res = await base44.functions.invoke("manageAccessCodes", { action: "reactivate_device", device_id: device.id });
      toast({ title: "Device reactivated", description: `New pairing code: ${res.data.code}` });
      loadDevices();
    } catch {
      toast({ title: "Couldn't reactivate", variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  };

  const openEdit = (device) => {
    setEditDevice(device);
    setPresetType("");
    setDialogOpen(true);
  };

  const openCreate = (type = "") => {
    setEditDevice(null);
    setPresetType(type);
    setDialogOpen(true);
  };

  const pairedCount = devices.filter((d) => d.paired).length;
  const activeCount = devices.filter((d) => d.status === "active").length;
  const passes = passSummary(devices);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex gap-3">
          <div className="text-center px-4 py-2 rounded-xl border bg-card">
            <div className="text-2xl font-bold">{devices.length}</div>
            <div className="text-xs text-muted-foreground">Total</div>
          </div>
          <div className="text-center px-4 py-2 rounded-xl border bg-card">
            <div className="text-2xl font-bold">{pairedCount}</div>
            <div className="text-xs text-muted-foreground">Paired</div>
          </div>
          <div className="text-center px-4 py-2 rounded-xl border bg-card">
            <div className="text-2xl font-bold">{activeCount}</div>
            <div className="text-xs text-muted-foreground">Active</div>
          </div>
        </div>
        {canManage ? <div className="flex items-center gap-2 flex-wrap border-t pt-3">
          <Button variant="outline" disabled={downloadingSetup} onClick={() => window.transittrackDesktop?.openSetup ? window.transittrackDesktop.openSetup("tablet").catch(()=>toast({title:"Couldn't open tablet setup",description:"Update McSween Transport Desktop and try again.",variant:"destructive"})) : downloadBundle()}>
            <Download className="w-4 h-4 mr-1" /> {downloadingSetup ? "Preparing setup…" : (window.transittrackDesktop?.openSetup ? "Open tablet setup" : "Setup tool")}
          </Button>
          <HowToVideo video="office-tablet-update" label="How to update a tablet" />
          <Button variant="outline" disabled={busyId === "upd-all" || !devices.some(updatable)} onClick={() => sendUpdate(devices)}>
            <ArrowUpCircle className="w-4 h-4 mr-1" /> Update all tablets
          </Button>
          <Button variant="outline" onClick={() => openCreate("driver_own")}>
            <Smartphone className="w-4 h-4 mr-1" /> Add a driver's phone or tablet
          </Button>
          <Button onClick={() => openCreate()}>
            <Plus className="w-4 h-4 mr-1" /> Register tablet
          </Button>
        </div> : (
          <p role="note" className="max-w-md text-sm text-muted-foreground">
            You can see each tablet's status here. Setting up, pairing, updating and controlling tablets is for the main admin.
          </p>
        )}
      </div>

      {(passes.needCode > 0 || passes.soon > 0) && (
        <div role="status" className={`rounded-xl border px-4 py-3 text-sm ${passes.needCode ? "border-danger/40 bg-danger/10" : "border-warning/40 bg-warning/10"}`}>
          <span className="font-semibold">
            {[passes.needCode && `${passes.needCode} ${passes.needCode === 1 ? "tablet needs" : "tablets need"} a new pairing code now`,
              passes.soon && `${passes.soon} ${passes.soon === 1 ? "tablet's pass ends" : "tablets' passes end"} within 30 days`].filter(Boolean).join(" · ")}
          </span>
          <span className="block text-muted-foreground">Tablet passes last 90 days. Each card below says which one{canManage ? " and what to do" : ". Tell the main admin"}.</span>
        </div>
      )}

      {canManage && <TabletAppDownload />}

      {canManage && <UsbDeviceSetup />}

      {canManage && <details className="rounded-xl border bg-muted/40 px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium">Old setup: FreeKiosk and the McSween Helper (.bat file)</summary>
        <ol className="text-muted-foreground list-decimal ml-4 mt-1 space-y-0.5">
          <li>Register the tablet here, then press <b>Setup file</b> on its card. You get one .bat file, filled in with its type, code and bus, with the McSween Helper built in.</li>
          <li>On the tablet: turn on USB debugging, remove all accounts, connect to Wi-Fi, and plug it into this Windows PC.</li>
          <li>Double-click the setup file and follow the blue window. If the browser or Windows warns about it, choose Keep / Run anyway.</li>
        </ol>
        <p className="text-xs text-muted-foreground mt-1">
          Needs ADB on the PC (<code>winget install Google.PlatformTools</code>) and the WebView .apk in your Downloads folder.
          The McSween Helper is built into both setup downloads. <b>Setup tool</b> is the same file without a tablet filled in;
          its menu also updates a tablet and checks one (Helper version, screen settings, card reader key).
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          <b>Updating a tablet that's already set up:</b> plug it in, run its Setup file (or the Setup tool) and choose <b>Update</b>.
          The Helper is built into the setup file. Have the existing FreeKiosk PIN and REST API key ready. Sync or export Saved Work first. After updating, verify the Helper version, pairing and device status.
        </p>
      </details>}

      {loading ? (
        <ListSkeleton label="Loading devices…" />
      ) : devices.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Smartphone className="w-10 h-10 mx-auto text-muted-foreground mb-3" />
            <p className="text-muted-foreground mb-4">No kiosk tablets registered yet.</p>
            {canManage && <Button onClick={() => openCreate()}>
              <Plus className="w-4 h-4 mr-1" /> Register your first tablet
            </Button>}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {devices.map((d) => {
            const own = d.personal === true;
            const meta = own ? OWN_META : TYPE_META[d.kiosk_type] || TYPE_META.bus_boarding;
            const Icon = meta.icon;
            const isRevoked = d.status === "revoked";
            const hasCode = !!d.pairing_code;
            return (
              <Card key={d.id} className={isRevoked ? "opacity-60" : ""}>
                <CardContent className="p-4">
                  <div className="flex flex-col gap-4">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5 text-primary" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-medium flex flex-wrap items-center gap-2">
                          {d.label}
                          {d.paired && <StatusChip tone="success">Paired</StatusChip>}
                          {isRevoked && <StatusChip tone="danger">Revoked</StatusChip>}
                          {!d.paired && !isRevoked && hasCode && <StatusChip tone="warning">Awaiting pairing</StatusChip>}
                        </div>
                        <div className="text-sm text-muted-foreground break-words">
                          {meta.label}
                          {own && d.driver_name && ` · ${d.driver_name}`}
                          {d.company_name && ` · ${d.company_name}`}
                          {own ? ` · ${d.vehicle_id ? `Driving ${d.vehicle_name || "a bus"}` : "Not on a bus"}` : d.vehicle_name && ` · ${d.vehicle_name}`}
                        </div>
                        <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                          <Clock className="w-3 h-3" /> Last seen: {timeAgo(d.last_seen)}
                        </div>
                        {(() => { const note = passNote(d.pass); if (!note) return null; return note.label ? (
                          <div className="mt-1 text-xs" role={note.tone === "danger" ? "alert" : "status"}>
                            <StatusChip tone={note.tone}>{note.label}</StatusChip>
                            <span className="ml-2 text-muted-foreground">{note.text}</span>
                            {note.renewable && canManage && (
                              <Button size="sm" variant="outline" className="ml-2 h-7" disabled={busyId === d.id} onClick={() => renewPass(d)} aria-label={`Renew pass for ${d.label}`}>
                                Renew pass
                              </Button>
                            )}
                          </div>
                        ) : <div className="text-xs text-muted-foreground mt-0.5">{note.text}</div>; })()}
                        {!own && <HelperHealthLine h={d.helper_health} />}
                        {!own && d.paired && ["bus_boarding", "driver", "job_signing"].includes(d.kiosk_type) && (() => { const p = protectionFromHealth(d.helper_health); return (
                          <div className="mt-1 text-xs" role="status">
                            <StatusChip tone={{ ok: "success", limited: "warning", setup: "warning", unsupported: "neutral", failed: "danger" }[p.tone]}>{PROTECTION_LABEL[p.tone]}</StatusChip>
                            <span className="ml-2 text-muted-foreground">{p.text}{d.helper_health?.model ? ` · ${d.helper_health.model}${d.helper_health.android_version ? `, Android ${d.helper_health.android_version}` : ""}` : ""}</span>
                          </div>
                        ); })()}
                        {d.native_tracking_health?.active && <p className="text-sm text-muted-foreground mt-1">Background GPS · {Date.now()-Date.parse(d.native_tracking_health.reported_at)<180000 ? "reporting" : "report is stale"} · {d.native_tracking_health.pending || 0} saved · {d.native_tracking_health.review || 0} need review</p>}
                        {canManage && !own && <TabletNetworkControls device={d} onRefresh={loadDevices} />}
                        {canManage && !own && <TabletGpsControls device={d} onRefresh={loadDevices} />}
                        {canManage && !own && <TabletManagementControls device={d} onRefresh={loadDevices} />}
                        <GpsCoordsLine device={d} />
                        {!own && helperLinkLost(d) && (
                          <p className="mt-1 text-xs font-semibold text-danger" role="alert">
                            Card reader helper can't reach this tablet's screen: card taps aren't getting through. Usually FreeKiosk's REST API key no longer matches the helper's, or the REST API is off. Fix: run Update in the tablet setup tool with this tablet's PIN and API key.
                          </p>
                        )}
                        {(d.app_health?.build || d.update_requested_at) && (
                          <div className="text-xs text-muted-foreground mt-0.5">
                            {d.app_health?.build && <>Version {d.app_health.build} UTC</>}
                            {d.update_requested_at && Date.now() - Date.parse(d.update_requested_at) < 24 * 3600 * 1000 && (
                              <>{d.app_health?.build ? " · " : ""}update sent {timeAgo(d.update_requested_at)}</>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {canManage && hasCode && (
                      <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted font-mono text-lg font-bold tracking-widest self-start max-w-full break-all">
                        {d.pairing_code}
                        <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label={`Copy pairing code for ${d.label}`} onClick={() => copy(d.pairing_code, d.id)}>
                          {copiedId === d.id ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                        </Button>
                      </div>
                    )}

                    {canManage && <div className="flex items-center gap-2 flex-wrap border-t pt-3">
                      {hasCode && !isRevoked && (
                        <Button size="sm" variant="default" onClick={() => copy(`${siteOrigin()}${d.kiosk_type === "driver" ? "/driver" : "/kiosk"}?code=${d.pairing_code}`, `url-${d.id}`)}>
                          {copiedId === `url-${d.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          Copy URL
                        </Button>
                      )}
                      {hasCode && !isRevoked && !own && ["driver", "bus_boarding", "job_signing"].includes(d.kiosk_type) && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={downloadingSetup}
                          onClick={async () => { await downloadBundle(d, meta.label); if(window.transittrackDesktop?.openSetup)await window.transittrackDesktop.openSetup("tablet").catch(()=>toast({title:"Couldn't open tablet setup",variant:"destructive"})); }}
                        >
                          <Download className="w-3.5 h-3.5" /> Setup file
                        </Button>
                      )}
                      {!isRevoked && (
                        <>
                          <Button size="sm" variant="outline" onClick={() => openEdit(d)}>
                            <Pencil className="w-3.5 h-3.5" /> {own ? "Rename" : "Reassign"}
                          </Button>
                          {d.paired && (
                            <Button size="sm" variant="outline" disabled={busyId === `upd-${d.id}`} onClick={() => sendUpdate([d])}>
                              <ArrowUpCircle className="w-3.5 h-3.5" /> Send update
                            </Button>
                          )}
                          <Button size="sm" variant="secondary" disabled={busyId === d.id} onClick={() => regenerate(d)}>
                            <RefreshCw className={`w-3.5 h-3.5 ${busyId === d.id ? "animate-spin" : ""}`} />
                            {hasCode ? "Regenerate" : "New code"}
                          </Button>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive">
                                <XCircle className="w-3.5 h-3.5" /> Revoke
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Revoke this device?</AlertDialogTitle>
                                <AlertDialogDescription>
                                  {d.label} will be unpaired immediately. The tablet will need a new pairing code to reconnect. You can reactivate it later, and the device record stays around. Use "Remove" instead if you want it gone for good.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction onClick={() => revoke(d)}>Revoke device</AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </>
                      )}
                      {isRevoked && (
                        <Button size="sm" variant="outline" disabled={busyId === d.id} onClick={() => reactivate(d)}>
                          <RefreshCw className={`w-3.5 h-3.5 ${busyId === d.id ? "animate-spin" : ""}`} /> Reactivate
                        </Button>
                      )}
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" disabled={busyId === d.id}>
                            <Trash2 className="w-3.5 h-3.5" /> Remove
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Permanently remove this device?</AlertDialogTitle>
                            <AlertDialogDescription>
                              {d.label} will be deleted for good — unlike Revoke, this can't be undone and there's nothing left to reactivate. Use this once you're sure the tablet is retired.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction onClick={() => removeDevice(d)}>Remove device</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {canManage && <KioskDeviceDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        companies={companies}
        vehicles={vehicles}
        device={editDevice}
        presetType={presetType}
        onSaved={loadDevices}
      />}
    </div>
  );
}