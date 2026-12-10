import { useEffect } from "react";
import { screensReady } from "@/lib/screenUpdates";

// Phone app only (passenger-app/): once the first screen has drawn, tells the
// screen updater these screens work, then looks for newer ones in the
// background (src/lib/screenUpdates.js). Screens that crash before drawing
// never get here, so the updater reopens the ones before. Shows nothing.
export default function PhoneScreensReady() {
  useEffect(() => { screensReady(); }, []);
  return null;
}
