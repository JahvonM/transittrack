import { describe, expect, it } from "vitest";
import { EVERYONE, buildChats, busChatKey, dayLabel, driverChatKey, emptyChat, inbox, preview, unreadCount } from "@/lib/chatInbox";

const at = (h, m = 0, day = 1) => new Date(2026, 11, day, h, m).toISOString();
const vehicles = [{ id: "bus-a", name: "Bus A", driver_name: "Kofi", driver_email: "kofi@test.invalid", company_id: "c1", company_name: "Island Transit" }];
const groupMessages = [
  { id: "g1", vehicle_id: "bus-a", channel: "dispatch", sender_role: "driver", sender_name: "Kofi", text: "Leaving the depot", created_date: at(7) },
  { id: "g2", vehicle_id: "bus-a", channel: "dispatch", sender_role: "admin", sender_name: "Admin", text: "Thanks", created_date: at(7, 5) },
  { id: "g3", vehicle_id: "bus-a", sender_role: "staff", sender_name: "Ana", text: "Is the bus late?", created_date: at(9) },
  { id: "g4", vehicle_id: "bus-gone", vehicle_name: "Old bus", channel: "mechanic", sender_role: "mechanic", message_type: "image", text: "", created_date: at(6) },
];
const broadcasts = [
  { id: "b1", type: "info", message: "Pick up at the hotel", driver_email: "Kofi@test.invalid", driver_name: "Kofi", vehicle_name: "Bus A", created_date: at(8) },
  { id: "b2", type: "info", message: "On my way", is_reply: true, driver_email: "kofi@test.invalid", driver_name: "Kofi", vehicle_name: "Bus A", created_date: at(8, 10) },
  { id: "b3", type: "info", title: "Road closed", message: "Use the bypass", created_date: at(5) },
  { id: "b4", type: "info", message: "old", hidden_at: at(4), created_date: at(4) },
];

describe("Messaging chats", () => {
  const chats = buildChats({ vehicles, groupMessages, broadcasts });
  const byKey = Object.fromEntries(chats.map((c) => [c.key, c]));

  it("makes one chat per bus channel, per driver, and one for everyone", () => {
    expect(Object.keys(byKey).sort()).toEqual([busChatKey("bus-a", "dispatch"), busChatKey("bus-a", "staff"), busChatKey("bus-gone", "mechanic"), driverChatKey("kofi@test.invalid"), EVERYONE].sort());
    expect(byKey[busChatKey("bus-a", "dispatch")].title).toBe("Bus A · Dispatch");
    // A message with no channel is the passengers' chat; a bus no longer listed keeps its name.
    expect(byKey[busChatKey("bus-a", "staff")].title).toBe("Bus A · Passengers");
    expect(byKey[busChatKey("bus-gone", "mechanic")].title).toBe("Old bus · Mechanic");
    // The driver's messages and replies are one conversation, whatever the email's capitals.
    expect(byKey[driverChatKey("kofi@test.invalid")].messages.map((m) => m.id)).toEqual(["b1", "b2"]);
    // An announcement keeps its title; a hidden one is left out unless asked for.
    expect(byKey[EVERYONE].messages.map((m) => m.text)).toEqual(["Road closed\nUse the bypass"]);
    expect(buildChats({ broadcasts, showHidden: true }).find((c) => c.key === EVERYONE).messages).toHaveLength(2);
  });

  it("lists the newest first, counts what others sent since the chat was last opened, and filters", () => {
    const lastRead = { [busChatKey("bus-a", "dispatch")]: at(7, 1) };
    expect(inbox(chats, { lastRead }).map((c) => [c.key, c.unread])).toEqual([
      [busChatKey("bus-a", "staff"), 1],
      [driverChatKey("kofi@test.invalid"), 1],
      [busChatKey("bus-a", "dispatch"), 0],
      [busChatKey("bus-gone", "mechanic"), 1],
      [EVERYONE, 0],
    ]);
    expect(unreadCount(byKey[EVERYONE])).toBe(0);
    // Nothing from before this computer first opened Messaging counts.
    expect(inbox(chats, { lastRead: { __since: at(8, 30) } }).filter((c) => c.unread).map((c) => c.key)).toEqual([busChatKey("bus-a", "staff")]);
    expect(inbox(chats, { lastRead, filter: "unread" })).toHaveLength(3);
    expect(inbox(chats, { filter: "drivers" }).map((c) => c.kind)).toEqual(["driver"]);
    expect(inbox(chats, { filter: "buses" })).toHaveLength(3);
    expect(inbox(chats, { query: "late" }).map((c) => c.key)).toEqual([busChatKey("bus-a", "staff")]);
    expect(inbox(chats, { query: "kofi" }).map((c) => c.key)).toContain(driverChatKey("kofi@test.invalid"));
  });

  it("previews the last message the way a chat app does", () => {
    expect(preview(byKey[busChatKey("bus-a", "dispatch")])).toBe("You: Thanks");
    expect(preview(byKey[busChatKey("bus-a", "staff")])).toBe("Ana: Is the bus late?");
    expect(preview(byKey[busChatKey("bus-gone", "mechanic")])).toBe("Someone: Photo");
    expect(preview(byKey[driverChatKey("kofi@test.invalid")])).toBe("On my way");
    expect(preview(byKey[EVERYONE])).toBe("You: Road closed Use the bypass");
    expect(preview(emptyChat({ kind: "bus", vehicle: vehicles[0], channel: "company" }))).toBe("Kofi");
  });

  it("names the days between messages", () => {
    const now = new Date(2026, 11, 3, 12);
    expect(dayLabel(at(9, 0, 3), now)).toBe("Today");
    expect(dayLabel(at(9, 0, 2), now)).toBe("Yesterday");
    expect(dayLabel(at(9, 0, 1), now)).toMatch(/1/);
    expect(dayLabel("nope", now)).toBe("");
  });
});
