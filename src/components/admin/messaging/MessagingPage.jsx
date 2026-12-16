import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Building2, Bus, Megaphone, MessageCircle, Radio, Search, SquarePen, User, Users, Wrench } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Segmented, StatusChip } from "@/components/admin/kit";
import { RemoveMenu } from "@/components/admin/RemoveMenu";
import ChatThread from "@/components/chat/ChatThread";
import { cn } from "@/lib/utils";
import {
  CHAT_CHANNELS, EVERYONE, broadcastAsMessage, buildChats, channelLabel, emptyChat, inbox, isMineBroadcast, isMineGroup, preview,
} from "@/lib/chatInbox";

// Admin → Messaging, laid out like a phone's chat app: every conversation on
// the left (bus chats, drivers' pop-up messages, announcements to everyone),
// newest first, and the open one on the right. On a phone the list and the
// conversation take turns. Nothing the old page did is gone: "New chat" sends
// to a driver or to everyone, and drivers' replies sit in their chat.

const READ_KEY = "tt-chat-read";
// When each chat was last opened on this computer. The first visit starts
// the count, so years of old messages don't all show as unread.
const readStore = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(READ_KEY) || "null");
    if (saved && typeof saved === "object") return saved;
    const fresh = { __since: new Date().toISOString() };
    localStorage.setItem(READ_KEY, JSON.stringify(fresh));
    return fresh;
  } catch {
    return { __since: new Date().toISOString() };
  }
};
const CHANNEL_ICON = { dispatch: Radio, staff: Users, company: Building2, mechanic: Wrench };
const clock = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString([], { day: "numeric", month: "short" });
};

function Avatar({ chat, className }) {
  const Icon = chat.kind === "everyone" ? Megaphone : chat.kind === "driver" ? User : Bus;
  return (
    <span className={cn("relative grid h-11 w-11 shrink-0 place-items-center rounded-full", chat.kind === "everyone" ? "bg-warning/15 text-warning" : "bg-primary/15 text-primary", className)} aria-hidden="true">
      <Icon className="h-5 w-5" />
      {chat.kind === "bus" && (() => { const C = CHANNEL_ICON[chat.channel] || MessageCircle; return <span className="absolute -bottom-0.5 -right-0.5 grid h-5 w-5 place-items-center rounded-full border-2 border-card bg-secondary text-foreground"><C className="h-3 w-3" /></span>; })()}
    </span>
  );
}

