import React, { useState } from "react";
import { CheckCircle2, Loader2, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { playBoardingChirp, soundBoardingSupported, soundPayload } from "@/lib/soundBoarding";

// Sound boarding, next to the Bluetooth backup: the phone plays its boarding
// code as a short beep that the bus's boarding phone hears (tablet app 2.4,
// build 15 and later). Useful for phones without NFC, or when the QR won't scan.
export default function SoundBoardButton({ qrToken }) {
  const [state, setState] = useState({ kind: "idle" });
  if (!qrToken || !soundPayload(qrToken)) return null;
  const supported = soundBoardingSupported();
  const send = async () => {
    setState({ kind: "sending" });
    try {
      await playBoardingChirp(qrToken);
      setState({ kind: "sent" });
    } catch (e) {
      setState({ kind: "error", message: e?.message || "The sound didn't play. Show your QR instead." });
    }
  };
  return (
    <div className="space-y-2 rounded-lg border p-3 text-left">
      <p className="flex items-center gap-2 text-sm font-medium"><Volume2 className="h-4 w-4 text-primary" aria-hidden="true" /> Board with sound</p>
      {supported ? (
        <>
          <p className="text-xs text-muted-foreground">Turn your volume up and hold your phone close to the bus's boarding phone, then tap. It plays a short beep.</p>
          <Button variant="outline" className="h-12 w-full text-base" disabled={state.kind === "sending"} onClick={send}>
            {state.kind === "sending" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Volume2 className="mr-2 h-4 w-4" />}
            {state.kind === "sending" ? "Playing…" : "Board with sound"}
          </Button>
          {state.kind === "sent" && (
            <p role="status" className="flex items-start gap-2 rounded-lg bg-success/10 p-2 text-sm">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              <span>Sound sent. Your name shows on the boarding phone if it heard you: tap Boarding or Exiting there. If not, try again a little closer.</span>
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
