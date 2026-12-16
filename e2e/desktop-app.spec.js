import { test, expect } from '@playwright/test';
import { mockFleet } from './helpers/fleetFixture.js';

// Admin → Operations → Desktop app: download McSween Transport Desktop for
// Windows from inside TransitTrack; inside the desktop app, open its Updates.
const SHOTS = process.env.TT_SHOT_DIR || '';
const v = '0.2.9';
// The website's copy of the releases (cloudflare/worker.js), linked through the website.
const SITE = 'http://localhost:4173';
const url = `${SITE}/native-releases/desktop-v${v}/TransitTrack-Desktop-Setup-${v}.exe`;
const releases = [
  { tag_name: 'kiosk-build-15', draft: false, prerelease: true, assets: [] },
  { tag_name: `desktop-v${v}`, draft: false, prerelease: false, published_at: '2026-12-03T10:00:00Z',
    assets: [{ name: `TransitTrack-Desktop-Setup-${v}.exe`, state: 'uploaded', size: 116391936, digest: `sha256:${'b'.repeat(64)}`, browser_download_url: url }] },
  { tag_name: 'desktop-v0.2.3', draft: false, prerelease: false, assets: [{ name: 'TransitTrack-Desktop-Setup-0.2.3.exe', state: 'uploaded', size: 116039165, browser_download_url: `${SITE}/native-releases/desktop-v0.2.3/TransitTrack-Desktop-Setup-0.2.3.exe` }] },
];
async function open(page, { list = (r) => r.fulfill({ json: releases }), desktop = null } = {}) {
  await mockFleet(page, { role: 'admin' });
  await page.route('**/native-releases/desktop-releases.json', list);
  // Nothing on this page goes to GitHub itself any more.
  await page.route('https://api.github.com/**', (r) => r.fulfill({ status: 500, body: 'GitHub must not be asked' }));
  if (desktop) await page.addInitScript((installed) => {
    window.updatesCalls = [];
    window.transittrackDesktop = { openSetup: async () => ({ ok: true }), updates: { info: async () => ({ current: installed, status: 'idle', latest: null }), open: async () => { window.updatesCalls.push('open'); return { ok: true }; } } };
  }, desktop);
  await page.goto('/admin/desktop-app');
}

test('Admin → Desktop app downloads the newest Windows installer from inside TransitTrack', async ({ page }) => {
  await open(page);
  const nav = page.getByRole('navigation', { name: 'Admin' });
  // Its Operations group opens by itself on this page.
  await expect(nav.getByRole('button', { name: 'Operations', exact: true })).toHaveAttribute('aria-expanded', 'true');
  await expect(nav.getByRole('button', { name: 'Desktop app', exact: true })).toHaveAttribute('aria-current', 'page');
  const panel = page.getByRole('region', { name: 'Download for Windows' });
  await expect(panel.getByText(v, { exact: true })).toBeVisible();
  await expect(panel.getByText('111 MB')).toBeVisible();
  const link = panel.getByRole('link', { name: 'Download for Windows' });
  await expect(link).toHaveAttribute('href', url);
  await expect(link).toHaveAttribute('download', `TransitTrack-Desktop-Setup-${v}.exe`);
  await expect(panel.getByText(`${'b'.repeat(64)}`)).toBeVisible();
  await expect(panel.getByText(/More info → Run anyway/)).toBeVisible();
  // Not in the desktop app: nothing about this PC.
  await expect(page.getByRole('region', { name: 'This PC' })).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/desktop-app-page.png`, fullPage: true });
});

test('inside the desktop app it shows the installed version and opens Updates', async ({ page }) => {
  await open(page, { desktop: '0.2.8' });
  const pc = page.getByRole('region', { name: 'This PC' });
  await expect(pc).toContainText('McSween Transport Desktop 0.2.8 is installed here.');
  await expect(pc.getByRole('status')).toHaveText(`Version ${v} is available. Open Updates to download and install it here.`);
  await pc.getByRole('button', { name: 'Open updates' }).click();
  await page.getByRole('button', { name: 'Update this PC instead' }).click();
  expect(await page.evaluate(() => window.updatesCalls)).toEqual(['open', 'open']);
});

test("when the download service is busy it says so and can try again", async ({ page }) => {
  let busy = true;
  await open(page, { list: (r) => (busy ? r.fulfill({ status: 503, json: { error: 'busy' } }) : r.fulfill({ json: releases })) });
  const panel = page.getByRole('region', { name: 'Download for Windows' });
  await expect(panel.getByRole('status')).toHaveText(/Couldn't check for the newest version: the download service is busy right now\./);
  await expect(panel.getByRole('link', { name: 'All releases on GitHub' })).toHaveAttribute('href', 'https://github.com/JahvonM/transittrack/releases');
  busy = false;
  await panel.getByRole('button', { name: 'Try again' }).click();
  await expect(panel.getByRole('link', { name: 'Download for Windows' })).toHaveAttribute('href', url);
});
