import React, { useState } from "react";
import { CheckCircle2, Loader2, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { playBoardingChirp, soundBoardingSupported, soundPayload, soundTrialOn } from "@/lib/soundBoarding";

// Sound boarding (trial), next to the Bluetooth backup. Shows only on phones
// that opened a ?soundtrial=on link, and only on buses whose validator has the
// trial switched on will anything hear it.
export default function SoundBoardButton({ qrToken }) {
  const [state, setState] = useState({ kind: "idle" });
  const [trial] = useState(() => soundTrialOn());
  if (!trial || !qrToken || !soundPayload(qrToken)) return null;
  const supported = soundBoardingSupported();
  const send = async (audible = false) => {
    setState({ kind: "sending", audible });
    try {
      await playBoardingChirp(qrToken, { audible });
      setState({ kind: "sent" });
    } catch (e) {
      setState({ kind: "error", message: e?.message || "The sound didn't play. Show your QR instead." });
    }
  };
  return (
    <div className="space-y-2 rounded-lg border p-3 text-left">
      <p className="flex items-center gap-2 text-sm font-medium"><Volume2 className="h-4 w-4 text-primary" aria-hidden="true" /> Trial: board with sound</p>
      {supported ? (
        <>
          <p className="text-xs text-muted-foreground">Turn your volume up. Hold the bottom of your phone close to the bus validator, then tap the button. It plays a short high-pitched sound for about a second.</p>
          <Button variant="outline" className="h-12 w-full text-base" disabled={state.kind === "sending"} onClick={() => send(false)}>
            {state.kind === "sending" && !state.audible ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Volume2 className="mr-2 h-4 w-4" />}
            {state.kind === "sending" && !state.audible ? "Playing…" : "Board with sound"}
          </Button>
          <Button variant="ghost" className="h-11 w-full" disabled={state.kind === "sending"} onClick={() => send(true)}>
            {state.kind === "sending" && state.audible ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Volume2 className="mr-2 h-4 w-4" />}
            {state.kind === "sending" && state.audible ? "Playing…" : "Try the audible sound"}
          </Button>
          <p className="text-xs text-muted-foreground">The audible sound is a louder, lower beep that more validators can hear.</p>
          {state.kind === "sent" && (
            <p role="status" className="flex items-start gap-2 rounded-lg bg-success/10 p-2 text-sm">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              <span>Sound sent. Your name shows on the validator if it heard you: tap Boarding or Exiting there. If not, try again a little closer.</span>
            </p>
          )}
          {state.kind === "error" && <p role="alert" className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive">{state.message}</p>}
        </>
      ) : (
        <p className="text-xs text-muted-foreground">This phone's browser can't play sound boarding. Show your QR instead.</p>
      )}
    </div>
  );
}
