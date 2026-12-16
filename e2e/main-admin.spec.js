import { test, expect } from '@playwright/test';

// Main admins (docs/main-admins.md): only they see Kiosk tablet setup, App
// errors, Change history, Data manager, Notifications, Advertisements and the
// Desktop app. Other admins see the tablets' status and everything else.
const SHOTS = process.env.TT_SHOT_DIR || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

const owner = { id: 'admin-test', email: 'owner@test.invalid', full_name: 'Owner Person', role: 'admin', platform_owner: true };
const helper = { id: 'admin-test', email: 'helper@test.invalid', full_name: 'Helper Person', role: 'admin' };
const tablet = { id: 't1', label: 'Bus 1 boarding', kiosk_type: 'bus_boarding', status: 'active', paired: true, company_id: 'c1', company_name: 'Island Transit Co.', vehicle_id: 'v1', vehicle_name: 'Bus 1', last_seen: new Date().toISOString() };

async function open(page, path, me) {
  const calls = { roles: [], errors: 0 };
  const users = [me,
    { id: 'u2', email: 'other.admin@test.invalid', full_name: 'Other Admin', role: 'admin' },
    { id: 'u4', email: 'boss@test.invalid', full_name: 'Boss Owner', role: 'admin', platform_owner: true },
    { id: 'u3', email: 'rita@test.invalid', full_name: 'Rita Rider', role: 'staff', company_id: 'c1' }];
  await page.addInitScript((id) => {
    localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: 'isolated-test-session', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id, email: 'admin@test.invalid' } }));
    localStorage.setItem('tt-map-engine', 'basic');
  }, me.id);
  await page.route('https://api.mapbox.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/api/**', (r) => {
    const url = r.request().url();
    const body = r.request().postDataJSON?.() || {};
    if (url.includes('/functions/v1/entityAccess')) {
      if (body.entity === 'User' && body.operation === 'get') return r.fulfill({ json: { result: me } });
      if (body.entity === 'AdminBootstrap') {
        const lists = { users, companies: [{ id: 'c1', name: 'Island Transit Co.' }], vehicles: [{ id: 'v1', name: 'Bus 1', company_id: 'c1' }], kiosks: [tablet] };
        return r.fulfill({ json: { result: { datasets: Object.fromEntries(body.datasets.map((k) => [k, lists[k] || []])), errors: {} } } });
      }
      if (body.entity === 'KioskDevice') return r.fulfill({ json: { result: [tablet] } });
      if (body.entity === 'ClientError') { calls.errors += 1; return r.fulfill({ json: { result: [] } }); }
      return r.fulfill({ json: { result: [] } });
    }
    if (url.includes('/functions/v1/accessRoles')) { calls.roles.push(body); return r.fulfill({ json: { ok: true } }); }
    if (url.includes('/functions/v1/officeDisplay')) return r.fulfill({ json: { displays: [], companies: [{ id: 'c1', name: 'Island Transit Co.' }], vehicles: [], cameras: [], streaming: false, limits: { max_cameras: 4, max_displays: 20 } } });
    if (url.includes('/functions/')) return r.fulfill({ json: { cases: [], items: [] } });
    return r.fulfill({ json: { id: 'test-app', public_settings: { authentication_required: false } } });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(path);
  return calls;
}

const nav = (page) => page.getByRole('navigation', { name: 'Admin' });

test('another admin: no main admin sections in the menu, the search or Settings', async ({ page }) => {
  await open(page, '/admin/overview', helper);
  await expect(nav(page).getByRole('button', { name: 'Users & roles' })).toBeVisible();
  for (const name of ['Advertisements', 'All tools']) await expect(nav(page).getByRole('button', { name })).toHaveCount(0);
  await nav(page).getByRole('button', { name: 'Operations' }).click();
  await expect(nav(page).getByRole('button', { name: 'Kiosk tablets' })).toBeVisible();
  await expect(nav(page).getByRole('button', { name: 'Desktop app' })).toHaveCount(0);
  await shot(page, 'main-admin-other-menu');

  const search = page.getByPlaceholder('Search admin tools, e.g. faults');
  for (const q of ['errors', 'change history', 'data manager', 'advert', 'desktop']) {
    await search.fill(q);
    await expect(page.getByRole('option').or(page.getByRole('button', { name: /App errors|Change history|Data manager|Advertisements|Desktop app/ }))).toHaveCount(0);
  }
  await search.fill('');

  await page.goto('/admin/profile');
  const settings = page.getByRole('region', { name: 'Settings' });
  await expect(settings.getByText('Kiosk tablets')).toBeVisible();
  await expect(settings.getByText("See each tablet's status")).toBeVisible();
  for (const name of ['Notifications', 'App errors', 'Change history', 'Data manager']) await expect(settings.getByText(name, { exact: true })).toHaveCount(0);
});

test('another admin: an old link to a main admin section says who can open it', async ({ page }) => {
  for (const section of ['app-errors', 'audit', 'data', 'notifications', 'ads', 'desktop-app']) {
    await open(page, '/admin/' + section, helper);
    await expect(page.getByRole('heading', { name: 'Only a main admin can open this' })).toBeVisible();
  }
  await shot(page, 'main-admin-only-notice');
  await page.getByRole('button', { name: 'Back to Overview' }).click();
  await expect(page).toHaveURL(/\/admin\/overview$/);
});

test("another admin: Kiosk tablets shows each tablet's status, with no setup or controls", async ({ page }) => {
  await open(page, '/admin/kiosks', helper);
  await expect(page.getByText('Bus 1 boarding')).toBeVisible();
  await expect(page.getByText("You can see each tablet's status here.")).toBeVisible();
  for (const name of ['Register tablet', 'Update all tablets', "Add a driver's phone or tablet", 'Reassign', 'Send update', 'New code', 'Revoke', 'Remove']) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  }
  await expect(page.getByText('Old setup: FreeKiosk and the McSween Helper (.bat file)')).toHaveCount(0);
  await shot(page, 'main-admin-other-kiosks');
});

