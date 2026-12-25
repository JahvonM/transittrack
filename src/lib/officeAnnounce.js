// What the office TV announces: late buses (flashed, and spoken when "Read
// alerts aloud" is on) and new messages or welcomes. Only what is new since
// the screen started: a refresh doesn't repeat everything.

const lateIds = (feed) => (feed?.alerts?.late || []).map((l) => l.id);

// seen: a React ref holding { late: Set, message } (null on the first feed).
export function newAnnouncements(seen, feed) {
  const late = feed?.alerts?.late || [];
  const message = feed?.display?.message || null;
  if (!seen.current) {
    seen.current = { late: new Set(lateIds(feed)), message: message?.id || null };
    return [];
  }
  const out = [];
  for (const l of late) if (!seen.current.late.has(l.id)) { seen.current.late.add(l.id); out.push({ kind: "late", item: l }); }
  if (message?.id && message.id !== seen.current.message) out.push({ kind: message.kind === "welcome" ? "welcome" : "message", item: message });
  seen.current.message = message?.id || null;
  return out;
}

export function lateFlashText(l) {
  return `${l.bus || "A bus"} is ${l.minutes_late} minutes late for ${l.title}${l.from ? ` at ${l.from}` : ""}`;
}

export function announcementFor(a) {
  if (a.kind === "late") return `${lateFlashText(a.item)}.`;
  if (a.kind === "welcome") return `Welcome, ${a.item.text}.`;
  return a.item.text;
}