export default function MessagingPage({ vehicles = [] }) {
  const [groupMessages, setGroupMessages] = useState([]);
  const [broadcasts, setBroadcasts] = useState([]);
  const [lastRead, setLastRead] = useState(readStore);
  const [openKey, setOpenKey] = useState(null);
  const [draftChat, setDraftChat] = useState(null); // a new chat with no messages yet
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [picking, setPicking] = useState(false);
  const [sending, setSending] = useState(false);
  const [title, setTitle] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const reloadBroadcasts = useCallback(() => base44.entities.Broadcast.list("-created_date", 300).then((rows) => setBroadcasts(Array.isArray(rows) ? rows : [])).catch(() => {}), []);

  // Everything, then live: one subscription each covers every chat.
  useEffect(() => {
    base44.entities.GroupMessage.list("-created_date", 500).then((rows) => setGroupMessages(Array.isArray(rows) ? rows : [])).catch(() => {});
    reloadBroadcasts();
    const live = (set) => (event) => set((prev) => {
      const rest = prev.filter((r) => r.id !== event.id);
      return event.type === "delete" || !event.data ? rest : [event.data, ...rest];
    });
    const offGroup = base44.entities.GroupMessage.subscribe(live(setGroupMessages));
    const offBroadcast = base44.entities.Broadcast.subscribe(live(setBroadcasts));
    return () => { offGroup?.(); offBroadcast?.(); };
  }, [reloadBroadcasts]);

  const drivers = useMemo(() => vehicles
    .filter((v) => v.driver_email)
    .filter((v, i, arr) => arr.findIndex((x) => x.driver_email === v.driver_email) === i)
    .map((v) => ({ email: v.driver_email, name: v.driver_name || "", vehicle_name: v.name || "", vehicle_id: v.id, company_id: v.company_id || "", company_name: v.company_name || "" })), [vehicles]);
  const chats = useMemo(() => buildChats({ vehicles, groupMessages, broadcasts, drivers, showHidden }), [vehicles, groupMessages, broadcasts, drivers, showHidden]);
  const hiddenCount = broadcasts.filter((b) => b?.hidden_at).length;
  const list = useMemo(() => inbox(chats, { lastRead, query, filter }), [chats, lastRead, query, filter]);
  const unreadTotal = useMemo(() => inbox(chats, { lastRead }).filter((c) => c.unread > 0).length, [chats, lastRead]);
  const open = chats.find((c) => c.key === openKey) || (draftChat?.key === openKey ? draftChat : null);

  // Opening a chat (and new messages arriving in it) marks it read.
  const markRead = useCallback((key) => setLastRead((prev) => {
    const next = { ...prev, [key]: new Date().toISOString() };
    try { localStorage.setItem(READ_KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
    return next;
  }), []);
  useEffect(() => { if (openKey) markRead(openKey); }, [openKey, open?.messages.length, markRead]);
  const openChat = (chat) => { setOpenKey(chat.key); setTitle(""); };

  const notify = (message) => { if (message?.id) base44.functions.invoke("notifyAdminMessage", { message_id: message.id }).catch(() => {}); };
  const sendGroup = async (chat, fields) => {
    const created = await base44.entities.GroupMessage.create({
      vehicle_id: chat.vehicle.id, vehicle_name: chat.vehicle.name, company_id: chat.vehicle.company_id, company_name: chat.vehicle.company_name,
      channel: chat.channel, sender_role: "admin", sender_name: "Admin", ...fields,
    });
    setGroupMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [created, ...prev]));
    notify(created);
    return created;
  };
  const send = async (text) => {
    if (!open) return undefined;
    setSending(true);
    try {
      if (open.kind === "bus") return await sendGroup(open, { text });
      const payload = { type: "info", message: text, title: open.kind === "everyone" && title.trim() ? title.trim() : undefined };
      if (open.kind === "driver") Object.assign(payload, { driver_email: open.driver?.email || open.email, driver_name: open.driver?.name || "", vehicle_name: open.driver?.vehicle_name || "", company_id: open.driver?.company_id || "", company_name: open.driver?.company_name || "" });
      const created = await base44.entities.Broadcast.create(payload);
      setBroadcasts((prev) => (prev.some((b) => b.id === created?.id) ? prev : [created, ...prev]));
      setTitle("");
      return broadcastAsMessage(created);
    } finally {
      setSending(false);
    }
  };
  const sendMedia = async (blob, messageType) => {
    const file = new File([blob], `${messageType}-${Date.now()}.${messageType === "image" ? "jpg" : "webm"}`, { type: blob.type });
    const { file_url } = await base44.integrations.Core.UploadPublicFile({ file });
    return sendGroup(open, { text: "", message_type: messageType, media_url: file_url });
  };

  const start = (chat) => { setPicking(false); const existing = chats.find((c) => c.key === chat.key); if (!existing) setDraftChat(chat); openChat(existing || chat); };
  const bus = open?.kind === "bus";

  return (
    <div className="flex h-[calc(100dvh-11rem)] min-h-[480px] overflow-hidden rounded-2xl border border-border bg-card" aria-label="Messaging">
      {/* The chats. */}
      <section aria-label="Chats" className={cn("flex w-full min-w-0 flex-col border-r border-border md:w-[340px] md:shrink-0 lg:w-[380px]", open && "hidden md:flex")}>
        <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3">
          <h2 className="font-display text-title-sm font-bold">Chats{unreadTotal > 0 && <span className="ml-2 rounded-full bg-primary px-2 py-0.5 align-middle text-caption text-primary-foreground">{unreadTotal}</span>}</h2>
          <Button size="sm" onClick={() => setPicking(true)}><SquarePen className="h-4 w-4" /> New chat</Button>
        </div>
        <div className="space-y-2 px-3 pb-2">
          <label className="relative block">
            <span className="sr-only">Search chats</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats"
              className="h-10 w-full rounded-full border border-input bg-secondary/50 pl-9 pr-3 text-body-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          </label>
          <Segmented size="sm" label="Show chats" value={filter} onChange={setFilter} options={[
            { value: "all", label: "All" }, { value: "unread", label: "Unread" }, { value: "buses", label: "Buses" }, { value: "drivers", label: "Drivers" },
          ]} />
          {hiddenCount > 0 && (
            <button type="button" className="px-1 text-caption font-semibold text-primary" aria-pressed={showHidden} onClick={() => setShowHidden(!showHidden)}>
              {showHidden ? "Leave out hidden messages" : `Show ${hiddenCount} hidden message${hiddenCount === 1 ? "" : "s"}`}
            </button>
          )}
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {list.length === 0 && (
            <li className="px-6 py-10 text-center text-body-sm text-muted-foreground">
              {chats.length ? "No chats match." : "No messages yet. Start one with New chat."}
            </li>
          )}
          {list.map((chat) => (
            <li key={chat.key}>
              <button type="button" onClick={() => openChat(chat)} aria-current={chat.key === openKey ? "true" : undefined}
                className={cn("flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", chat.key === openKey && "bg-secondary")}>
                <Avatar chat={chat} />
                <span className="min-w-0 flex-1 border-b border-border/60 pb-2.5">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-semibold">{chat.title}</span>
                    <span className={cn("shrink-0 text-caption", chat.unread ? "font-semibold text-primary" : "text-muted-foreground")}>{chat.last ? clock(chat.last.created_date) : ""}</span>
                  </span>
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-body-sm text-muted-foreground">{preview(chat)}</span>
                    {chat.unread > 0 && <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-caption font-bold text-primary-foreground" aria-label={`${chat.unread} unread`}>{chat.unread}</span>}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* The open conversation. */}
      <section aria-label={open ? `Chat: ${open.title}` : "No chat open"} className={cn("min-w-0 flex-1 flex-col", open ? "flex" : "hidden md:flex")}>
        {!open ? (
          <div className="tt-chat-wall grid flex-1 place-items-center p-8 text-center">
            <div className="max-w-sm space-y-2">
              <MessageCircle className="mx-auto h-10 w-10 text-muted-foreground" aria-hidden="true" />
              <p className="font-semibold">Pick a chat</p>
              <p className="text-body-sm text-muted-foreground">Bus chats, messages that pop up on a driver's screen, and announcements to everyone are all here. Start a new one with New chat.</p>
            </div>
          </div>
        ) : (
          <>
            <header className="flex items-center gap-3 border-b border-border bg-card px-3 py-2">
              <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setOpenKey(null)} aria-label="Back to chats"><ArrowLeft className="h-5 w-5" /></Button>
              <Avatar chat={open} className="h-10 w-10" />
              <div className="min-w-0">
                <h2 className="truncate font-semibold">{open.title}</h2>
                <p className="truncate text-caption text-muted-foreground">
                  {open.kind === "bus" ? `${open.subtitle ? `${open.subtitle} · ` : ""}${channelLabel(open.channel)} chat` : open.kind === "driver" ? "Pops up on the driver's screen" : "Goes to every driver and passenger"}
                </p>
              </div>
            </header>
            {open.kind === "everyone" && (
              <div className="border-b border-border bg-card px-3 py-2">
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (optional), e.g. Route change" aria-label="Announcement title (optional)" maxLength={80} className="h-9" />
              </div>
            )}
            <div className="min-h-0 flex-1">
              <ChatThread key={open.key} layout="page"
                messages={open.messages}
                isMine={bus ? isMineGroup : isMineBroadcast}
                senderLabel={(m) => (bus ? (m.sender_role === "driver" ? m.sender_name || "Driver" : m.sender_name || "Someone") : m.sender_name)}
                onSend={send}
                onSendImage={bus ? (blob) => sendMedia(blob, "image") : undefined}
                onSendAudio={bus ? (blob) => sendMedia(blob, "audio") : undefined}
                onEdit={bus ? (m, text) => base44.entities.GroupMessage.update(m.id, { text, edited: true }) : undefined}
                onDelete={bus ? (id) => base44.entities.GroupMessage.delete(id) : undefined}
                messageActions={bus ? undefined : (m) => (
                  <span className="flex items-center gap-1">
                    {m.hidden_at && <StatusChip tone="neutral" dot={false}>Hidden</StatusChip>}
                    <RemoveMenu entity="Broadcast" record={m} label="this message" onChanged={reloadBroadcasts} />
                  </span>
                )}
                sending={sending}
                emptyText={open.kind === "driver" ? "Nothing sent yet. What you send pops up on their screen." : open.kind === "everyone" ? "No announcements yet." : "No messages yet."}
                placeholder={open.kind === "everyone" ? "Announcement to everyone…" : open.kind === "driver" ? `Message ${open.title}…` : `Message ${open.title}…`}
              />
            </div>
          </>
        )}
      </section>

      <NewChatDialog open={picking} onOpenChange={setPicking} vehicles={vehicles} drivers={drivers} onStart={start} />
    </div>
  );
}

// New chat: everyone, a driver, or a bus's chat on one channel.
function NewChatDialog({ open, onOpenChange, vehicles, drivers, onStart }) {
  const [busId, setBusId] = useState(null);
  useEffect(() => { if (open) setBusId(null); }, [open]);
  const bus = vehicles.find((v) => v.id === busId);
  const row = "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{bus ? `${bus.name}: which chat?` : "New chat"}</DialogTitle>
          <DialogDescription>{bus ? "Each bus has a chat for each group." : "An announcement, a driver, or a bus's chat."}</DialogDescription>
        </DialogHeader>
        {bus ? (
          <div className="space-y-1">
            {CHAT_CHANNELS.map((c) => { const Icon = CHANNEL_ICON[c.channel]; return (
              <button key={c.channel} type="button" className={row} onClick={() => onStart(emptyChat({ kind: "bus", vehicle: bus, channel: c.channel }))}>
                <span className="grid h-9 w-9 place-items-center rounded-full bg-primary/15 text-primary"><Icon className="h-4 w-4" aria-hidden="true" /></span>{c.label}
              </button>
            ); })}
            <Button variant="ghost" size="sm" onClick={() => setBusId(null)}><ArrowLeft className="h-4 w-4" /> All chats</Button>
          </div>
        ) : (
          <div className="space-y-3">
            <button type="button" className={row} onClick={() => onStart(emptyChat({ kind: EVERYONE }))}>
              <span className="grid h-9 w-9 place-items-center rounded-full bg-warning/15 text-warning"><Megaphone className="h-4 w-4" aria-hidden="true" /></span>
              <span><span className="block font-semibold">Everyone</span><span className="text-caption text-muted-foreground">Every driver and passenger</span></span>
            </button>
            <div>
              <p className="px-3 pb-1 text-caption font-semibold uppercase text-muted-foreground">Drivers</p>
              {drivers.length === 0 && <p className="px-3 text-body-sm text-muted-foreground">No drivers assigned to buses yet.</p>}
              {drivers.map((d) => (
                <button key={d.email} type="button" className={row} onClick={() => onStart(emptyChat({ kind: "driver", driver: d }))}>
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-primary/15 text-primary"><User className="h-4 w-4" aria-hidden="true" /></span>
                  <span><span className="block font-semibold">{d.name || "Driver"}</span><span className="text-caption text-muted-foreground">{d.vehicle_name}</span></span>
                </button>
              ))}
            </div>
            <div>
              <p className="px-3 pb-1 text-caption font-semibold uppercase text-muted-foreground">Bus chats</p>
              {vehicles.filter((v) => v.id).map((v) => (
                <button key={v.id} type="button" className={row} onClick={() => setBusId(v.id)}>
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-primary/15 text-primary"><Bus className="h-4 w-4" aria-hidden="true" /></span>
                  <span><span className="block font-semibold">{v.name}</span><span className="text-caption text-muted-foreground">{v.driver_name || "No driver"}</span></span>
                </button>
              ))}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
