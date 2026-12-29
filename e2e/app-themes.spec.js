import { withAdminBatch } from "./helpers/adminBatchMock.js";
import { test, expect } from '@playwright/test';

// Whole-app themes (src/lib/appThemes.js, docs/operators.md): a transport
// operator picks Sea, Midnight, Daylight or Sand for all its people, with its
// colour on top. While it is set it beats their own Light/Dark and colour;
// unset, their own come back. Sign-in stays McSween Transport's.
const SHOTS = process.env.TT_SHOT_DIR || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

const TOKEN = JSON.stringify({ access_token: 'mock-authenticated-session', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: 'theme-user', email: 'person@test.invalid' } });

async function signedIn(page, { role = 'admin', operator = {}, mainAdmin = false, storage = {}, slowOperator = 0 } = {}) {
  const calls = [];
  const state = {
    operator: { id: 'op-b', name: 'Island Shuttles', logo_url: '', status: 'active', is_default: false, accent_color: '', app_theme: '', banner_url: '', dashboard: null, ...operator },
  };
  await page.addInitScript(({ token, storage }) => {
    localStorage.setItem('sb-localhost-auth-token', token);
    localStorage.setItem('tt-map-engine', 'basic');
    // Only the first time: a reload keeps what the app saved.
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v);
    }
  }, { token: TOKEN, storage });
  await page.route('https://api.mapbox.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route(/basemaps|cartocdn/, (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/api/**', withAdminBatch(async (route) => {
    const url = route.request().url();
    let body = {};
    try { body = route.request().postDataJSON() || {}; } catch { /* not JSON */ }
    if (url.includes('/functions/v1/operators')) {
      calls.push(body);
      if (body.action === 'current') {
        if (slowOperator) await new Promise((r) => setTimeout(r, slowOperator));
        return route.fulfill({ json: { operator: state.operator, main_admin: mainAdmin, my_dashboard: null, my_banner: '', can_edit_look: role === 'admin', ...(mainAdmin ? { viewing: '', home: 'op-mcsween', operators: [state.operator] } : {}) } });
      }
      if (body.action === 'save_look') {
        for (const k of ['accent_color', 'app_theme', 'banner_url', 'dashboard']) if (body[k] !== undefined) state.operator[k] = body[k];
        return route.fulfill({ json: { operator: state.operator } });
      }
      if (body.action === 'list') return route.fulfill({ json: { viewing: '', home: 'op-mcsween', operators: [{ id: 'op-mcsween', name: 'McSween Transport', slug: 'mcsween', status: 'active', is_default: true, accent_color: '', app_theme: '', admins: 1, companies: 1, buses: 1 }] } });
      if (body.action === 'code_status') return route.fulfill({ json: { set: true } });
      if (body.action === 'create') return route.fulfill({ json: { operator: { id: 'op-new', name: body.name, status: 'active' } } });
      return route.fulfill({ json: { ok: true } });
    }
    if (url.includes('/functions/v1/entityAccess')) {
      if (body.entity === 'User' && (body.id === 'me' || body.operation === 'get')) return route.fulfill({ json: { result: { id: 'theme-user', role, email: 'person@test.invalid', full_name: 'Pat Person', ...(mainAdmin ? { platform_owner: true } : {}) } } });
      return route.fulfill({ json: { result: [] } });
    }
    if (url.includes('/functions/')) return route.fulfill({ json: {} });
    return route.fulfill({ json: [] });
  }));
  return { calls, state };
}

const html = (page) => page.evaluate(() => ({
  theme: document.documentElement.getAttribute('data-app-theme'),
  mode: document.documentElement.classList.contains('light') ? 'light' : document.documentElement.classList.contains('dark') ? 'dark' : '',
  accent: document.documentElement.getAttribute('data-accent'),
  background: getComputedStyle(document.documentElement).getPropertyValue('--background').trim(),
  primary: getComputedStyle(document.documentElement).getPropertyValue('--primary').trim(),
  px: getComputedStyle(document.documentElement).getPropertyValue('--px-page').trim(),
}));

test.use({ viewport: { width: 1440, height: 900 } });

test("the operator's Sand theme is the admin console's, with the terracotta highlight when it has no colour", async ({ page }) => {
  await signedIn(page, { operator: { app_theme: 'sand' } });
  await page.goto('/admin');
  await expect(page.getByRole('region', { name: 'Today' })).toBeVisible();
  await expect.poll(async () => (await html(page)).theme).toBe('sand');
  expect(await html(page)).toMatchObject({ mode: 'light', accent: null, background: '39 45% 92%', primary: '22 50% 28%' });
  // The page itself is sand, and the menu a warm dark brown.
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(244, 237, 225)');
  await shot(page, 'theme-sand-admin');
});

test('with its own colour the theme keeps it, even over a colour the person picked', async ({ page }) => {
  await signedIn(page, { operator: { app_theme: 'midnight', accent_color: '#dc2626' }, storage: { 'tt-theme-v2': 'light', 'tt-accent': 'rose' } });
  await page.goto('/admin');
  await expect.poll(async () => (await html(page)).theme).toBe('midnight');
  await expect.poll(async () => (await html(page)).accent).toBe('operator');
  expect(await html(page)).toMatchObject({ mode: 'dark', background: '220 13% 4%' });
  expect((await html(page)).primary).toMatch(/^0 /);
  // Their own choices are kept for when the theme goes.
  expect(await page.evaluate(() => [localStorage.getItem('tt-theme-v2'), localStorage.getItem('tt-accent')])).toEqual(['light', 'rose']);
});

