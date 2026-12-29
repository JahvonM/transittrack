import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Film, Image as ImageIcon, Loader2, MousePointerClick, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ChoiceSelect } from "@/components/ui/choice-picker";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/components/ui/use-toast";
import { EmptyState, PageActions, PageIntro, StatusChip } from "@/components/admin/kit";

// Admin → Advertisements (main admins; docs/ads.md): McSween Transport's ads,
// where and when each shows, the order they take turns in, and how many
// times each was shown and tapped. Saved through the ads function.

export const PLACES = [
  { id: "passenger", label: "Passenger app", hint: "A quiet line at the bottom of the home screen, with Learn more for a link." },
  { id: "tablet", label: "Bus tablets", hint: "The boarding and passenger information screens on the bus." },
  { id: "office_tv", label: "Office TVs", hint: "A strip along the bottom of the office displays." },
];
const PLACE_LABEL = Object.fromEntries(PLACES.map((p) => [p.id, p.label]));
const MAX_VIDEO = 25 * 1024 * 1024;
const MAX_PICTURE = 8 * 1024 * 1024;
const EMPTY = { title: "", message: "", link: "", image_url: "", video_url: "", starts_on: "", ends_on: "", placements: ["passenger", "tablet"], seconds: 10, company_id: "" };

const call = async (body) => {
  const { data } = await base44.functions.invoke("ads", body);
  if (data?.error) throw new Error(data.error);
  return data;
};
const errorText = (e, fallback) => e?.response?.data?.error || e?.data?.error || e?.message || fallback;
const count = (n) => Number(n || 0).toLocaleString("en-US");
const dayText = (day) => (day ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");

function stateChip(ad) {
  if (ad.state === "hidden") return <StatusChip tone="neutral">Hidden</StatusChip>;
  if (ad.state === "scheduled") return <StatusChip tone="info">Starts {dayText(ad.starts_on)}</StatusChip>;
  if (ad.state === "ended") return <StatusChip tone="neutral">Ended {dayText(ad.ends_on)}</StatusChip>;
  return <StatusChip tone="success">Live</StatusChip>;
}

function whenText(ad) {
  if (ad.starts_on && ad.ends_on) return `${dayText(ad.starts_on)} to ${dayText(ad.ends_on)}`;
  if (ad.starts_on) return `From ${dayText(ad.starts_on)}, no last day`;
  if (ad.ends_on) return `Until ${dayText(ad.ends_on)}`;
  return "No dates: shows until hidden";
}

function Thumb({ ad }) {
  if (ad.video_url) {
    return (
      <span className="relative grid h-16 w-24 shrink-0 place-items-center overflow-hidden rounded-lg bg-black">
        {ad.image_url && <img src={ad.image_url} alt="" className="absolute inset-0 h-full w-full object-cover opacity-70" />}
        <Film className="relative h-5 w-5 text-white" aria-hidden="true" />
        <span className="sr-only">Video ad</span>
      </span>
    );
  }
  if (ad.image_url) return <img src={ad.image_url} alt="" className="h-16 w-24 shrink-0 rounded-lg object-cover" />;
  return <span className="grid h-16 w-24 shrink-0 place-items-center rounded-lg bg-muted"><ImageIcon className="h-5 w-5 text-muted-foreground" aria-hidden="true" /></span>;
}

function Counts({ ad, countsOk }) {
  const c = ad.counts || {};
  const places = Object.entries(c.by_place || {}).filter(([, v]) => v.views || v.taps);
  return (
    <div className="space-y-1 text-body-sm" data-testid="ad-counts">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="inline-flex items-center gap-1.5"><Eye className="h-4 w-4 text-muted-foreground" aria-hidden="true" /><strong>{count(c.views)}</strong> shown</span>
        <span className="inline-flex items-center gap-1.5"><MousePointerClick className="h-4 w-4 text-muted-foreground" aria-hidden="true" /><strong>{count(c.taps)}</strong> {c.taps === 1 ? "tap" : "taps"}</span>
        <span className="text-muted-foreground">Last 7 days: {count(c.views_7d)} shown, {count(c.taps_7d)} {c.taps_7d === 1 ? "tap" : "taps"}</span>
      </p>
      {places.length > 0 && (
        <p className="text-caption text-muted-foreground">
          {places.map(([p, v]) => `${PLACE_LABEL[p] || p}: ${count(v.views)} shown${p === "passenger" ? `, ${count(v.taps)} ${v.taps === 1 ? "tap" : "taps"}` : ""}`).join(" · ")}
        </p>
      )}
      {!countsOk && <p className="text-caption text-warning">The counts couldn't load just now.</p>}
    </div>
  );
}

function FilePick({ id, label, accept, busy, onFile, children }) {
  const input = useRef(null);
  return (
    <>
      <input ref={input} id={id} type="file" accept={accept} className="sr-only" aria-label={label} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); }} />
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="mr-2 h-4 w-4" aria-hidden="true" />}{children}
      </Button>
    </>
  );
}

