import { test, expect } from '@playwright/test';
import { mockFleet } from './helpers/fleetFixture.js';

// The fonts come with the app (src/fonts.css), not from Google Fonts: a page
// never waits on Google before it draws, and the phone app opens with no
// connection. Same fonts and names as before.
const SHOTS = process.env.TT_SHOT_DIR || '';
const loadedFonts = (page) => page.evaluate(async () => {
  await document.fonts.ready;
  return [...new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '')))].sort();
});

for (const [name, path, role, families] of [
  ['the public site', '/site', 'site', ['Archivo']],
  ['Admin', '/admin/overview', 'admin', ['Plus Jakarta Sans']],
  ['a passenger', '/staff', 'staff', ['Plus Jakarta Sans']],
]) {
  test(`${name}: its fonts load from the app, never from Google`, async ({ page }) => {
    const google = [];
    page.on('request', (r) => { if (/fonts\.(googleapis|gstatic)\.com/.test(r.url())) google.push(r.url()); });
    const fonts = [];
    page.on('response', (r) => { if (/\.woff2(\?|$)/.test(r.url())) fonts.push(new URL(r.url()).origin === new URL(page.url() || r.url()).origin); });
    if (role === 'site') {
      // The public website has no sign-in (as in website.spec.js).
      await page.route('**/api/**', (r) => (r.request().url().includes('/functions/v1/appSupport')
        ? r.fulfill({ json: { whatsapp_number: '14735550100' } })
        : r.fulfill({ json: { id: 'test-app', public_settings: { authentication_required: false } } })));
    } else await mockFleet(page, { role });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);
    await expect.poll(() => loadedFonts(page), { timeout: 15000 }).toEqual(expect.arrayContaining(families));
    expect(google).toEqual([]);
    expect(fonts.length).toBeGreaterThan(0);
    expect(fonts.every(Boolean)).toBe(true);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/fonts-${name.replace(/\W+/g, '-')}.png` });
  });
}