test("with no theme, each person's own mode and colour stay", async ({ page }) => {
  await signedIn(page, { storage: { 'tt-theme-v2': 'light', 'tt-accent': 'rose' } });
  await page.goto('/admin');
  await expect(page.getByRole('region', { name: 'Today' })).toBeVisible();
  await expect.poll(async () => (await html(page)).accent).toBe('rose');
  expect(await html(page)).toMatchObject({ theme: null, mode: 'light' });
});

test('an admin picks Midnight and a colour for everyone in Customise, and the app turns to it at once', async ({ page }) => {
  const { calls } = await signedIn(page);
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Customise' }).click();
  const dialog = page.getByRole('dialog', { name: 'Customise dashboard' });
  await dialog.getByRole('radio', { name: 'Theme & picture' }).or(dialog.getByRole('button', { name: 'Theme & picture' })).first().click();
  const themes = dialog.getByRole('radiogroup', { name: 'App theme' });
  await expect(themes.getByRole('radio')).toHaveCount(5);
  await expect(themes.getByRole('radio', { name: /Each person chooses/ })).toHaveAttribute('aria-checked', 'true');
  await themes.getByRole('radio', { name: /Midnight/ }).click();
  await dialog.getByRole('radio', { name: 'Colour #0e7490' }).click();
  await shot(page, 'theme-customise');
  await dialog.getByRole('button', { name: 'Save theme and colour' }).click();
  await expect.poll(() => calls.find((c) => c.action === 'save_look')).toEqual({ action: 'save_look', accent_color: '#0e7490', app_theme: 'midnight' });
  await expect.poll(async () => (await html(page)).theme).toBe('midnight');
  expect(await html(page)).toMatchObject({ mode: 'dark', accent: 'operator', background: '220 13% 4%' });
  // Remembered for the next time this device opens the app.
  expect(await page.evaluate(() => localStorage.getItem('tt-app-theme'))).toBe('midnight');
});

test('after a reload the theme is on before the operator has loaded', async ({ page }) => {
  await signedIn(page, { operator: { app_theme: 'sand' }, storage: { 'tt-app-theme': 'sand' }, slowOperator: 4000 });
  await page.goto('/admin', { waitUntil: 'domcontentloaded' });
  expect(await html(page)).toMatchObject({ theme: 'sand', mode: 'light' });
});

test("signed out, sign-in keeps McSween Transport's own look", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tt-app-theme', 'sand'));
  await page.route('**/api/**', (r) => r.fulfill({ json: { id: 'test-app', public_settings: { authentication_required: false } } }));
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  expect((await html(page)).theme).toBeNull();
});

test('Account → Appearance says the operator sets the theme, with nothing to pick', async ({ page }) => {
  await signedIn(page, { role: 'passenger', operator: { app_theme: 'sand', accent_color: '#1f8a70' } });
  await page.goto('/account');
  await expect(page.getByTestId('operator-theme-note')).toHaveText('Island Shuttles uses the Sand theme in its own colour for everyone, so the mode and colour are set for you.');
  await expect(page.getByRole('radiogroup', { name: 'Colour theme' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Dark', exact: true })).toHaveCount(0);
  // The passenger app in sand too.
  expect((await html(page)).px).toBe('#f4ede1');
  await shot(page, 'theme-sand-passenger');
});

test('a main admin adds an operator with its own theme and company colour', async ({ page }) => {
  const { calls } = await signedIn(page, { operator: { id: 'op-mcsween', name: 'McSween Transport', is_default: true }, mainAdmin: true });
  await page.goto('/admin/operators');
  await expect(page.getByTestId('operator-look').first()).toHaveText('Each person picks their own theme');
  await page.getByRole('button', { name: 'Add operator' }).click();
  const form = page.getByRole('dialog', { name: 'Add a transport operator' });
  await form.getByLabel('Name').fill('Coast Cabs');
  await form.getByRole('radiogroup', { name: 'App theme' }).getByRole('radio', { name: /Sand/ }).click();
  await form.getByRole('radiogroup', { name: 'Company colour' }).getByRole('radio', { name: 'Colour #ea580c' }).click();
  await shot(page, 'theme-new-operator');
  await form.getByRole('button', { name: 'Add operator' }).click();
  await expect.poll(() => calls.find((c) => c.action === 'create')).toMatchObject({ name: 'Coast Cabs', app_theme: 'sand', accent_color: '#ea580c' });
});

test('on a phone the theme picker fits', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signedIn(page);
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Customise' }).click();
  const dialog = page.getByRole('dialog', { name: 'Customise dashboard' });
  await dialog.getByRole('radio', { name: 'Theme & picture' }).or(dialog.getByRole('button', { name: 'Theme & picture' })).first().click();
  const sand = dialog.getByRole('radiogroup', { name: 'App theme' }).getByRole('radio', { name: /Sand/ });
  await sand.scrollIntoViewIfNeeded();
  await expect(sand).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