export function AdForm({ open, onOpenChange, ad, companies, onSaved }) {
  const { toast } = useToast();
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    setError("");
    setForm(ad ? { ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, ad[k] ?? EMPTY[k]])) } : EMPTY);
  }, [open, ad]);
  // Any change clears the last problem; saving checks again.
  const set = (patch) => { setError(""); setForm((f) => ({ ...f, ...patch })); };
  const togglePlace = (id, on) => set({ placements: on ? PLACES.map((p) => p.id).filter((p) => p === id || form.placements.includes(p)) : form.placements.filter((p) => p !== id) });

  const upload = async (file, kind) => {
    setError("");
    if (kind === "video") {
      if (!/^video\/(mp4|webm|quicktime)$/.test(file.type)) { setError("Use an MP4 or WebM video."); return; }
      if (file.size > MAX_VIDEO) { setError("Use a video under 25 MB. A short clip of 10 to 30 seconds works best."); return; }
    } else {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { setError("Use a JPEG, PNG or WebP picture."); return; }
      if (file.size > MAX_PICTURE) { setError("Use a picture under 8 MB."); return; }
    }
    // The server names the stored file by its extension, and only takes a
    // video whose name ends in one (docs/ads.md).
    const ext = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" }[file.type];
    const named = kind === "video" && !/\.(mp4|webm|m4v|mov)$/i.test(file.name || "") ? new File([file], `ad-video.${ext}`, { type: file.type }) : file;
    setUploading(kind);
    try {
      const { file_url } = await base44.integrations.Core.UploadPublicFile({ file: named });
      set(kind === "video" ? { video_url: file_url } : { image_url: file_url });
    } catch (e) {
      setError(errorText(e, kind === "video" ? "Couldn't upload the video" : "Couldn't upload the picture"));
    } finally {
      setUploading("");
    }
  };

  const save = async (e) => {
    e.preventDefault();
    setError("");
    if (!form.title.trim()) { setError("Give the ad a title."); return; }
    if (!form.placements.length) { setError("Choose at least one place to show it."); return; }
    if (form.starts_on && form.ends_on && form.ends_on < form.starts_on) { setError("The last day is before the first day."); return; }
    setSaving(true);
    try {
      const payload = { ...form, seconds: Number(form.seconds) || 10 };
      await call(ad ? { action: "save", id: ad.id, ad: payload } : { action: "save", ad: payload });
      toast({ title: ad ? "Ad saved" : `${form.title.trim()} added` });
      onOpenChange(false);
      onSaved();
    } catch (err) {
      setError(errorText(err, "Couldn't save the ad"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{ad ? `Change ${ad.title}` : "New advertisement"}</DialogTitle>
          <DialogDescription>Ads take turns in each place, in the order on the list.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-5" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ad-title">Title</Label>
              <Input id="ad-title" value={form.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} placeholder="Summer routes sale" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ad-message">Message</Label>
              <Input id="ad-message" value={form.message} maxLength={240} onChange={(e) => set({ message: e.target.value })} placeholder="20% off airport pickups" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ad-link">Link (optional)</Label>
              <Input id="ad-link" type="url" inputMode="url" value={form.link} onChange={(e) => set({ link: e.target.value })} placeholder="https://…" />
              <p className="text-caption text-muted-foreground">Passengers open it with Learn more; each open counts as a tap.</p>
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-body-sm font-semibold">Picture and video</legend>
            <div className="flex flex-wrap items-start gap-4">
              <div className="space-y-2">
                {form.image_url ? <img src={form.image_url} alt="The ad's picture" className="h-24 w-40 rounded-lg object-cover" /> : <span className="grid h-24 w-40 place-items-center rounded-lg bg-muted text-caption text-muted-foreground">No picture</span>}
                <div className="flex gap-2">
                  <FilePick id="ad-picture" label="Upload a picture" accept="image/jpeg,image/png,image/webp" busy={uploading === "picture"} onFile={(f) => upload(f, "picture")}>{form.image_url ? "Change picture" : "Picture"}</FilePick>
                  {form.image_url && <Button type="button" variant="ghost" size="sm" onClick={() => set({ image_url: "" })} aria-label="Remove the picture"><X className="h-4 w-4" aria-hidden="true" /></Button>}
                </div>
              </div>
              <div className="space-y-2">
                {form.video_url ? <video src={form.video_url} className="h-24 w-40 rounded-lg bg-black object-cover" muted loop autoPlay playsInline aria-label="The ad's video" /> : <span className="grid h-24 w-40 place-items-center rounded-lg bg-muted text-caption text-muted-foreground">No video</span>}
                <div className="flex gap-2">
                  <FilePick id="ad-video" label="Upload a video" accept="video/mp4,video/webm,video/quicktime" busy={uploading === "video"} onFile={(f) => upload(f, "video")}>{form.video_url ? "Change video" : "Video"}</FilePick>
                  {form.video_url && <Button type="button" variant="ghost" size="sm" onClick={() => set({ video_url: "" })} aria-label="Remove the video"><X className="h-4 w-4" aria-hidden="true" /></Button>}
                </div>
              </div>
            </div>
            <p className="text-caption text-muted-foreground">A video plays muted on bus tablets and office TVs, in place of the picture. The passenger app shows the picture. MP4 or WebM, under 25 MB.</p>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-body-sm font-semibold">Where it shows</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {PLACES.map((p) => (
                <label key={p.id} className="flex cursor-pointer items-start gap-2 rounded-xl border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5">
                  <Checkbox checked={form.placements.includes(p.id)} onCheckedChange={(v) => togglePlace(p.id, v === true)} aria-label={p.label} className="mt-0.5" />
                  <span><span className="block text-body-sm font-semibold">{p.label}</span><span className="block text-caption text-muted-foreground">{p.hint}</span></span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-body-sm font-semibold sm:col-span-3">When</legend>
            <div className="space-y-1.5">
              <Label htmlFor="ad-starts">First day</Label>
              <Input id="ad-starts" type="date" value={form.starts_on} onChange={(e) => set({ starts_on: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ad-ends">Last day</Label>
              <Input id="ad-ends" type="date" value={form.ends_on} min={form.starts_on || undefined} onChange={(e) => set({ ends_on: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ad-seconds">Seconds each turn</Label>
              <Input id="ad-seconds" type="number" min={5} max={60} step={1} value={form.seconds} onChange={(e) => set({ seconds: e.target.value })} />
            </div>
            <p className="text-caption text-muted-foreground sm:col-span-3">Leave the days empty to show it from now until you hide it. Days are in Grenada time.</p>
          </fieldset>

          <div className="max-w-sm space-y-1.5">
            <Label htmlFor="ad-company">Who sees it</Label>
            <ChoiceSelect id="ad-company" aria-label="Who sees it" value={form.company_id} onChange={(e) => set({ company_id: e.target.value })} className="h-10 w-full rounded-md border border-input bg-card px-3 text-body-sm">
              <option value="">Everyone</option>
              {companies.map((c) => <option key={c.id} value={c.id}>Only {c.name}</option>)}
            </ChoiceSelect>
          </div>

          {error && <p role="alert" className="text-body-sm font-medium text-danger">{error}</p>}
          <div className="flex justify-end gap-2 border-t pt-4">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={saving || !!uploading}>{saving ? "Saving…" : ad ? "Save ad" : "Add ad"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function AdsTab() {
  const { toast } = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try { setData(await call({ action: "list" })); setError(""); }
    catch (e) { setError(errorText(e, "Couldn't load the ads")); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const act = async (key, body, done) => {
    setBusy(key);
    try { await call(body); if (done) toast({ title: done }); await load(); }
    catch (e) { toast({ title: errorText(e, "Couldn't do that"), variant: "destructive" }); }
    finally { setBusy(""); }
  };
  const ads = data?.ads || [];
  const companies = data?.companies || [];
  const companyName = (id) => companies.find((c) => c.id === id)?.name || "one company";

  return (
    <div className="space-y-4">
      <PageIntro>McSween Transport's ads. Each shows in the places you choose, between its first and last day, and takes turns with the others there.</PageIntro>
      <PageActions>
        <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus className="mr-2 h-4 w-4" aria-hidden="true" />New ad</Button>
      </PageActions>
      {error && <p role="alert" className="text-body-sm text-danger">{error}</p>}
      {data && !ads.length && <EmptyState icon={ImageIcon} title="No ads yet">Add one to show it in the passenger app, on the bus tablets or on the office TVs.</EmptyState>}
      {!data && !error && <p className="text-body-sm text-muted-foreground">Loading ads…</p>}
      <ol className="space-y-3" aria-label="Advertisements, in turn order">
        {ads.map((ad, i) => (
          <li key={ad.id} className="rounded-2xl border bg-card p-4">
            <div className="flex flex-col gap-4 sm:flex-row">
              <Thumb ad={ad} />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="min-w-0 truncate font-semibold">{ad.title}</h3>
                  {stateChip(ad)}
                  {ad.video_url && <StatusChip tone="primary" dot={false}>Video</StatusChip>}
                </div>
                {ad.message && <p className="text-body-sm text-muted-foreground">{ad.message}</p>}
                <p className="flex flex-wrap gap-1.5" aria-label="Where it shows">
                  {ad.placements.map((p) => <span key={p} className="rounded-full bg-muted px-2.5 py-0.5 text-caption font-medium">{PLACE_LABEL[p] || p}</span>)}
                </p>
                <p className="text-caption text-muted-foreground">
                  {whenText(ad)} · {ad.seconds} seconds a turn · {ad.company_id ? `Only ${companyName(ad.company_id)}` : "Everyone"}
                </p>
                <Counts ad={ad} countsOk={data?.counts_ok !== false} />
              </div>
              <div className="flex shrink-0 flex-wrap items-start gap-1 sm:flex-col sm:items-end">
                <div className="flex gap-1">
                  <Button variant="outline" size="sm" onClick={() => { setEditing(ad); setFormOpen(true); }}><Pencil className="mr-1.5 h-4 w-4" aria-hidden="true" />Edit</Button>
                  <Button variant="outline" size="sm" disabled={!!busy} onClick={() => act(`vis-${ad.id}`, { action: "save", id: ad.id, ad: { active: !ad.active } }, ad.active ? `${ad.title} hidden` : `${ad.title} shown again`)}>
                    {ad.active ? <><EyeOff className="mr-1.5 h-4 w-4" aria-hidden="true" />Hide</> : <><Eye className="mr-1.5 h-4 w-4" aria-hidden="true" />Show</>}
                  </Button>
                </div>
                <div className="flex gap-1">
                  <Button variant="ghost" size="icon" disabled={!!busy || i === 0} onClick={() => act(`up-${ad.id}`, { action: "move", id: ad.id, direction: -1 })} aria-label={`Move ${ad.title} earlier`}><ArrowUp className="h-4 w-4" aria-hidden="true" /></Button>
                  <Button variant="ghost" size="icon" disabled={!!busy || i === ads.length - 1} onClick={() => act(`down-${ad.id}`, { action: "move", id: ad.id, direction: 1 })} aria-label={`Move ${ad.title} later`}><ArrowDown className="h-4 w-4" aria-hidden="true" /></Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="ghost" size="icon" className="text-danger hover:text-danger" aria-label={`Delete ${ad.title}`}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete {ad.title}?</AlertDialogTitle>
                        <AlertDialogDescription>It stops showing everywhere. To stop it for now and keep it, use Hide instead.</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => act(`del-${ad.id}`, { action: "delete", id: ad.id }, `${ad.title} deleted`)}>Delete ad</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
            </div>
          </li>
        ))}
      </ol>
      <AdForm open={formOpen} onOpenChange={setFormOpen} ad={editing} companies={companies} onSaved={load} />
    </div>
  );
}
