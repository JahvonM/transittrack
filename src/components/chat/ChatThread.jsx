import React, { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import EmojiPicker from "@/components/chat/EmojiPicker";
import { MessageCircle, Send, Pencil, Trash2, Check, CheckCheck, X, Image as ImageIcon, Mic, Square } from "lucide-react";
import { dayLabel } from "@/lib/chatInbox";

function formatTime(iso) {
  if (!iso) return "";
  try { return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }
  catch { return ""; }
}

// Resize/compress a photo client-side before it's sent — keeps chat payloads
// (especially the driver's base64-over-JSON path) small.
function compressImage(file, maxDim = 1280, quality = 0.7) {
  return new Promise((resolve) => {
    const img = new window.Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(img, 0, 0, width, height);
      canvas.toBlob((blob) => { URL.revokeObjectURL(url); resolve(blob || file); }, "image/jpeg", quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}

// Shared WhatsApp-style thread view: text/image/audio bubbles, edit/delete on
// "mine" messages, and an input row with text + photo + voice-note capture.
// Every consumer (driver/staff/admin/company/mechanic) supplies its own
// send/edit/delete/upload wiring — this component only renders and captures.
export default function ChatThread({
  messages,
  isMine,
  senderLabel,
  onSend,
  onSendImage,
  onSendAudio,
  onEdit,
  onDelete,
  sending,
  placeholder = "Type a message…",
  emptyText = "No messages yet.",
  quickReplies,
  // "page": the full-height chat of Admin → Messaging, laid out like a phone's
  // chat app (date dividers, times inside the bubbles, the box at the bottom).
  layout = "panel",
  // messageActions(m): extra controls under a message (Admin: hide or delete
  // a driver's pop-up message or reply).
  messageActions,
}) {
  const page = layout === "page";
  const [text, setText] = useState("");
  const [pending, setPending] = useState(null);
  const sendBusy = useRef(false);
  const [sendError, setSendError] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [recording, setRecording] = useState(false);
  const [uploading, setUploading] = useState(false);
  const bottomRef = useRef(null);
  const fileInputRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const chunksRef = useRef([]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ block: "nearest" }); }, [messages.length, pending?.id, pending?.__delivery]);

  const send = async (value) => {
    const trimmed = (value ?? text).trim();
    if (!trimmed || sending || sendBusy.current) return;
    sendBusy.current = true;
    const local = { id: "local-" + crypto.randomUUID(), text: trimmed, message_type: "text", created_date: new Date().toISOString(), __delivery: "Sending…" };
    setPending(local); setSendError("");
    try {
      const result = await onSend(trimmed);
      const record = result?.message || result;
      setPending(record?.id ? { ...record, __delivery: "Sent" } : null);
      setText(current => current.trim() === trimmed ? "" : current);
    } catch {
      setPending({ ...local, __delivery: "Not sent" });
      setSendError("Couldn't send. Your message is still here; try again.");
    } finally { sendBusy.current = false; }
  };
  const shown = pending && !messages.some(m=>m.id===pending.id) ? [...messages,pending] : messages;

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !onSendImage) return;
    setUploading(true);
    try {
      const compressed = await compressImage(file);
      await onSendImage(compressed);
    } catch { setSendError("Couldn’t send the attachment. Try again."); } finally {
      setUploading(false);
    }
  };

  const toggleRecording = async () => {
    if (!onSendAudio) return;
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = window.MediaRecorder?.isTypeSupported?.("audio/webm") ? "audio/webm" : "";
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => { if (ev.data.size > 0) chunksRef.current.push(ev.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
        setUploading(true);
        try { await onSendAudio(blob); }
        catch { setSendError("Couldn't send the voice note. Try again."); }
        finally { setUploading(false); }
      };
      rec.start();
      mediaRecorderRef.current = rec;
      setRecording(true);
    } catch {
      setRecording(false);
    }
  };

  const startEdit = (m) => { setEditingId(m.id); setEditText(m.text); setConfirmDeleteId(null); };
  const cancelEdit = () => { setEditingId(null); setEditText(""); };
  const saveEdit = async (m) => {
    const trimmed = editText.trim();
    if (!trimmed) return;
    try { await onEdit(m, trimmed); cancelEdit(); setSendError(""); }
    catch { setSendError("Couldn't edit. Your changes are still here; try again."); }
  };
  const removeMessage = async (id) => {
    try { await onDelete(id); setConfirmDeleteId(null); setSendError(""); }
    catch { setSendError("Couldn't delete the message. Try again."); }
  };

  return (
    <div className={page ? "flex h-full min-h-0 flex-col" : "space-y-3"}>
      <div className={page ? "tt-chat-wall min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-3 sm:px-6" : "space-y-2 max-h-[50vh] overflow-y-auto"} role={page ? "log" : undefined} aria-label={page ? "Messages" : undefined}>
        {shown.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-8">
            <MessageCircle className="w-7 h-7 mx-auto mb-2 opacity-40" />
            {emptyText}
          </p>
        )}
        {shown.map((m, i) => {
          const mine = !!m.__delivery || isMine(m);
          const day = page ? dayLabel(m.created_date) : "";
          const newDay = page && day && day !== dayLabel(shown[i - 1]?.created_date);
          const isEditing = editingId === m.id;
          const isLocal = !!m.__delivery || String(m.id).startsWith("local-");
          const isMedia = m.message_type === "image" || m.message_type === "audio";
          return (
            <React.Fragment key={m.id}>
            {newDay && <div className="flex justify-center py-1.5"><span className="rounded-lg bg-card/90 px-2.5 py-1 text-caption font-semibold text-muted-foreground shadow-sm">{day}</span></div>}
            <div className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
              <div className={page
                ? `max-w-[85%] rounded-2xl px-3 py-1.5 shadow-sm sm:max-w-[65%] ${mine ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm border border-border bg-card"}`
                : `max-w-[80%] rounded-2xl px-3.5 py-2 ${mine ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
                {!mine && (
                  <div className="text-xs font-medium opacity-70 mb-0.5">
                    {senderLabel ? senderLabel(m) : m.sender_name}
                  </div>
                )}
                {isEditing ? (
                  <div className="flex items-center gap-1.5">
                    <Input
                      autoFocus
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") saveEdit(m); if (e.key === "Escape") cancelEdit(); }}
                      className="h-8 text-sm bg-background text-foreground"
                    />
                    <button type="button" onClick={() => saveEdit(m)} className="shrink-0"><Check className="w-4 h-4" /></button>
                    <button type="button" onClick={cancelEdit} className="shrink-0"><X className="w-4 h-4" /></button>
                  </div>
                ) : m.message_type === "image" && m.media_url ? (
                  <a href={m.media_url} target="_blank" rel="noopener noreferrer">
                    <img src={m.media_url} alt="Shared" loading="lazy" decoding="async" className="rounded-lg max-h-64 max-w-full" />
                  </a>
                ) : m.message_type === "audio" && m.media_url ? (
                  <audio controls src={m.media_url} className="max-w-[220px] h-9" />
                ) : (
                  <div className="text-sm whitespace-pre-wrap">{m.text}</div>
                )}
                <div className={`text-caption mt-0.5 ${page ? "flex items-center justify-end gap-1" : ""} ${mine ? "text-primary-foreground/70" : "text-muted-foreground"}`}>
                  {formatTime(m.created_date)}{m.edited ? " · edited" : ""}{m.__delivery && <span role="status"> · {m.__delivery}</span>}
                  {page && mine && !m.__delivery && <CheckCheck className="h-3.5 w-3.5" aria-label="Sent" />}
                </div>
              </div>
              {mine && !isLocal && (onEdit || onDelete) && (
                <div className="flex items-center gap-2 mt-1 px-1">
                  {onEdit && !isMedia && !isEditing && (
                    <button type="button" onClick={() => startEdit(m)} className="text-muted-foreground hover:text-foreground" aria-label="Edit message">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {onDelete && !isEditing && (confirmDeleteId === m.id ? (
                    <>
                      <button type="button" onClick={() => removeMessage(m.id)} className="text-xs text-destructive font-medium">Delete?</button>
                      <button type="button" onClick={() => setConfirmDeleteId(null)} className="text-xs text-muted-foreground">Cancel</button>
                    </>
                  ) : (
                    <button type="button" onClick={() => setConfirmDeleteId(m.id)} className="text-muted-foreground hover:text-destructive" aria-label="Delete message">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>
              )}
              {messageActions && !isLocal && <div className="px-1">{messageActions(m)}</div>}
            </div>
            </React.Fragment>
          );
        })}
        <div ref={bottomRef} />
      </div>
      {quickReplies?.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {quickReplies.map((q) => (
            <Button key={q} type="button" variant="outline" size="sm" disabled={sending} onClick={() => send(q)}>{q}</Button>
          ))}
        </div>
      )}
      <div className={page ? "flex items-center gap-2 border-t border-border bg-card px-3 py-2" : "flex gap-2 items-center"}>
        {onSendImage && (
          <>
            <input ref={fileInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleFile} />
            <Button type="button" variant="outline" size="icon" className="shrink-0" onClick={() => fileInputRef.current?.click()} disabled={uploading} aria-label="Send photo">
              <ImageIcon className="w-4 h-4" />
            </Button>
          </>
        )}
        {onSendAudio && (
          <Button type="button" variant={recording ? "destructive" : "outline"} size="icon" className="shrink-0" onClick={toggleRecording} disabled={uploading} aria-label={recording ? "Stop recording" : "Record voice note"}>
            {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </Button>
        )}
        <EmojiPicker onPick={(emoji) => setText((current) => current + emoji)} disabled={uploading} />
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder}
          onKeyDown={(e) => { if (e.key === "Enter") send(); }}
          disabled={uploading}
          className={page ? "rounded-full" : undefined}
          aria-label={page ? "Message" : undefined}
        />
        <Button aria-label="Send message" className={page ? "rounded-full" : undefined} size={page ? "icon" : "default"} onClick={() => send()} disabled={sending || pending?.__delivery === "Sending…" || uploading || !text.trim()}>
          <Send className="w-4 h-4" />
        </Button>
      </div>
      {sendError && <p role="alert" className={`text-xs text-destructive ${page ? "bg-card px-3 pb-2" : ""}`}>{sendError}</p>}
      {uploading && <p className={`text-xs text-muted-foreground ${page ? "bg-card px-3 pb-2" : ""}`}>Uploading…</p>}
    </div>
  );
}