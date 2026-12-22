// Notes and to-do for the office TV, edited on the iPad. Pure helpers.

export const NOTE_MAX = 300;

// What was said into the microphone, turned into an item. "Add milk to my
// list" and "add milk" are to-dos; "note that the depot closes at 5" or
// "remember to call Sam" are notes. Anything else goes where the screen is
// open (fallback).
export function parseSpoken(raw, fallback = "todo") {
  let t = String(raw || "").replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "");
  let kind = fallback;
  const note = /^(?:make a note(?: that| to)?|note(?: that| to)?|remember(?: that| to)?|write down)\s+/i;
  if (note.test(t)) { kind = "note"; t = t.replace(note, ""); }
  else {
    const m = t.match(/^(?:add|put)\s+(.+?)\s+(?:to|on|onto)\s+(?:my |the |our )?(?:to[- ]?do(?: list)?|list|tasks?)$/i);
    if (m) { kind = "todo"; t = m[1]; }
    else t = t.replace(/^(?:add|remind me to|to do)\s+/i, "");
  }
  t = t.trim().slice(0, NOTE_MAX);
  if (t) t = t[0].toUpperCase() + t.slice(1);
  return { kind, text: t };
}

// Open items first, newest first within each group; ticked items last.
export function orderTodos(items = []) {
  const t = (n) => Date.parse(n.created_date || "") || 0;
  return [...items].sort((a, b) => Number(a.done) - Number(b.done) || t(b) - t(a));
}

export const speechSupported = () => typeof window !== "undefined" && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
