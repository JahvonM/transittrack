import { test, expect } from '@playwright/test';

// Admin tidy-up: people's emails and company join codes stay hidden until
// asked for (one at a time freely; everyone, or an export, after "confirm it's
// you"); Custom roles and Add company sit behind buttons; Support requests
// and Lost items are one place; the loading screen never loses its top.
const SHOTS = process.env.TT_SHOT_DIR || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

const users = [
  { id: 'admin-test', email: 'admin@test.invalid', full_name: 'Test Admin', role: 'admin' },
  { id: 'u1', email: 'rita.rider@test.invalid', full_name: 'Rita Rider', role: 'staff', company_id: 'c1' },
  { id: 'u2', email: 'no.name@test.invalid', role: 'staff', company_id: 'c1' },
];
const companies = [{ id: 'c1', name: 'Island Transit Co.', access_code: 'ABCDEFGH2345', service_types: ['staff_bus'] }];

// A sign-in token whose "amr" says when the person last signed in.
const tokenSignedInAt = (seconds) => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${b64({ alg: 'none' })}.${b64({ sub: 'admin-test', amr: [{ method: 'otp', timestamp: seconds }] })}.sig`;
};

async function open(page, path, { width = 1440, height = 1000 } = {}) {
  const calls = { otp: [], verify: [], created: [] };
  await page.addInitScript(() => {
    localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: 'isolated-test-session', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: 'admin-test', email: 'admin@test.invalid' } }));
    localStorage.setItem('tt-map-engine', 'basic');
  });
  await page.route('https://api.mapbox.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/api/**', (r) => {
    const url = r.request().url();
    const body = r.request().postDataJSON?.() || {};
    if (url.includes('/auth/v1/otp')) { calls.otp.push(body); return r.fulfill({ json: {} }); }
    if (url.includes('/auth/v1/verify')) {
      calls.verify.push(body);
      if (body.token !== '12345678') return r.fulfill({ status: 403, json: { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' } });
      return r.fulfill({ json: { access_token: tokenSignedInAt(Math.floor(Date.now() / 1000)), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'fresh', user: { id: 'admin-test', email: 'admin@test.invalid' } } });
    }
    if (url.includes('/functions/v1/entityAccess')) {
      if (body.entity === 'User' && body.operation === 'get') return r.fulfill({ json: { result: users[0] } });
      if (body.entity === 'AdminBootstrap') {
        const lists = { users, companies, vehicles: [] };
        return r.fulfill({ json: { result: { datasets: Object.fromEntries(body.datasets.map((k) => [k, lists[k] || []])), errors: {} } } });
      }
      if (body.entity === 'Company' && body.operation === 'create') { calls.created.push(body.data); return r.fulfill({ json: { result: { id: 'c2', ...body.data } } }); }
      return r.fulfill({ json: { result: [] } });
    }
    if (url.includes('/functions/')) return r.fulfill({ json: { cases: [], items: [] } });
    return r.fulfill({ json: { id: 'test-app', public_settings: { authentication_required: false } } });
  });
  await page.setViewportSize({ width, height });
  await page.goto(path);
  return calls;
}

test('Users & roles hides emails: one shows on its eye; everyone, or an export, after a code emailed to you', async ({ page }) => {
  const calls = await open(page, '/admin/users');
  const rita = page.getByRole('listitem').filter({ hasText: 'Rita Rider' });
  await expect(rita).toContainText('r•••@test.invalid');
  await expect(page.getByText('rita.rider@test.invalid')).toHaveCount(0);
  // Without a name, the email stands in for it, hidden too.
  await expect(page.getByRole('listitem').filter({ hasText: 'n•••@test.invalid' })).toHaveCount(1);
  await expect(page.getByText('no.name@test.invalid')).toHaveCount(0);
  await shot(page, 'tidy-users-hidden');

  // One person: no code needed.
  await rita.getByRole('button', { name: "Show Rita Rider's email" }).click();
  await expect(rita).toContainText('rita.rider@test.invalid');
  await rita.getByRole('button', { name: "Hide Rita Rider's email" }).click();
  await expect(page.getByText('rita.rider@test.invalid')).toHaveCount(0);

  // Everyone: confirm it's you first.
  await page.getByRole('button', { name: 'Show all emails' }).click();
  const confirm = page.getByRole('dialog', { name: "Confirm it's you" });
  await expect(confirm).toContainText("To see everyone's email");
  await confirm.getByRole('button', { name: 'Email me a code' }).click();
  await expect.poll(() => calls.otp.length).toBe(1);
  expect(calls.otp[0]).toMatchObject({ email: 'admin@test.invalid', create_user: false });
  await expect(confirm.getByLabel('Code sent to a•••@test.invalid')).toBeVisible();
  await confirm.getByLabel(/Code sent to/).fill('00000000');
  await confirm.getByRole('button', { name: 'Confirm' }).click();
  await expect(confirm.getByRole('alert')).toBeVisible();
  await confirm.getByLabel(/Code sent to/).fill('12345678');
  await confirm.getByRole('button', { name: 'Confirm' }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText('rita.rider@test.invalid')).toBeVisible();
  await expect(page.getByText('no.name@test.invalid')).toBeVisible();

  // Signed in just now: the export goes ahead without asking again.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  await download;
  await expect(page.getByRole('dialog', { name: "Confirm it's you" })).toHaveCount(0);
  expect(calls.otp.length).toBe(1);
});

test('Custom roles and Add company are behind their buttons; join codes are hidden until shown', async ({ page }) => {
  const calls = await open(page, '/admin/users');
  await expect(page.getByRole('textbox', { name: 'Custom role name' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Custom roles', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Custom roles' }).getByRole('textbox', { name: 'Custom role name' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/admin/companies');
  await expect(page.getByText('Island Transit Co.').first()).toBeVisible();
  await expect(page.getByText('ABCDEFGH2345')).toHaveCount(0);
  await expect(page.getByText('••••••••45')).toBeVisible();
  await page.getByRole('button', { name: 'Show access code for Island Transit Co.' }).click();
  await expect(page.getByText('ABCDEFGH2345')).toBeVisible();
  await expect(page.getByPlaceholder('Island Transit Co.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add company' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add a company' });
  await sheet.getByLabel('Company name').fill('Spice Isle Tours');
  await sheet.getByRole('button', { name: 'Create company' }).click();
  await expect(sheet).toBeHidden();
  expect(calls.created[0]).toMatchObject({ name: 'Spice Isle Tours', service_types: ['staff_bus'] });
});

test('Support requests and Lost items are one place in the menu', async ({ page }) => {
  await open(page, '/admin/overview');
  const nav = page.getByRole('navigation', { name: 'Admin' });
  await nav.getByRole('button', { name: 'Passenger help' }).click();
  await expect(page).toHaveURL(/\/admin\/support$/);
  const tabs = page.getByRole('navigation', { name: 'Passenger help tabs' });
  await tabs.getByRole('link', { name: 'Lost items' }).click();
  await expect(page).toHaveURL(/\/admin\/lost-items$/);
  // Neither is in the Operations group any more.
  await nav.getByRole('button', { name: 'Operations' }).click();
  await expect(nav.getByRole('button', { name: 'Lost items' })).toHaveCount(0);
  await expect(nav.getByRole('button', { name: 'Passenger support' })).toHaveCount(0);
});

test('the loading screen keeps its top in view on a short window', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: 'isolated-test-session', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: 'test-user' } }));
  });
  await page.route('**/api/**', (r) => {
    if (r.request().url().includes('/functions/v1/')) return undefined; // never answers: the loading screen stays
    return r.fulfill({ json: { id: 'test-app', public_settings: { authentication_required: false } } });
  });
  for (const [width, height] of [[1280, 480], [390, 560], [1366, 680]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/admin');
    const screen = page.getByRole('region', { name: 'McSween Transport loading screen' });
    await expect(screen).toBeVisible();
    const brand = await screen.locator('.tt-loading-brand').boundingBox();
    const bus = await screen.locator('.tt-loading-bus').boundingBox();
    expect(brand.y).toBeGreaterThanOrEqual(0);
    expect(bus.y).toBeGreaterThan(brand.y + brand.height - 1);
    await shot(page, `tidy-loading-${width}x${height}`);
  }
});
