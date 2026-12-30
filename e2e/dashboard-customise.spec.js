import { withAdminBatch } from "./helpers/adminBatchMock.js";
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Admin → Overview → Customise: each office arranges its dashboard and sets its
// colour and picture; each admin can rearrange their own copy.
const SHOTS = process.env.TT_SHOT_DIR || '';
const shot = async (page, name, fullPage = false) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); };
const PICTURE = readFileSync(new URL('../public/images/boarding-coast.webp', import.meta.url));

async function admin(page, { operator = {}, mine = null } = {}) {
  const calls = [];
  const state = {
    operator: { id: 'op-b', name: 'Island Shuttles', logo_url: '', status: 'active', is_default: false, accent_color: '', banner_url: '', dashboard: null, ...operator },
    my_dashboard: mine,
    my_banner: '',
    upload: 'https://files.test/beach.webp',
  };
  await page.addInitScript(() => { localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: 'mock-authenticated-session', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: 'test-user' } })); });
  await page.route('https://api.mapbox.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route(/basemaps|cartocdn/, (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('https://files.test/**', (r) => r.fulfill({ status: 200, body: PICTURE, headers: { 'content-type': 'image/webp' } }));
  await page.route('**/api/**', withAdminBatch(async (route) => {
    const url = route.request().url();
    if (url.includes('/functions/v1/integrations')) return route.fulfill({ json: { file_url: state.upload } });
    let body = {};
    try { body = route.request().postDataJSON() || {}; } catch { /* a picture upload */ }
    if (url.includes('/functions/v1/operators')) {
      calls.push(body);
      if (body.action === 'current') return route.fulfill({ json: { operator: state.operator, main_admin: false, my_dashboard: state.my_dashboard, my_banner: state.my_banner, can_edit_look: true } });
      if (body.action === 'save_my_picture') { state.my_banner = body.banner_url; return route.fulfill({ json: { my_banner: body.banner_url } }); }
      if (body.action === 'save_my_dashboard') { state.my_dashboard = body.dashboard; return route.fulfill({ json: { my_dashboard: body.dashboard } }); }
      if (body.action === 'save_look') {
        for (const k of ['accent_color', 'app_theme', 'banner_url', 'dashboard', 'email_footer']) if (body[k] !== undefined) state.operator[k] = body[k];
        return route.fulfill({ json: { operator: state.operator } });
      }
    }
    if (url.includes('/functions/v1/staffSchedule')) return route.fulfill({ json: { date: '2026-12-14', buses: [
      { bus_id: 'b1', bus_name: 'St.George', company_id: 'a', runs: [{ id: 'to_work:04:45', direction: 'to_work', depart: 285, arrive: 330, shift_name: 'Early', riders: 12 }, { id: 'to_home:19:30', direction: 'to_home', depart: 1170, arrive: 1210, shift_name: 'Early', riders: 9 }] },
      { bus_id: 'b2', bus_name: 'Grenville', company_id: 'a', runs: [{ id: 'to_work:05:00', direction: 'to_work', depart: 300, arrive: 350, shift_name: 'Early', riders: 14 }] }] } });
    if (url.includes('/functions/v1/entityAccess')) {
      if (body.entity === 'User' && (body.id === 'me' || body.operation === 'get')) return route.fulfill({ json: { result: { id: 'admin', role: 'admin', email: 'admin@test.local', full_name: 'Ada Admin' } } });
      if (body.entity === 'Incident') return route.fulfill({ json: { result: [{ id: 'i1', type: 'emergency', vehicle_name: 'St.George', driver_name: 'Dana', details: 'SOS from the driver phone app.', occurred_at: new Date(Date.now() - 3600e3).toISOString() }] } });
      if (body.entity === 'Company') return route.fulfill({ json: { result: [{ id: 'a', name: 'Six Senses' }] } });
      return route.fulfill({ json: { result: [] } });
    }
    return route.fulfill({ json: [] });
  }));
  return { calls, state };
}

test.use({ viewport: { width: 1440, height: 900 } });

test('an admin rearranges the dashboard for themselves', async ({ page }) => {
  const { calls } = await admin(page);
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Customise' }).click();
  const dialog = page.getByRole('dialog', { name: 'Customise dashboard' });
  const items = dialog.getByRole('list', { name: 'Dashboard sections' }).getByRole('listitem');
  await expect(items.first()).toContainText('Live fleet map');
  // Add two extra sections and put "Today's staff runs" first.
  await dialog.getByRole('checkbox', { name: "Show Today's staff runs" }).check();
  await dialog.getByRole('checkbox', { name: 'Show SOS and problems' }).check();
  for (let i = 0; i < 6; i++) await dialog.getByRole('button', { name: "Move Today's staff runs up" }).click();
  await expect(items.first()).toContainText("Today's staff runs");
  await dialog.getByRole('checkbox', { name: 'Show Tablet health' }).uncheck();
  await page.waitForTimeout(500);
  await shot(page, 'dashboard-customise');
  await dialog.getByRole('button', { name: 'Save for me' }).click();
  await expect.poll(() => calls.find((c) => c.action === 'save_my_dashboard')?.dashboard?.sections?.[0]).toEqual({ id: 'runs', hidden: false, wide: false });
  await expect(dialog).toHaveCount(0);
  const board = page.locator('.tt-admin-board > [data-section]');
  await expect(board.first()).toHaveAttribute('data-section', 'runs');
  await expect(page.getByRole('region', { name: "Today's staff runs" })).toContainText('St.George');
  await expect(page.getByRole('region', { name: 'SOS and problems' })).toContainText('St.George · SOS');
  await expect(page.getByRole('region', { name: 'Tablet health' })).toHaveCount(0);
  await shot(page, 'dashboard-mine', true);
});

