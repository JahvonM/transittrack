import { useEffect, useState } from "react";
import { Volume2 } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/tablet/settingsKit";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { soundBoardingState, enableSoundBoarding, onSoundBoardingState, retrySoundBoarding } from "@/lib/nativeSoundBoarding";

// Boarding settings: the sound boarding trial on this device.
export default function SoundBoardingPanel() {
  const [state, setState] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    let stopped = false;
    const stop = onSoundBoardingState(value => { if (!stopped) setState(value); });
    void soundBoardingState().then(value => { if (!stopped) setState(value); });
    return () => { stopped = true; stop(); };
  }, []);
  if (!state?.available) return null;
  const run = async action => {
    setBusy(true); setError("");
    try { const next = await action(); if (next?.available) setState(next); }
    catch (e) { setError(e?.message || "Sound boarding could not start. Use NFC, QR or Bluetooth."); }
    finally { setBusy(false); }
  };
  return <Card>
    <CardHeader><CardTitle className="text-base flex items-center gap-2"><Volume2 className="h-5 w-5" aria-hidden="true" /> Sound boarding (trial)</CardTitle></CardHeader>
    <CardContent className="space-y-3">
      <div className="flex items-center gap-3">
        <p className="text-sm flex-1">Let passengers send their boarding QR code from their phone's speaker.</p>
        <Switch aria-label="Use sound boarding" checked={!!state.enabled} disabled={busy} onCheckedChange={enabled => run(() => enableSoundBoarding(enabled))} />
      </div>
      <p role="status" className="text-sm">{state.status || "Off"}</p>
      <p className="text-xs text-muted-foreground">Android asks for the microphone. It listens only while this boarding screen is open; sound is decoded on the device and never recorded or sent.</p>
      <p className="text-xs text-muted-foreground">A heard code still needs verification and Boarding or Exiting confirmation. It's recorded as Bluetooth boarding during the trial.</p>
      {state.enabled && <Button className="w-full" variant="outline" disabled={busy} onClick={() => run(retrySoundBoarding)}>Restart listening</Button>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </CardContent>
  </Card>;
}
