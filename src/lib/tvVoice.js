// What someone said to the iPad TV remote's mic, turned into one remote action:
//   { type: "layout", layout }      like tapping a tile ("show the cameras")
//   { type: "command", command }    next, previous, refresh, front, home
//   { type: "blank", blanked }      screen off / on
//   { type: "message", text }       "message: bus 4 is late", big on the TV
// or null when it isn't understood. Plain word matching, nothing sent anywhere
// but the action itself (the browser does the speech-to-text).

const LAYOUT_WORDS = [
  ["cameras", /\b(camera|cameras|cams?|back cam(?:era)?s?|video)\b/],
  ["todo", /\b(to[- ]?do|todos|tasks?|checklist|list)\b/],
  ["notes", /\b(notes?|messages? board)\b/],
  ["calendar", /\b(calendar|jobs|today'?s jobs|schedule|agenda)\b/],
  ["bookings", /\b(bookings?|requests?|reservations?)\b/],
  ["staff", /\b(staff|workers?|team|who works|on shift)\b/],
  ["drivers", /\b(drivers?|driver board)\b/],
  ["briefing", /\b(briefing|morning|day at a glance)\b/],
  ["checkins", /\b(check ?-?ins?|who'?s in|who is in|drivers? in)\b/],
  ["week", /\b(week|this week|next 7 days)\b/],
  ["scoreboard", /\b(score ?board|scores?|this month|leader ?board)\b/],
  ["notices", /\b(notices?|birthdays?|holidays?)\b/],
  ["expiry", /\b(due soon|expir\w*|licen[cs]es?|documents?)\b/],
  ["timeoff", /\b(time ?off|days? off|who'?s off|who is off|off today|swaps?|shift swaps?)\b/],
  ["fuel", /\b(fuel|gas|diesel|mileage)\b/],
  ["stock", /\b(stock|low stock|parts|spares|workshop stock|running low)\b/],
  ["pickups", /\b(pick ?ups?|coming up|what'?s next|upcoming)\b/],
  ["clock", /\b(clock|time)\b/],
  ["report", /\b(report|day report|summary|today so far)\b/],
  ["dispatch", /\b(dispatch)\b/],
  ["maintenance", /\b(maintenance|repairs?|faults?|service|mechanics?)\b/],
  ["fleet", /\b(fleet|map|buses|bus map|live map|where are the buses)\b/],
  ["auto", /\b(auto|automatic|timetable|follow the timetable)\b/],
];

export function parseTvCommand(raw, { hasCameras = true, hasTimetable = true } = {}) {
  const t = String(raw || "").toLowerCase().replace(/[.!?,]+/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  // A message first: its words may say "off" or "next" without meaning them.
  const said = String(raw || "").replace(/\s+/g, " ").trim();
  const m = said.match(/^(?:show (?:a |the )?message|put up (?:a )?message|send (?:a )?message|message|announce(?:ment)?|tell everyone)(?: that| saying)?[\s:,-]+(.+)$/i);
  if (m && m[1].trim()) return { type: "message", text: m[1].trim().replace(/[.]+$/, "").slice(0, 160) };
  if (/\b(turn (?:it |the tv |the screen |tv |screen )?off|screen off|blank|go dark|hide (?:it|everything))\b/.test(t)) return { type: "blank", blanked: true };
  if (/\b(turn (?:it |the tv |the screen |tv |screen )?(?:back )?on|screen on|wake up|unblank)\b/.test(t)) return { type: "blank", blanked: false };
  if (/\b(refresh|reload|restart the page)\b/.test(t)) return { type: "command", command: "refresh" };
  if (/\b(go home|go to (?:the )?home(?: screen)?|home screen|tv home|leave the app|exit the app)\b/.test(t)) return { type: "command", command: "home" };
  if (/\b(bring (?:it |the app )?(?:back|up|to the front)|open (?:the )?(?:app|mcsween)|show on (?:the )?tv|come back)\b/.test(t)) return { type: "command", command: "front" };
  if (/\b(next|forward|skip)\b/.test(t)) return { type: "command", command: "next" };
  if (/\b(back|previous|go back|last one|before)\b/.test(t)) return { type: "command", command: "previous" };
  for (const [layout, re] of LAYOUT_WORDS) {
    if (!re.test(t)) continue;
    if (layout === "cameras" && !hasCameras) return null;
    if (layout === "auto" && !hasTimetable) return null;
    return { type: "layout", layout };
  }
  return null;
}

// What the remote says back, in plain words.
export function describeTvAction(a, labels = {}) {
  if (!a) return "";
  if (a.type === "layout") return a.layout === "auto" ? "Following the timetable" : `Showing ${labels[a.layout] || a.layout}`;
  if (a.type === "blank") return a.blanked ? "Screen turned off" : "Screen turned back on";
  if (a.type === "message") return "Message on the TV";
  return { next: "Next screen", previous: "Previous screen", refresh: "Refreshing the TV", front: "Bringing the app to the front", home: "Going to the TV's home screen" }[a.command] || "";
}
