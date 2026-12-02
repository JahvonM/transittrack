// Admin → Messaging, laid out like a phone's chat app: every conversation in
// one list, newest first, with what was said last and how many are unread.
//
// Three kinds of chat:
// - bus:      a bus's group chat on one channel (GroupMessage: Passengers,
//             Company, Dispatch or Mechanic), as in the chat bubble.
// - driver:   messages that pop up on one driver's screen, and their replies
//             (Broadcast with driver_email).
// - everyone: announcements to every driver and passenger (Broadcast with no
//             driver).
// "Unread" is what others sent after this computer last opened the chat.

export const CHAT_CHANNELS = [
  { channel: "dispatch", label: "Dispatch" },
  { channel: "staff", label: "Passengers" },
  { channel: "company", label: "Company" },
  { channel: "mechanic", label: "Mechanic" },
];
export const channelLabel = (channel) => CHAT_CHANNELS.find((c) => c.channel === channel)?.label || "Chat";

const time = (m) => Date.parse(m?.created_date || "") || 0;
const byTime = (a, b) => time(a) - time(b);

export const busChatKey = (vehicleId, channel) => `bus:${vehicleId}:${channel}`;
export const driverChatKey = (email) => `driver:${String(email || "").toLowerCase()}`;
export const EVERYONE = "everyone";

// Who sent it: the office (mine) or someone else.
export const isMineGroup = (m) => m?.sender_role === "admin";
export const isMineBroadcast = (m) => !m?.is_reply;

// Broadcasts as chat messages (the thread view reads text and sender_name).
export const broadcastAsMessage = (b) => ({
  ...b,
  text: b.title ? `${b.title}\n${b.message || ""}` : b.message || "",
  message_type: "text",
  sender_name: b.is_reply ? b.driver_name || "Driver" : "Admin",
});

// showHidden: include pop-up messages an admin hid from the list.
export function buildChats({ vehicles = [], groupMessages = [], broadcasts = [], drivers = [], showHidden = false }) {
  const chats = new Map();
  const busById = new Map(vehicles.filter((v) => v?.id).map((v) => [v.id, v]));

  for (const m of groupMessages) {
    if (!m?.vehicle_id) continue;
    const channel = m.channel || "staff";
    const key = busChatKey(m.vehicle_id, channel);
    if (!chats.has(key)) {
      const vehicle = busById.get(m.vehicle_id) || { id: m.vehicle_id, name: m.vehicle_name || "A bus", company_id: m.company_id, company_name: m.company_name };
      chats.set(key, { key, kind: "bus", vehicle, channel, title: `${vehicle.name} · ${channelLabel(channel)}`, subtitle: vehicle.driver_name || "", messages: [] });
    }
    chats.get(key).messages.push(m);
  }

  const shown = broadcasts.filter((b) => b && (showHidden || !b.hidden_at));
  for (const b of shown) {
    const email = String(b.driver_email || "").toLowerCase();
    const key = email ? driverChatKey(email) : b.is_reply ? null : EVERYONE;
    if (!key) continue;
    if (!chats.has(key)) {
      chats.set(key, key === EVERYONE
        ? { key, kind: "everyone", title: "Everyone", subtitle: "Announcements to every driver and passenger", messages: [] }
        : { key, kind: "driver", email, title: b.driver_name || email, subtitle: b.vehicle_name ? `Driver · ${b.vehicle_name}` : "Driver", driver: { email, name: b.driver_name || "", vehicle_name: b.vehicle_name || "", vehicle_id: b.vehicle_id || "", company_id: b.company_id || "", company_name: b.company_name || "" }, messages: [] });
    }
    chats.get(key).messages.push(broadcastAsMessage(b));
  }
  // A driver's chat is named after the bus they drive today, if known.
  for (const d of drivers) {
    const chat = chats.get(driverChatKey(d.email));
    if (chat && !chat.driver.vehicle_name && d.vehicle_name) chat.subtitle = `Driver · ${d.vehicle_name}`;
  }

  for (const chat of chats.values()) {
    chat.messages.sort(byTime);
    chat.last = chat.messages[chat.messages.length - 1] || null;
  }
  return [...chats.values()];
}

// The chat for a conversation that has no messages yet (from "New chat").
export function emptyChat({ kind, vehicle, channel, driver }) {
  if (kind === "bus") return { key: busChatKey(vehicle.id, channel), kind, vehicle, channel, title: `${vehicle.name} · ${channelLabel(channel)}`, subtitle: vehicle.driver_name || "", messages: [], last: null };
  if (kind === "driver") return { key: driverChatKey(driver.email), kind, email: String(driver.email).toLowerCase(), title: driver.name || driver.email, subtitle: driver.vehicle_name ? `Driver · ${driver.vehicle_name}` : "Driver", driver, messages: [], last: null };
  return { key: EVERYONE, kind: "everyone", title: "Everyone", subtitle: "Announcements to every driver and passenger", messages: [], last: null };
}

const mine = (chat, m) => (chat.kind === "bus" ? isMineGroup(m) : isMineBroadcast(m));

// lastRead: { [chat key]: when it was last opened, __since: when this
// computer first opened Messaging (older messages aren't "unread" there). }
export function unreadCount(chat, lastRead = {}) {
  const since = Math.max(Date.parse(lastRead[chat.key] || "") || 0, Date.parse(lastRead.__since || "") || 0);
  return chat.messages.filter((m) => !mine(chat, m) && time(m) > since).length;
}

// The list as shown: newest conversation first, filtered by what's typed and
// by All / Unread / Buses / Drivers.
export function inbox(chats, { lastRead = {}, query = "", filter = "all" } = {}) {
  const q = String(query || "").trim().toLowerCase();
  return chats
    .map((chat) => ({ ...chat, unread: unreadCount(chat, lastRead) }))
    .filter((chat) => filter === "all"
      || (filter === "unread" && chat.unread > 0)
      || (filter === "buses" && chat.kind === "bus")
      || (filter === "drivers" && chat.kind === "driver"))
    .filter((chat) => !q || [chat.title, chat.subtitle, chat.last?.text].some((s) => String(s || "").toLowerCase().includes(q)))
    .sort((a, b) => time(b.last) - time(a.last) || a.title.localeCompare(b.title));
}

// "You: On my way" / "Kofi: On my way" / "Photo".
export function preview(chat) {
  const m = chat.last;
  if (!m) return chat.subtitle || "No messages yet";
  const body = m.message_type === "image" ? "Photo" : m.message_type === "audio" ? "Voice note" : String(m.text || "").split("\n").join(" ");
  if (mine(chat, m)) return `You: ${body}`;
  return chat.kind === "bus" ? `${m.sender_name || (m.sender_role === "driver" ? "Driver" : "Someone")}: ${body}` : body;
}

// Under a message: "Today", "Yesterday", or the date.
export function dayLabel(iso, now = new Date()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}
