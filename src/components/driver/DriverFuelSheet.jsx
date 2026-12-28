import React, { useEffect, useState } from "react";
import { Fuel, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/use-toast";

// A fill-up for the bus this tablet or phone is signed in to (driverSession
// log_fuel). It shows on the office TV's Fuel screen and the wall iPad.
const INPUT = "min-h-[3.25rem] w-full rounded-xl border border-input bg-background px-3 text-lg";

export default function DriverFuelSheet({ open, onOpenChange, invoke, vehicle }) {
  const { toast } = useToast();
  const [litres, setLitres] = useState("");
  const [cost, setCost] = useState("");
  const [odometer, setOdometer] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!open) { setLitres(""); setCost(""); setOdometer(""); } }, [open]);
  const ready = Number(litres) > 0;

  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      const r = await invoke("log_fuel", { litres: Number(litres), cost: cost === "" ? null : Number(cost), odometer: odometer === "" ? null : Number(odometer) });
      toast({ title: "Fuel logged", description: `${r?.fuel?.vehicle_name || vehicle?.name || "Your bus"}: ${r?.fuel?.litres ?? litres} L` });
      onOpenChange(false);
    } catch (e) {
      toast({ title: "Couldn't log the fuel", description: e?.message || "Try again.", variant: "destructive" });
    } finally { setBusy(false); }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-w-3xl mx-auto rounded-t-2xl max-h-[90dvh] overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2"><Fuel className="h-5 w-5 text-primary" aria-hidden="true" />Log fuel{vehicle?.name ? ` · ${vehicle.name}` : ""}</SheetTitle>
        </SheetHeader>
        <form className="space-y-4 py-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="fuel-litres">Litres</Label>
              <input id="fuel-litres" inputMode="decimal" type="number" min="0" max="1000" step="0.01" required value={litres} onChange={(e) => setLitres(e.target.value)} placeholder="45" className={INPUT} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="fuel-cost">Cost (XCD)</Label>
              <input id="fuel-cost" inputMode="decimal" type="number" min="0" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="330" className={INPUT} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="fuel-odometer">Odometer (km)</Label>
            <input id="fuel-odometer" inputMode="numeric" type="number" min="0" step="1" value={odometer} onChange={(e) => setOdometer(e.target.value)} placeholder="Reading on the dashboard" className={INPUT} />
            <p className="text-body-sm text-muted-foreground">Optional. It keeps the bus's mileage up to date for services.</p>
          </div>
          <Button type="submit" className="w-full min-h-[3.25rem] text-base" disabled={!ready || busy}>
            {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Fuel className="h-5 w-5" aria-hidden="true" />} Log fuel
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
