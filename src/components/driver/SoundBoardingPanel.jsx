import { useEffect, useState } from "react";
import { Volume2 } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/tablet/settingsKit";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { soundBoardingState, enableSoundBoarding, onSoundBoardingState, retrySoundBoarding, setSoundBoardingSource,
  onSoundBoardingLevel, levelPercent, MICROPHONES } from "@/lib/nativeSoundBoarding";

// One hearing bar; it holds the loudest reading for a moment so a 1-second chirp is easy to see.
function Meter({ label, db, peak }) {
  return <div className="space-y-1">
    <div className="flex justify-between text-xs"><span>{label}</span><span className="tabular-nums text-muted-foreground">{db > -100 ? `${db} dB` : "silent"}</span></div>
    <div className="relative h-3 overflow-hidden rounded-full bg-muted" role="meter" aria-label={label} aria-valuemin={-100} aria-valuemax={0} aria-valuenow={db}>
      <div className="h-full rounded-full bg-primary transition-[width] duration-150" style={{ width: `${levelPercent(db)}%` }} />
      <div className="absolute top-0 h-full w-0.5 bg-foreground/70" style={{ left: `${levelPercent(peak)}%` }} />
    </div>
  </div>;
}

function Hearing() {
  const [level, setLevel] = useState({ all: -100, high: -100, peakAll: -100, peakHigh: -100, at: 0 });
  useEffect(() => onSoundBoardingLevel(({ all, high }) => setLevel(old => {
    const fresh = Date.now() - old.at < 3000;
    return { all, high, at: Date.now(),
      peakAll: fresh ? Math.max(old.peakAll, all) : all, peakHigh: fresh ? Math.max(old.peakHigh, high) : high };
  })), []);
  return <div className="space-y-2 rounded-lg border p-3">
    <Meter label="All sound" db={level.all} peak={level.peakAll} />
    <Meter label="High-pitched sound (the chirp)" db={level.high} peak={level.peakHigh} />
    <p className="text-xs text-muted-foreground">Play the beep from a passenger's phone next to this one: the "All sound" bar should jump. If the bar moves but no name comes up, try another microphone below.</p>
  </div>;
}

// Boarding settings: sound boarding on this device, with hearing bars and a
// microphone choice for troubleshooting.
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
    <CardHeader><CardTitle className="text-base flex items-center gap-2"><Volume2 className="h-5 w-5" aria-hidden="true" /> Sound boarding</CardTitle></CardHeader>
    <CardContent className="space-y-3">
      <div className="flex items-center gap-3">
        <p className="text-sm flex-1">Passengers can board by playing a short beep from their phone, next to this one.</p>
        <Switch aria-label="Use sound boarding" checked={!!state.enabled} disabled={busy} onCheckedChange={enabled => run(() => enableSoundBoarding(enabled))} />
      </div>
      <p role="status" className="text-sm">{state.status || "Off"}</p>
      <p className="text-xs text-muted-foreground">Android asks for the microphone. It listens only while this boarding screen is open; sound is decoded on the device and never recorded or sent.</p>
      <p className="text-xs text-muted-foreground">A heard code is checked like a QR code, then needs Boarding or Exiting. It's recorded as Sound.</p>
      {state.enabled && state.listening && <Hearing />}
      {state.enabled && <div className="space-y-2">
        <p className="text-sm font-medium">Microphone</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Microphone">
          {MICROPHONES.filter(m => !m.needsSupport || state.unprocessedSupported).map(m => (
            <Button key={m.id} type="button" size="sm" role="radio" aria-checked={(state.source || "auto") === m.id}
              variant={(state.source || "auto") === m.id ? "default" : "outline"} disabled={busy}
              onClick={() => run(() => setSoundBoardingSource(m.id))}>{m.label}</Button>
          ))}
        </div>
      </div>}
      {state.enabled && <Button className="w-full" variant="outline" disabled={busy} onClick={() => run(retrySoundBoarding)}>Restart listening</Button>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </CardContent>
  </Card>;
}
