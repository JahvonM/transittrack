import React, { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Mic, MicOff, Plus, Trash2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";
import { haptics } from "@/lib/haptics";
import { NOTE_MAX, orderTodos, parseSpoken, speechSupported } from "@/lib/officeNotes";

// The iPad's notes and to-do list for the office TV. Type, or tap the mic and
// say "add milk to my list" or "note that the depot closes at 5". A web page
// can only listen while it is open and the mic is tapped (iOS rule).

const call = async (action, extra = {}) => (await base44.functions.invoke("officeDisplay", { action, ...extra })).data;
const errorText = (e, fallback) => e?.response?.data?.error || e?.data?.error || e?.message || fallback;

// On the wall iPad (/tv-remote) `api` sends with its own credential and
// `notes` comes from its state, refreshed when something changes.
export default function NotesPanel({ api = call, notes, className, hint = "Shown on the TV when you pick Notes or To-do above." }) {
  const { toast } = useToast();
  const [kind, setKind] = useState("todo");
  const [items, setItems] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const rec = useRef(null);
  const kindRef = useRef(kind);
  kindRef.current = kind;

  const load = useCallback(async () => {
    try { setItems((await call("notes_list")).notes || []); }
    catch (e) { setItems([]); toast({ title: "Couldn't load the list", description: errorText(e, "Try again."), variant: "destructive" }); }
  }, [toast]);
  useEffect(() => { if (notes === undefined) load(); }, [load, notes === undefined]);
  useEffect(() => { if (notes !== undefined) setItems(notes); }, [notes]);

  const add = async (k, t) => {
    const clean = String(t || "").trim();
    if (!clean) return false;
    setBusy(true);
    try {
      const r = await api("notes_add", { kind: k, text: clean });
      setItems((p) => [r.note, ...(p || [])]);
      haptics.success?.();
      return true;
    } catch (e) {
      toast({ title: "Couldn't add it", description: errorText(e, "Try again."), variant: "destructive" });
      return false;
    } finally { setBusy(false); }
  };
  const submit = async (e) => { e.preventDefault(); if (await add(kind, text)) setText(""); };
  const toggle = async (n) => {
    setItems((p) => p.map((x) => (x.id === n.id ? { ...x, done: !x.done } : x)));
    try { await api("notes_update", { note_id: n.id, done: !n.done }); haptics.tap?.(); }
    catch (e) { setItems((p) => p.map((x) => (x.id === n.id ? { ...x, done: n.done } : x))); toast({ title: "Couldn't update it", description: errorText(e, "Try again."), variant: "destructive" }); }
  };
  const remove = async (n) => {
    const before = items;
    setItems((p) => p.filter((x) => x.id !== n.id));
    try { await api("notes_delete", { note_id: n.id }); }
    catch (e) { setItems(before); toast({ title: "Couldn't delete it", description: errorText(e, "Try again."), variant: "destructive" }); }
  };

  const listen = () => {
    if (listening) { rec.current?.stop(); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    const r = new SR();
    r.lang = navigator.language || "en-US";
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.onresult = async (ev) => {
      const spoken = ev.results?.[0]?.[0]?.transcript || "";
      const { kind: k, text: t } = parseSpoken(spoken, kindRef.current);
      if (!t) return;
      if (await add(k, t)) toast({ title: `Added to ${k === "todo" ? "to-do" : "notes"}`, description: t });
    };
    r.onend = () => setListening(false);
    r.onerror = (ev) => {
      setListening(false);
      if (ev?.error === "not-allowed" || ev?.error === "service-not-allowed") toast({ title: "Microphone is off", description: "Allow the microphone for this site in Safari settings, then try again.", variant: "destructive" });
    };
    rec.current = r;
    setListening(true);
    haptics.tap?.();
    try { r.start(); } catch { setListening(false); }
  };

  const shown = (items || []).filter((n) => n.kind === kind);
  const list = kind === "todo" ? orderTodos(shown) : shown;
  return (
    <section aria-label="Notes and to-do" className={cn("rounded-2xl border border-border bg-card p-4 sm:p-5", className ?? "mb-6")}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">Notes and to-do</h2>
          <p className="text-body-sm text-muted-foreground">{hint}</p>
        </div>
        <div role="group" aria-label="List" className="flex gap-2">
          {[["todo", "To-do"], ["note", "Notes"]].map(([k, label]) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
              className={cn("min-h-[44px] rounded-full border px-4 text-sm font-semibold", kind === k ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-accent")}>{label}</button>
          ))}
        </div>
      </div>
      <form onSubmit={submit} className="mb-3 flex gap-2">
        <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={NOTE_MAX} aria-label={kind === "todo" ? "New to-do" : "New note"} placeholder={kind === "todo" ? "Add a to-do" : "Add a note"} className="h-12 text-base" enterKeyHint="done" />
        {speechSupported() && (
          <Button type="button" variant={listening ? "destructive" : "outline"} className="h-12 w-12 shrink-0 px-0" onClick={listen} aria-label={listening ? "Stop listening" : "Speak to add"} aria-pressed={listening}>
            {listening ? <MicOff className="h-5 w-5" aria-hidden="true" /> : <Mic className="h-5 w-5" aria-hidden="true" />}
          </Button>
        )}
        <Button type="submit" className="h-12 shrink-0" disabled={busy || !text.trim()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus className="mr-1 h-4 w-4" aria-hidden="true" />}Add
        </Button>
      </form>
      {listening && <p role="status" className="mb-2 text-body-sm font-semibold text-primary">Listening. Try “add milk to my list” or “note that the depot closes at 5”.</p>}
      {items === null ? (
        <p className="py-3 text-body-sm text-muted-foreground">Loading…</p>
      ) : !list.length ? (
        <p className="py-3 text-body-sm text-muted-foreground">{kind === "todo" ? "Nothing to do yet." : "No notes yet."}</p>
      ) : (
        <ul className="divide-y divide-border">
          {list.map((n) => (
            <li key={n.id} className="flex min-h-[52px] items-center gap-3 py-1.5">
              {n.kind === "todo" && (
                <input type="checkbox" checked={n.done} onChange={() => toggle(n)} aria-label={`Done: ${n.text}`} className="h-6 w-6 shrink-0 accent-primary" />
              )}
              <span className={cn("min-w-0 flex-1 break-words text-base", n.done && "text-muted-foreground line-through")}>{n.text}</span>
              <button type="button" onClick={() => remove(n)} aria-label={`Delete: ${n.text}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-destructive">
                <Trash2 className="h-5 w-5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
