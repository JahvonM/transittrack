import { useRef, useState } from "react";
import { appFromSpeech } from "@/lib/tvCatalogue";
import { haptics } from "@/lib/haptics";
import { describeTvAction, parseTvCommand } from "@/lib/tvVoice";

// The remote's mic: Safari turns speech into text, the words pick one action
// ("show the pickups", "next screen", "open YouTube"). Shared by the admin
// remote and the wall iPad's remote. `run` carries the action out.
function useSpeakRemote({ d, run, off, labels, hasCameras, hasTimetable, toast }) {
  const [listening, setListening] = useState(false);
  const rec = useRef(null);
  const listen = () => {
    if (listening) { rec.current?.stop(); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    const r = new SR();
    r.lang = navigator.language || "en-US";
    r.interimResults = false;
    r.maxAlternatives = 3;
    r.onresult = (ev) => {
      const heard = [...(ev.results?.[0] || [])].map((x) => x.transcript);
      // "Open YouTube" / "play Spotify": an app on the TV, before anything else.
      const app = heard.map((h) => appFromSpeech(h, d.tv_apps || [])).find(Boolean);
      const action = app ? { type: "app", app } : heard.map((h) => parseTvCommand(h, { hasCameras, hasTimetable })).find(Boolean);
      if (!action) { toast({ title: "Didn't catch that", description: `Heard "${heard[0] || ""}". Try "show the pickups" or "next screen".` }); return; }
      if (off && !["blank", "message"].includes(action.type)) { toast({ title: "The screen is off", description: 'Say "turn the screen on" first.' }); return; }
      toast({ title: action.type === "app" ? `Opening ${action.app.label}` : describeTvAction(action, labels), description: `Heard "${heard[0]}"` });
      run(action);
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
  return { listening, listen };
}

// Wraps the hook so a caller that returns early can still use it: it renders
// whatever `children({ listening, listen })` returns.
export function SpeakRemote({ children, ...props }) {
  return children(useSpeakRemote(props));
}
