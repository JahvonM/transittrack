import { accentHex } from "@/lib/accents";
export const MAPBOX_TOKEN =
  "pk.eyJ1IjoiZG9udGUxMjMiLCJhIjoiY210cDR4eGV5MDJvcjJ5b25nMGw4ZjlvdyJ9.f3EfmLY4lHy6IrtERYvD7A";

// Standard Mapbox Streets style — clear, high-contrast roads/labels and
// saturated land/water/park colors so the map reads well even before any
// vehicles are on it (the earlier ultra-light style washed out to near-blank).
export const MAPBOX_STYLE = "mapbox://styles/mapbox/streets-v12";
export const MAPBOX_STYLE_DARK = "mapbox://styles/mapbox/dark-v11";

// Grenada, with Carriacou and Petite Martinique: searches stay here and the
// maps open (and stay) over the islands.
export const GRENADA_CENTER = { lng: -61.7486, lat: 12.0561 }; // St. George's
export const GRENADA_BOUNDS = [[-62.05, 11.9], [-61.25, 12.65]]; // [west, south], [east, north]

// A place search in Grenada only: Grenada's own places first (country=gd and
// the islands' box), nearest to `near` (or St. George's) first.
export function placeSearchUrl(term, near = null) {
  const at = near && Number.isFinite(near.lng) && Number.isFinite(near.lat) ? near : GRENADA_CENTER;
  const params = new URLSearchParams({
    access_token: MAPBOX_TOKEN, limit: "8", language: "en", country: "gd",
    bbox: GRENADA_BOUNDS.flat().join(","), proximity: `${at.lng},${at.lat}`,
    types: "poi,address,neighborhood,locality,place,district",
  });
  return `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(String(term).trim())}.json?${params}`;
}

export const mapStyleFor = (isDark) => (isDark ? MAPBOX_STYLE_DARK : MAPBOX_STYLE);

// What the maps show, like Google Maps: road names and landmarks (churches,
// schools, shops, hotels, beaches, petrol stations), so a pickup spot can be
// found by what is next to it. Only the public bus/transit icons are hidden:
// the app draws its own buses and stops. Call it once the map has loaded.
export const hiddenMapLayer = (id = "") => id.includes("transit");
export function declutterStyle(map) {
  let style;
  try { style = map.getStyle(); } catch { return; }
  if (!style || !style.layers) return;
  style.layers.forEach((layer) => {
    const id = layer.id || "";
    if (hiddenMapLayer(id)) {
      try { map.setLayoutProperty(id, "visibility", "none"); } catch { /* some layers can't be toggled */ }
    }
    // Houses and other buildings show from a little further out.
    if (layer.type === "fill" && id.startsWith("building")) {
      try { map.setLayerZoomRange(id, 14, 24); } catch { /* not this style */ }
    }
  });
}
// The same for Mapbox's Standard style (the live 3D map).
export const standardBasemap = (isDark) => ({ lightPreset: isDark ? "night" : "day", showPointOfInterestLabels: true, showRoadLabels: true, showPlaceLabels: true, showTransitLabels: false });

// Route/stop/"you are here" accent drawn on the map. Pure lime on the dark
// basemap; the deeper olive-lime on the light streets basemap, where pure
// lime would vanish against pale roads.
// Follows the chosen colour theme; isDark is kept in the signature so callers
// re-read it whenever the theme (class or accent) changes.
export const mapAccentFor = (isDark) => accentHex(isDark);

// Thresholds (metres / km / kmh)
export const PROXIMITY_TRIGGER_M = 500;
export const ATTENDANCE_TRIGGER_M = 1500; // ~15 min walk / close proximity
export const SPEEDING_THRESHOLD_KMH = 100;
export const TRAIL_MAX = 60;
// How often a driver's position is sent to the server. Every send is several
// database calls, and Base44 limits the app's database calls, so 5 seconds
// per bus used up much of the allowance on its own. The driver's own map
// still moves with every GPS fix; only the upload is spaced out.
export const GPS_INTERVAL_MS = 15000;

// Normalise a phone number for wa.me (strip non-digits, ensure no leading +)
export function waNumber(phone) {
  if (!phone) return "";
  return String(phone).replace(/[^\d]/g, "");
}

// Build a wa.me click-to-chat link with a pre-filled message
export function waLink(phone, message) {
  const num = waNumber(phone);
  const text = encodeURIComponent(message || "");
  return num ? `https://wa.me/${num}${text ? `?text=${text}` : ""}` : `https://wa.me/?text=${text}`;
}

// What the driver sends management on WhatsApp after pressing SOS: who, which
// bus and where the bus last reported, and a request to call. It never guesses
// what went wrong or promises help that may not be on its way.
export function sosMessage({ driver = "", bus = "", lat, lng } = {}) {
  const name = String(driver || "").trim(), vehicle = String(bus || "").trim();
  const who = name && vehicle ? `${name} on ${vehicle}` : name || vehicle;
  const at = Number.isFinite(lat) && Number.isFinite(lng)
    ? ` Last known location: https://maps.google.com/?q=${lat.toFixed(5)},${lng.toFixed(5)}` : "";
  return `SOS${who ? ` from ${who}` : ""}: I need help now. Please call me.${at}`;
}