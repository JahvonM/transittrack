// Screens for the how-to videos (docs/help-videos.md). Each shot saves a JPEG
// of the screen and, beside it, where the controls to point at are (CSS
// pixels of the viewport), for the video's highlight boxes.
import fs from "node:fs";

export const OUT = process.env.HELP_SHOTS || "help-shots";

export async function shot(page, video, step, focus = [], { settle = 600 } = {}) {
  await page.waitForTimeout(settle);
  const dir = `${OUT}/${video}`;
  fs.mkdirSync(dir, { recursive: true });
  const boxes = [];
  for (const target of [].concat(focus)) {
    try {
      const b = await target.first().boundingBox({ timeout: 3000 });
      if (b) boxes.push([b.x, b.y, b.width, b.height].map(Math.round));
    } catch { /* not on screen: no box */ }
  }
  await page.screenshot({ path: `${dir}/${step}.jpg`, type: "jpeg", quality: 92 });
  fs.writeFileSync(`${dir}/${step}.json`, JSON.stringify({ viewport: page.viewportSize(), boxes }));
}

// Scrolls a control to the middle of the screen, clear of sticky bars.
export async function center(target) {
  await target.first().evaluate((el) => el.scrollIntoView({ block: "center" })).catch(() => {});
}

// The test fixtures block map tiles; the videos show real maps. Registered
// after the fixture's routes, so these win.
export async function realMaps(page) {
  await page.route(/tile\.openstreetmap|basemaps\.cartocdn|arcgisonline|tiles\./, (r) => r.continue());
}

// Mapbox: real map tiles and styles, made-up driving and walking directions.
export async function mapbox(page, { driveSecs = 720, coords = [[-61.758, 12.022], [-61.77, 12.01]] } = {}) {
  await page.route("https://api.mapbox.com/**", (r) => {
    const url = r.request().url();
    if (url.includes("/directions/")) return r.fulfill({ json: { routes: [{ duration: driveSecs, distance: driveSecs * 8, geometry: { coordinates: coords }, legs: [{ duration: driveSecs, distance: driveSecs * 8, steps: [] }] }], waypoints: coords.map((location) => ({ location })) } });
    if (url.includes("/geocoding/")) return r.fulfill({ json: { features: [{ place_name: "Grand Anse, Grenada" }] } });
    return r.continue();
  });
}