test('another admin: Live fleet does not load app errors', async ({ page }) => {
  const calls = await open(page, '/admin/fleet', helper);
  await expect(nav(page).getByRole('button', { name: 'Live fleet' })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(calls.errors).toBe(0);
});

test('a main admin sees every section and sets up tablets', async ({ page }) => {
  await open(page, '/admin/kiosks', owner);
  await expect(page.getByRole('button', { name: 'Register tablet' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reassign' })).toBeVisible();
  await expect(nav(page).getByRole('button', { name: 'Advertisements' })).toBeVisible();
  await nav(page).getByRole('button', { name: 'All tools' }).click();
  for (const name of ['Notifications', 'App errors', 'Change history', 'Data manager']) await expect(nav(page).getByRole('button', { name })).toBeVisible();
  await expect(nav(page).getByRole('button', { name: 'Desktop app' })).toBeVisible();
  await page.goto('/admin/app-errors');
  await expect(page.getByRole('heading', { name: 'Only a main admin can open this' })).toHaveCount(0);
});

test('a main admin gives main admin from Users & roles, after confirming', async ({ page }) => {
  const calls = await open(page, '/admin/users', owner);
  const other = page.getByRole('listitem').filter({ hasText: 'Other Admin' });
  const toggle = other.getByRole('switch', { name: 'Main admin: Other Admin' });
  await expect(toggle).not.toBeChecked();
  await expect(page.getByRole('switch', { name: 'Main admin: Boss Owner' })).toBeChecked();
  await expect(page.getByRole('listitem').filter({ hasText: 'Rita Rider' }).getByRole('switch')).toHaveCount(0);
  await shot(page, 'main-admin-users');
  await toggle.click();
  const confirm = page.getByRole('alertdialog').or(page.getByRole('dialog'));
  await expect(confirm).toContainText('Make Other Admin a main admin?');
  await confirm.getByRole('button', { name: 'Make main admin' }).click();
  await expect.poll(() => calls.roles.length).toBe(1);
  expect(calls.roles[0]).toEqual({ action: 'set_main_admin', user_id: 'u2', on: true });
});

test("another admin doesn't see the switch, and can't change a main admin's row", async ({ page }) => {
  await open(page, '/admin/users', helper);
  await expect(page.getByRole('switch', { name: /Main admin/ })).toHaveCount(0);
  const boss = page.getByRole('listitem').filter({ hasText: 'Boss Owner' });
  await expect(boss.getByText('Main admin', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Role for Boss Owner' })).toBeDisabled();
  await expect(boss.getByRole('button', { name: 'Remove Boss Owner' })).toHaveCount(0);
  // Other admins' rows stay as they were.
  await expect(page.getByRole('combobox', { name: 'Role for Other Admin' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Remove Other Admin' })).toBeVisible();
  await shot(page, 'main-admin-other-users');
});

test('office displays: another admin runs them; only a main admin adds, changes, pairs or deletes', async ({ page }) => {
  await open(page, '/admin/office-displays', helper);
  await expect(page.getByText('You can open, blank and close the displays.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add display' })).toHaveCount(0);
  await shot(page, 'main-admin-other-displays');
  await open(page, '/admin/office-displays', owner);
  await expect(page.getByRole('button', { name: 'Add display' }).first()).toBeVisible();
  await expect(page.getByText('You can open, blank and close the displays.')).toHaveCount(0);
});