test("the office's colour and picture show on the dashboard", async ({ page }) => {
  const { calls, state } = await admin(page);
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Customise' }).click();
  const dialog = page.getByRole('dialog', { name: 'Customise dashboard' });
  await dialog.getByRole('radio', { name: 'Theme & picture' }).or(dialog.getByRole('button', { name: 'Theme & picture' })).first().click();
  await dialog.getByRole('radio', { name: 'Colour #2563eb' }).click();
  await expect(dialog.getByLabel('Colour preview')).toContainText('Light mode button');
  await page.route('**/storage/**', (r) => r.fulfill({ json: { file_url: 'https://files.test/beach.webp' } }));
  state.operator.banner_url = '';
  await shot(page, 'dashboard-look');
  await dialog.getByRole('button', { name: 'Save theme and colour' }).click();
  await expect.poll(() => calls.find((c) => c.action === 'save_look')).toMatchObject({ accent_color: '#2563eb', app_theme: '' });
  // The page now uses the office's colour.
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-accent'))).toBe('operator');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary').trim())).toMatch(/^221 /);
});

test("an office's picture, layout and colour, and an admin going back to the office layout", async ({ page }) => {
  const { calls } = await admin(page, {
    operator: { accent_color: '#1f8a70', banner_url: 'https://files.test/beach.webp', dashboard: { sections: [{ id: 'incidents' }, { id: 'runs' }, { id: 'map', wide: true }, { id: 'links' }], links: ['staff-schedule', 'trips', 'messaging'] } },
    mine: { sections: [{ id: 'map', wide: true }], links: [] },
  });
  await page.goto('/admin');
  await expect(page.locator('.tt-admin-board > [data-section]').first()).toHaveAttribute('data-section', 'map');
  await page.getByRole('button', { name: 'Customise' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Use the office layout' }).click();
  await expect.poll(() => calls.some((c) => c.action === 'save_my_dashboard' && c.dashboard === null)).toBe(true);
  await expect(page.locator('.tt-admin-board > [data-section]').first()).toHaveAttribute('data-section', 'incidents');
  await expect(page.locator('.tt-admin-hero-photo')).toHaveAttribute('src', 'https://files.test/beach.webp');
  await expect(page.getByRole('region', { name: 'Quick links' }).getByRole('button')).toHaveText(['Staff schedule', 'Jobs', 'Messaging']);
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute('data-accent'))).toBe('operator');
  await shot(page, 'dashboard-office', true);
});

test('a picture saved for me changes only my dashboard', async ({ page }) => {
  const { calls, state } = await admin(page, { operator: { banner_url: 'https://files.test/office.webp' } });
  state.upload = 'https://files.test/mine.webp';
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Customise' }).click();
  const dialog = page.getByRole('dialog', { name: 'Customise dashboard' });
  await dialog.getByRole('radio', { name: 'Theme & picture' }).or(dialog.getByRole('button', { name: 'Theme & picture' })).first().click();
  await expect(dialog.getByTestId('picture-who')).toHaveText('Everyone in Island Shuttles sees the current picture.');
  await dialog.getByLabel('Upload a dashboard picture').setInputFiles({ name: 'mine.webp', mimeType: 'image/webp', buffer: PICTURE });
  await expect(dialog.getByRole('img', { name: 'Your dashboard picture' })).toHaveAttribute('src', 'https://files.test/mine.webp');
  await dialog.getByRole('button', { name: 'Save picture for me' }).click();
  await expect.poll(() => calls.find((c) => c.action === 'save_my_picture')).toEqual({ action: 'save_my_picture', banner_url: 'https://files.test/mine.webp' });
  expect(calls.some((c) => c.action === 'save_look')).toBe(false);
  expect(state.operator.banner_url).toBe('https://files.test/office.webp');
  await expect(page.locator('.tt-admin-hero-photo')).toHaveAttribute('src', 'https://files.test/mine.webp');
  // Back to the office picture.
  await page.getByRole('button', { name: 'Customise' }).click();
  await dialog.getByRole('radio', { name: 'Theme & picture' }).or(dialog.getByRole('button', { name: 'Theme & picture' })).first().click();
  await expect(dialog.getByTestId('picture-who')).toHaveText('Only you see your current picture.');
  await dialog.getByRole('button', { name: 'Use the office picture' }).click();
  await expect(page.locator('.tt-admin-hero-photo')).toHaveAttribute('src', 'https://files.test/office.webp');
});

test("an office adds a line under its emails", async ({ page }) => {
  const { calls } = await admin(page);
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Customise' }).click();
  const dialog = page.getByRole('dialog', { name: 'Customise dashboard' });
  await dialog.getByRole('radio', { name: 'Theme & picture' }).or(dialog.getByRole('button', { name: 'Theme & picture' })).first().click();
  const save = dialog.getByRole('button', { name: 'Save footer' });
  await expect(save).toBeDisabled();
  await dialog.getByLabel('Email footer line').fill('Office: 473 444 0000');
  await save.click();
  await expect.poll(() => calls.find((c) => c.action === 'save_look' && c.email_footer !== undefined)).toMatchObject({ email_footer: 'Office: 473 444 0000' });
});
