import { describe, it, expect } from "vitest";
import { GRENADA_BOUNDS, GRENADA_CENTER, hiddenMapLayer, placeSearchUrl, standardBasemap } from "../mapbox.js";

describe("maps are for Grenada", () => {
  it("a place search looks only in Grenada, nearest St. George's unless told otherwise", () => {
    const url = new URL(placeSearchUrl("Grand Anse"));
    expect(url.pathname).toBe("/geocoding/v5/mapbox.places/Grand%20Anse.json");
    expect(url.searchParams.get("country")).toBe("gd");
    expect(url.searchParams.get("bbox")).toBe(GRENADA_BOUNDS.flat().join(","));
    expect(url.searchParams.get("proximity")).toBe(`${GRENADA_CENTER.lng},${GRENADA_CENTER.lat}`);
    expect(url.searchParams.get("types")).toContain("poi");
  });
  it("a search near a pin looks near the pin", () => {
    const url = new URL(placeSearchUrl("church", { lat: 12.48, lng: -61.45 }));
    expect(url.searchParams.get("proximity")).toBe("-61.45,12.48");
    expect(url.searchParams.get("country")).toBe("gd");
  });
  it("the box takes in Grenada, Carriacou and Petite Martinique", () => {
    const [[w, s], [e, n]] = GRENADA_BOUNDS;
    for (const [lng, lat] of [[-61.75, 12.05], [-61.45, 12.48], [-61.38, 12.53], [-61.62, 12.22]]) {
      expect(lng > w && lng < e && lat > s && lat < n).toBe(true);
    }
  });
  it("road names and landmarks stay on; only public transit icons are hidden", () => {
    expect(hiddenMapLayer("poi-label")).toBe(false);
    expect(hiddenMapLayer("road-label")).toBe(false);
    expect(hiddenMapLayer("transit-label")).toBe(true);
    expect(standardBasemap(false)).toMatchObject({ lightPreset: "day", showPointOfInterestLabels: true, showRoadLabels: true, showTransitLabels: false });
    expect(standardBasemap(true).lightPreset).toBe("night");
  });
});
