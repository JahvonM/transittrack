import React, { useRef, useState } from "react";
import { ArrowDown, ArrowUp, GripVertical, ImagePlus, RotateCcw, Trash2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { Segmented } from "@/components/admin/kit";
import { cn } from "@/lib/utils";
import { accentShades } from "@/lib/operatorLook";
import { DASHBOARD_SECTIONS, DEFAULT_DASHBOARD, DEFAULT_LINKS, QUICK_LINKS, cleanDashboard } from "../../../base44/shared/dashboardLayout.ts";
import { LINK_LABELS } from "@/components/admin/OverviewExtras";
import { AppThemePicker, OperatorColourPicker } from "@/components/admin/OperatorLookFields";

// Admin → Overview → Customise. Layout: put the sections in order, show or
// hide them, half or full width; save for yourself, or for everyone in the
// office. Picture: across the top of the Overview, the staff app and the
// driver phone; saved just for yourself (only you see it) or, by an admin of
// the office, for everyone. Colour: the office's, for everyone.

const LABEL = Object.fromEntries(DASHBOARD_SECTIONS.map((s) => [s.id, s.label]));
const EXTRA = new Set(DASHBOARD_SECTIONS.filter((s) => s.extra).map((s) => s.id));
const errorText = (e, fallback) => e?.response?.data?.error || e?.message || fallback;
const call = async (body) => { const { data } = await base44.functions.invoke("operators", body); if (data?.error) throw new Error(data.error); return data; };

export default function CustomiseDashboard({ layout, mine, myBanner = "", operator, canEditLook, onClose, onSaved }) {
  const { toast } = useToast();
  const [tab, setTab] = useState("layout");
  const [sections, setSections] = useState(() => layout.sections.map((s) => ({ ...s })));
  const [links, setLinks] = useState(() => [...(layout.links || DEFAULT_LINKS)]);
  const [accent, setAccent] = useState(operator?.accent_color || "");
  const [theme, setTheme] = useState(operator?.app_theme || "");
  const [emailFooter, setEmailFooter] = useState(operator?.email_footer || "");
  const [banner, setBanner] = useState(myBanner || operator?.banner_url || "");
  const office = operator?.name || "your office";
  const [busy, setBusy] = useState("");
  const [dragging, setDragging] = useState(-1);
  const fileInput = useRef(null);
  const dashboard = () => cleanDashboard({ sections, links });

  const move = (from, to) => setSections((list) => {
    if (to < 0 || to >= list.length || from === to) return list;
    const next = [...list];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    return next;
  });
  const patch = (i, change) => setSections((list) => list.map((s, j) => (j === i ? { ...s, ...change } : s)));
  const run = async (key, body, done) => {
    setBusy(key);
    try { await call(body); await onSaved(); toast({ title: done }); if (key !== "upload") onClose(); }
    catch (e) { toast({ title: errorText(e, "Couldn't save"), variant: "destructive" }); }
    finally { setBusy(""); }
  };
  const upload = async (file) => {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { toast({ title: "Use a JPEG, PNG or WebP picture", variant: "destructive" }); return; }
    if (file.size > 8 * 1024 * 1024) { toast({ title: "Use a picture under 8 MB", variant: "destructive" }); return; }
    setBusy("upload");
    try { const { file_url } = await base44.integrations.Core.UploadPublicFile({ file }); setBanner(file_url); }
    catch (e) { toast({ title: errorText(e, "Couldn't upload the picture"), variant: "destructive" }); }
    finally { setBusy(""); }
  };
  const shade = accent ? accentShades(accent) : null;

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Customise dashboard</DialogTitle>
          <DialogDescription>Arrange the Overview your way. Save it for yourself, or for everyone in {operator?.name || "your office"}.</DialogDescription>
        </DialogHeader>
        <Segmented label="Customise" value={tab} onChange={setTab} options={[{ value: "layout", label: "Layout" }, { value: "look", label: canEditLook ? "Theme & picture" : "Picture" }]} />

        {tab === "layout" && <div className="space-y-4">
          <ol className="space-y-2" aria-label="Dashboard sections">
            {sections.map((s, i) => (
              <li key={s.id} draggable onDragStart={() => setDragging(i)} onDragEnd={() => setDragging(-1)}
                onDragOver={(e) => { e.preventDefault(); if (dragging !== -1 && dragging !== i) { move(dragging, i); setDragging(i); } }}
                className={cn("flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2", dragging === i && "border-primary", s.hidden && "opacity-60")}>
                <GripVertical className="h-5 w-5 shrink-0 cursor-grab text-muted-foreground" aria-hidden="true" />
                <label className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 font-semibold">
                  <input type="checkbox" className="h-4 w-4" checked={!s.hidden} onChange={(e) => patch(i, { hidden: !e.target.checked })} aria-label={`Show ${LABEL[s.id]}`} />
                  <span className="truncate">{LABEL[s.id]}</span>{EXTRA.has(s.id) && <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-caption font-normal text-muted-foreground">Extra</span>}
                </label>
                <span className="flex items-center gap-1">
                  <Segmented size="sm" label={`${LABEL[s.id]} width`} value={s.wide ? "full" : "half"} onChange={(v) => patch(i, { wide: v === "full" })} options={[{ value: "half", label: "Half" }, { value: "full", label: "Full" }]} />
                  <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={`Move ${LABEL[s.id]} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={`Move ${LABEL[s.id]} down`} disabled={i === sections.length - 1} onClick={() => move(i, i + 1)}><ArrowDown className="h-4 w-4" /></Button>
                </span>
              </li>
            ))}
          </ol>
          {!sections.find((s) => s.id === "links")?.hidden && <fieldset className="rounded-xl border p-3">
            <legend className="px-1 text-body-sm font-semibold">Quick links (up to 8)</legend>
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">{QUICK_LINKS.map((id) => (
              <label key={id} className="flex min-h-[36px] items-center gap-2 text-body-sm">
                <input type="checkbox" className="h-4 w-4" checked={links.includes(id)} disabled={!links.includes(id) && links.length >= 8}
                  onChange={(e) => setLinks((l) => (e.target.checked ? [...l, id] : l.filter((x) => x !== id)))} />{LINK_LABELS[id] || id}
              </label>))}</div>
          </fieldset>}
          <div className="flex flex-wrap items-center gap-2 border-t pt-3">
            <Button variant="ghost" onClick={() => { setSections(DEFAULT_DASHBOARD.map((s) => ({ ...s }))); setLinks([...DEFAULT_LINKS]); }}><RotateCcw className="mr-2 h-4 w-4" />Start from default</Button>
            {mine && <Button variant="ghost" disabled={!!busy} onClick={() => run("reset", { action: "save_my_dashboard", dashboard: null }, "Back to the office layout")}>Use the office layout</Button>}
            <span className="flex-1" />
            {canEditLook && <Button variant="outline" disabled={!!busy} onClick={() => run("office", { action: "save_look", dashboard: dashboard() }, "Saved for everyone in the office")}>{busy === "office" ? "Saving…" : "Save for everyone"}</Button>}
            <Button disabled={!!busy} onClick={() => run("mine", { action: "save_my_dashboard", dashboard: dashboard() }, "Saved for you")}>{busy === "mine" ? "Saving…" : "Save for me"}</Button>
          </div>
        </div>}

        {tab === "look" && <div className="space-y-5">
          {canEditLook && <section className="space-y-3" aria-label="Theme and colour">
            <div>
              <h3 className="font-semibold">App theme</h3>
              <p className="text-body-sm text-muted-foreground">The whole app for everyone in {office}: the admin console, the company portal, the staff and passenger apps, the driver phone and the Workshop. With a theme, everyone sees it and its colour; Account → Appearance stops offering their own.</p>
            </div>
            <AppThemePicker value={theme} onChange={setTheme} accent={accent} label="App theme" />
            <div>
              <h3 className="font-semibold">Colour</h3>
              <p className="text-body-sm text-muted-foreground">Buttons and highlights for everyone in {office}, on top of the theme. Light and dark each get a readable shade.{theme ? "" : " Without a theme, people can still pick their own in Account → Appearance."}</p>
            </div>
            <OperatorColourPicker value={accent} onChange={setAccent} label="Office colour" />
            {shade && <div className="flex flex-wrap gap-2 text-body-sm" aria-label="Colour preview">
              <span className="rounded-xl px-4 py-2 font-semibold" style={{ background: `hsl(${shade.dark})`, color: "hsl(205 55% 5%)" }}>Dark mode button</span>
              <span className="rounded-xl px-4 py-2 font-semibold" style={{ background: `hsl(${shade.light})`, color: "#fff" }}>Light mode button</span>
            </div>}
            <div className="flex justify-end gap-2 border-t pt-3">
              <Button variant="ghost" onClick={onClose}>Cancel</Button>
              <Button disabled={!!busy} onClick={() => run("look", { action: "save_look", accent_color: accent, app_theme: theme }, `Theme and colour saved for everyone in ${office}`)}>{busy === "look" ? "Saving…" : "Save theme and colour"}</Button>
            </div>
          </section>}
          {canEditLook && <section className="space-y-2" aria-label="Emails">
            <h3 className="font-semibold">Emails</h3>
            <p className="text-body-sm text-muted-foreground">Welcome emails, invitations, card and ride changes and hotel reports go out with {office}'s name, logo and colour. Add a line for the bottom of each one, such as your office phone number.</p>
            <label htmlFor="email-footer" className="text-body-sm font-medium">Email footer line</label>
            <Input id="email-footer" maxLength={200} value={emailFooter} placeholder="Office: 473 444 0000" onChange={(e) => setEmailFooter(e.target.value)} />
            <div className="flex justify-end">
              <Button variant="outline" disabled={!!busy || emailFooter === (operator?.email_footer || "")} onClick={() => run("footer", { action: "save_look", email_footer: emailFooter }, "Email footer saved")}>{busy === "footer" ? "Saving…" : "Save footer"}</Button>
            </div>
          </section>}
          <section className="space-y-2" aria-label="Dashboard picture">
            <h3 className="font-semibold">Dashboard picture</h3>
            <p className="text-body-sm text-muted-foreground">Across the top of the Overview, on the staff app's home card and on the driver phone. A wide photo works best.</p>
            <p className="text-body-sm font-semibold" data-testid="picture-who">{myBanner ? "Only you see your current picture." : operator?.banner_url ? `Everyone in ${office} sees the current picture.` : "Everyone sees the app's own picture."}</p>
            <div className="relative overflow-hidden rounded-xl border bg-secondary" style={{ aspectRatio: "16 / 6" }}>
              <img src={banner || "/images/van-top.webp"} alt={banner ? "Your dashboard picture" : "The app's own picture"} className="h-full w-full object-cover" />
              {!banner && <span className="absolute bottom-2 left-2 rounded-full bg-background/80 px-2 py-0.5 text-caption">The app's own picture</span>}
            </div>
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Upload a dashboard picture" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={!!busy} onClick={() => fileInput.current?.click()}><ImagePlus className="mr-2 h-4 w-4" />{busy === "upload" ? "Uploading…" : banner ? "Change picture" : "Upload picture"}</Button>
              {banner && <Button variant="ghost" onClick={() => setBanner("")}><Trash2 className="mr-2 h-4 w-4" />Use the app's own</Button>}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              {myBanner && <Button variant="ghost" disabled={!!busy} onClick={() => run("pic-reset", { action: "save_my_picture", banner_url: "" }, "Back to the office picture")}>Use the office picture</Button>}
              <span className="flex-1" />
              {canEditLook && <Button variant="outline" disabled={!!busy} onClick={() => run("pic-office", { action: "save_look", banner_url: banner }, `Picture saved for everyone in ${office}`)}>{busy === "pic-office" ? "Saving…" : "Save picture for everyone"}</Button>}
              <Button disabled={!!busy || (!banner && !myBanner)} onClick={() => run("pic-mine", { action: "save_my_picture", banner_url: banner }, banner ? "Picture saved, only you see it" : "Back to the office picture")}>{busy === "pic-mine" ? "Saving…" : "Save picture for me"}</Button>
            </div>
          </section>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
