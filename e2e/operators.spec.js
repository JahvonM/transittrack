import { test, expect } from '@playwright/test';

// Transport operators (docs/operators.md): a main admin adds operators, looks
// at one at a time (with a banner saying so) and switches back; a paused
// operator's admins see that it is paused instead of their screens.
const SHOTS = process.env.TT_SHOT_DIR || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

const owner = { id: 'admin-test', email: 'owner@test.invalid', full_name: 'Owner Person', role: 'admin', platform_owner: true };
const helper = { id: 'admin-test', email: 'helper@test.invalid', full_name: 'Helper Person', role: 'admin' };
const MCSWEEN = { id: 'op-mcsween', name: 'McSween Transport', logo_url: '', status: 'active', is_default: true };
const ISLAND = { id: 'op-b', name: 'Island Shuttles', logo_url: '', status: 'active', is_default: false };

async function open(page, path, me, { viewing = '', operator = MCSWEEN, codeSet = false, islandStatus = 'active' } = {}) {
  const calls = [];
  let state = { viewing, codeSet, islandStatus };
  await page.addInitScript((id) => {
    localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: 'isolated-test-session', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id, email: 'admin@test.invalid' } }));
    localStorage.setItem('tt-map-engine', 'basic');
  }, me.id);
  await page.route('https://api.mapbox.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/api/**', (r) => {
    const url = r.request().url();
    // A logo picture uploaded from the device.
    if (url.includes('/functions/v1/integrations') && (r.request().headers()['content-type'] || '').startsWith('multipart/form-data')) return r.fulfill({ json: { file_url: 'https://logo.test/isle.png' } });
    const body = r.request().postDataJSON?.() || {};
    if (url.includes('/functions/v1/entityAccess')) {
      if (body.entity === 'User' && body.operation === 'get') return r.fulfill({ json: { result: me } });
      if (body.entity === 'AdminBootstrap') return r.fulfill({ json: { result: { datasets: Object.fromEntries(body.datasets.map((k) => [k, []])), errors: {} } } });
      return r.fulfill({ json: { result: [] } });
    }
    if (url.includes('/functions/v1/operators')) {
      calls.push(body);
      const looking = state.viewing === 'op-b' ? ISLAND : operator;
      if (body.action === 'current') return r.fulfill({ json: me.platform_owner
        ? { operator: looking, main_admin: true, viewing: state.viewing, home: 'op-mcsween', operators: [MCSWEEN, ISLAND] }
        : { operator, main_admin: false } });
      if (body.action === 'list') return r.fulfill({ json: { viewing: state.viewing, home: 'op-mcsween', operators: [
        { ...MCSWEEN, slug: 'mcsween', admins: 4, companies: 3, buses: 4 },
        ...(state.islandStatus === 'deleted' ? [] : [{ ...ISLAND, status: state.islandStatus, closed_at: state.islandStatus === 'closed' ? '2026-12-14T03:00:00Z' : '', slug: 'island-shuttles', admins: 1, companies: 1, buses: 2, drivers: 3, passengers: 41, trips_this_month: 18, plan_name: 'Standard', monthly_price: 500, currency: 'XCD', paid_until: '2026-01-31', billing_state: 'overdue' }]),
      ] } });
      if (body.action === 'code_status') return r.fulfill({ json: { set: state.codeSet } });
      if (body.action === 'set_code') { state.codeSet = true; return r.fulfill({ json: { ok: true, set: true } }); }
      if (['close', 'reopen', 'delete'].includes(body.action)) {
        if (body.code !== 'harbour-blue-77') return r.fulfill({ status: 403, json: { error: 'That removal code is wrong' } });
        if (body.action === 'close') { state.islandStatus = 'closed'; return r.fulfill({ json: { ok: true, accounts: 44, devices: 3 } }); }
        if (body.action === 'reopen') { state.islandStatus = 'active'; return r.fulfill({ json: { ok: true, accounts: 44, devices: 3 } }); }
        state.islandStatus = 'deleted';
        return r.fulfill({ json: { ok: true, deleted: 912, sign_ins_left: 0 } });
      }
      if (body.action === 'switch') {
        // Another operator takes the removal code; back to their own doesn't.
        if (body.operator_id && !state.codeSet) return r.fulfill({ status: 409, json: { error: 'Set your removal code first (Transport operators → Removal code)' } });
        if (body.operator_id && body.code !== 'harbour-blue-77') return r.fulfill({ status: 403, json: { error: 'That removal code is wrong' } });
        state = { ...state, viewing: body.operator_id || '' };
        return r.fulfill({ json: { ok: true, viewing: state.viewing } });
      }
      if (body.action === 'create') return r.fulfill({ json: { operator: { id: 'op-new', name: body.name, status: 'active' } } });
      if (body.action === 'mark_paid') return r.fulfill({ json: { operator: { ...ISLAND, paid_until: '2027-01-13', billing_state: 'paid' } } });
      return r.fulfill({ json: { ok: true } });
    }
    if (url.includes('/functions/')) return r.fulfill({ json: { cases: [], items: [] } });
    return r.fulfill({ json: { id: 'test-app', public_settings: { authentication_required: false } } });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(path);
  return calls;
}

test('a main admin lists operators, adds one, looks at another and comes back', async ({ page }) => {
  const calls = await open(page, '/admin/operators', owner, { codeSet: true });
  await expect(page.getByRole('heading', { name: 'Transport operators' })).toBeVisible();
  await expect(page.getByText('Island Shuttles').first()).toBeVisible();
  await expect(page.getByText('Default operator (the platform owner)')).toBeVisible();
  // McSween Transport is never paused; the others can be.
  await expect(page.getByRole('button', { name: 'Pause' })).toHaveCount(1);
  await shot(page, 'operators-list');

  await page.getByRole('button', { name: 'Add operator' }).click();
  await page.getByLabel('Name').fill('Isle Tours');
  // The logo is a picture from the device, shown beside McSween Transport's.
  await page.route('https://logo.test/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await expect(page.getByRole('textbox', { name: /logo/i })).toHaveCount(0);
  await page.getByLabel('Operator logo', { exact: true }).setInputFiles({ name: 'isle.png', mimeType: 'image/png', buffer: PNG });
  const preview = page.getByRole('group', { name: 'Logo preview' });
  await expect(preview.getByRole('img', { name: 'Isle Tours' })).toHaveAttribute('src', 'https://logo.test/isle.png');
  await expect(preview.getByRole('img', { name: 'McSween Transport' })).toBeVisible();
  await shot(page, 'operators-add-logo');
  await page.getByRole('button', { name: 'Add operator' }).last().click();
  await expect.poll(() => calls.find((c) => c.action === 'create')).toMatchObject({ name: 'Isle Tours', logo_url: 'https://logo.test/isle.png' });

  await page.getByRole('button', { name: 'Look at this operator' }).last().click();
  // It asks for the removal code first.
  const ask = page.getByRole('dialog', { name: 'Look at Island Shuttles?' });
  await ask.getByLabel('Your removal code').fill('harbour-blue-77');
  await ask.getByRole('button', { name: 'Look at Island Shuttles' }).click();
  await expect.poll(() => calls.find((c) => c.action === 'switch')).toMatchObject({ operator_id: 'op-b', code: 'harbour-blue-77' });
  // The console reloads looking at Island Shuttles, and says so.
  await expect(page.getByText("You're looking at Island Shuttles.")).toBeVisible();
  await expect(page.getByText('Everything you add or change here is theirs.')).toBeVisible();
  await shot(page, 'operators-looking-elsewhere');
  await page.getByRole('button', { name: 'Back to your own' }).click();
  await expect(page.getByText("You're looking at Island Shuttles.")).toHaveCount(0);
  expect(calls.filter((c) => c.action === 'switch').at(-1)).toEqual({ action: 'switch', operator_id: '' });
});

test('the header switcher lists every operator for a main admin, and another asks for the removal code', async ({ page }) => {
  const calls = await open(page, '/admin/overview', owner, { codeSet: true });
  await page.getByRole('button', { name: /Transport operator: McSween Transport/ }).click();
  await expect(page.getByRole('menuitem', { name: /Island Shuttles/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /McSween Transport/ })).toBeDisabled();
  await page.getByRole('menuitem', { name: /Island Shuttles/ }).click();
  const ask = page.getByRole('dialog', { name: 'Look at Island Shuttles?' });
  await expect(ask.getByLabel('Your removal code')).toBeFocused();
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(ask).toHaveCount(0);
  expect(calls.filter((c) => c.action === 'switch')).toEqual([]);
  // The page still answers after the menu and the dialog.
  await page.getByRole('button', { name: /Transport operator: McSween Transport/ }).click();
  await expect(page.getByRole('menuitem', { name: /Island Shuttles/ })).toBeVisible();
});

// The main admin's dashboard: every operator in a row at the top. Another
// asks for the removal code each time; their own takes them straight back.
test("from the dashboard, a main admin looks at another operator with the removal code, and goes back without it", async ({ page }) => {
  const calls = await open(page, '/admin/overview', owner, { codeSet: true });
  const row = page.getByRole('region', { name: 'Transport operators' });
  await expect(row.getByRole('button', { name: /McSween Transport.*looking at it now/ })).toHaveAttribute('aria-current', 'true');
  // First on the dashboard, above today's numbers.
  const [rowBox, todayBox] = await Promise.all([row.boundingBox(), page.getByRole('region', { name: 'Today' }).boundingBox()]);
  expect(rowBox.y).toBeLessThan(todayBox.y);
  await shot(page, 'operators-dashboard-row');

  await row.getByRole('button', { name: /Look at Island Shuttles/ }).click();
  const ask = page.getByRole('dialog', { name: 'Look at Island Shuttles?' });
  await expect(ask.getByLabel('Your removal code')).toBeFocused();
  await expect(ask.getByText('It asks for your removal code each time.', { exact: false })).toBeVisible();
  await expect(ask.getByRole('button', { name: 'Look at Island Shuttles' })).toBeDisabled();
  await ask.getByLabel('Your removal code').fill('not-the-code');
  await ask.getByRole('button', { name: 'Look at Island Shuttles' }).click();
  await expect(ask.getByRole('alert')).toHaveText('That removal code is wrong');
  await expect(ask.getByLabel('Your removal code')).toHaveValue('');
  await shot(page, 'operators-dashboard-code');
  await ask.getByLabel('Your removal code').fill('harbour-blue-77');
  await ask.getByLabel('Your removal code').press('Enter');
  await expect(page.getByText("You're looking at Island Shuttles.")).toBeVisible();
  expect(calls.filter((c) => c.action === 'switch').map((c) => c.code)).toEqual(['not-the-code', 'harbour-blue-77']);

  await expect(row.getByRole('button', { name: /Island Shuttles.*looking at it now/ })).toHaveAttribute('aria-current', 'true');
  await row.getByRole('button', { name: 'Back to McSween Transport, yours' }).click();
  await expect(page.getByText("You're looking at Island Shuttles.")).toHaveCount(0);
  expect(calls.filter((c) => c.action === 'switch').at(-1)).toEqual({ action: 'switch', operator_id: '' });
});

test('with no removal code yet, looking at another operator offers to set one first', async ({ page }) => {
  const calls = await open(page, '/admin/overview', owner);
  await page.getByRole('region', { name: 'Transport operators' }).getByRole('button', { name: /Look at Island Shuttles/ }).click();
  const ask = page.getByRole('dialog', { name: 'Look at Island Shuttles?' });
  await expect(ask.getByText("This needs your removal code, and it isn’t set yet.")).toBeVisible();
  await ask.getByRole('button', { name: 'Set your removal code' }).click();
  const set = page.getByRole('dialog', { name: 'Set your removal code' });
  await set.getByLabel('Code', { exact: true }).fill('harbour-blue-77');
  await set.getByLabel('Type it again').fill('harbour-blue-77');
  await set.getByRole('button', { name: 'Save code' }).click();
  await expect.poll(() => calls.filter((c) => c.action === 'set_code').length).toBe(1);
  await ask.getByLabel('Your removal code').fill('harbour-blue-77');
  await ask.getByRole('button', { name: 'Look at Island Shuttles' }).click();
  await expect(page.getByText("You're looking at Island Shuttles.")).toBeVisible();
});

test("on a phone the dashboard's operators fit, and the code dialog too", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, '/admin/overview', owner, { codeSet: true });
  await page.setViewportSize({ width: 390, height: 844 });
  const row = page.getByRole('region', { name: 'Transport operators' });
  await expect(row.getByRole('button', { name: /Look at Island Shuttles/ })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await row.getByRole('button', { name: /Look at Island Shuttles/ }).click();
  const ask = page.getByRole('dialog', { name: 'Look at Island Shuttles?' });
  await expect(ask.getByRole('button', { name: 'Look at Island Shuttles' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("another operator's admin has no row of operators on the dashboard", async ({ page }) => {
  await open(page, '/admin/overview', helper, { operator: ISLAND });
  await expect(page.locator('.tt-admin-brand').first()).toContainText('Island Shuttles');
  await expect(page.getByRole('region', { name: 'Today' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Transport operators' })).toHaveCount(0);
});

test('another admin has no Transport operators section or switcher', async ({ page }) => {
  await open(page, '/admin/operators', helper);
  await expect(page.getByText('Only a main admin can open this')).toBeVisible();
  await expect(page.getByRole('button', { name: /Transport operator:/ })).toHaveCount(0);
});

test("a paused operator's admin sees that it is paused, not the screens", async ({ page }) => {
  await open(page, '/admin/overview', helper, { operator: { ...ISLAND, status: 'suspended' } });
  await expect(page.getByRole('alert').filter({ hasText: 'Island Shuttles is paused' })).toBeVisible();
  await expect(page.getByText('Your buses, tablets and passengers keep working.')).toBeVisible();
  await shot(page, 'operators-paused');
});

// Logo slots: signed in, people see their operator's name, and its logo
// beside McSween Transport's; McSween Transport's alone when they are
// McSween's or the logo doesn't load.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test("an operator's admin sees its name, and its logo beside McSween Transport's, in the console", async ({ page }) => {
  await page.route('https://logo.test/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await open(page, '/admin/overview', helper, { operator: { ...ISLAND, logo_url: 'https://logo.test/island.png' } });
  const brand = page.locator('.tt-admin-brand').first();
  await expect(brand).toContainText('Island Shuttles');
  await expect(brand.getByRole('img', { name: 'Island Shuttles' })).toHaveAttribute('src', 'https://logo.test/island.png');
  await expect(brand.getByRole('img', { name: 'McSween Transport' })).toBeVisible();
  // The operator's first, then McSween Transport's.
  await expect(brand.getByRole('img')).toHaveCount(2);
  const [first, second] = await brand.getByRole('img').evaluateAll((els) => els.map((e) => e.getAttribute('alt')));
  expect([first, second]).toEqual(['Island Shuttles', 'McSween Transport']);
  await shot(page, 'operators-logo-slot');
});

test("McSween Transport's logo when the operator's logo doesn't load, and for McSween's own admins", async ({ page }) => {
  await page.route('https://logo.test/**', (r) => r.fulfill({ status: 404, body: '' }));
  await open(page, '/admin/overview', helper, { operator: { ...ISLAND, logo_url: 'https://logo.test/missing.png' } });
  const brand = page.locator('.tt-admin-brand').first();
  await expect(brand).toContainText('Island Shuttles');
  await expect(brand.getByRole('img', { name: 'McSween Transport' })).toBeVisible();
  await expect(brand.getByRole('img', { name: 'Island Shuttles' })).toHaveCount(0);
});

test('a McSween admin still sees McSween Transport', async ({ page }) => {
  await open(page, '/admin/overview', helper);
  const brand = page.locator('.tt-admin-brand').first();
  await expect(brand).toContainText('McSween Transport');
  await expect(brand.getByRole('img', { name: 'McSween Transport' })).toBeVisible();
});

// Mail is McSween Transport's own mailbox: its admins and the main admins have
// it in the menu, another operator's admins don't.
test("Mail is for McSween Transport's people, not another operator's admins", async ({ page }) => {
  const mail = () => page.getByRole('navigation', { name: 'Admin' }).getByRole('button', { name: 'Mail' });
  await open(page, '/admin/overview', helper, { operator: ISLAND });
  await expect(page.locator('.tt-admin-brand').first()).toContainText('Island Shuttles');
  await expect(page.getByRole('navigation', { name: 'Admin' }).getByRole('button', { name: 'Overview' }).first()).toBeVisible();
  await expect(mail()).toHaveCount(0);

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await open(page, '/admin/overview', helper);
  await expect(mail()).toBeVisible();

  // A main admin keeps it while looking at another operator.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await open(page, '/admin/overview', owner, { viewing: 'op-b' });
  await expect(page.getByText("You're looking at Island Shuttles.")).toBeVisible();
  await expect(mail()).toBeVisible();
});

test('a main admin sees each operator\'s plan, usage and payments, edits billing and records a month paid', async ({ page }) => {
  const calls = await open(page, '/admin/operators', owner);
  await expect(page.getByText('Standard · XCD 500.00 a month')).toBeVisible();
  await expect(page.getByText('Overdue')).toBeVisible();
  await expect(page.getByText('Trips this month')).toHaveCount(2);
  await expect(page.getByText('41')).toBeVisible();
  // McSween Transport has no plan.
  await expect(page.getByRole('button', { name: 'Billing' })).toHaveCount(1);
  await shot(page, 'operators-billing');

  await page.getByRole('button', { name: 'Billing' }).click();
  await page.getByLabel('Monthly price').fill('650');
  await page.getByLabel('Bills go to').fill('accounts@island.test');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => calls.find((c) => c.action === 'update')).toMatchObject({ operator_id: 'op-b', monthly_price: 650, billing_email: 'accounts@island.test', plan_name: 'Standard' });

  await page.getByRole('button', { name: 'Record a month paid' }).click();
  await page.getByRole('button', { name: 'Record payment' }).click();
  await expect.poll(() => calls.find((c) => c.action === 'mark_paid')).toMatchObject({ operator_id: 'op-b', months: 1 });
  await expect(page.getByText(/Paid until (13 Jan 2027|Jan 13, 2027)/).first()).toBeVisible();
});

// Removing an operator: your own removal code, then close (records kept),
// reopen, or delete everything of a closed one by its name.
test('a main admin sets the removal code, closes an operator with it, reopens it, and deletes a closed one', async ({ page }) => {
  const calls = await open(page, '/admin/operators', owner);
  await expect(page.getByText('Not set yet')).toBeVisible();
  // McSween Transport has no Close button; Island Shuttles does.
  await expect(page.getByRole('button', { name: 'Close', exact: true })).toHaveCount(1);

  // Closing before the code is set asks to set it first.
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByText("This needs your removal code, and it isn't set yet.")).toBeVisible();
  await page.getByRole('button', { name: 'Set your removal code' }).click();
  const codeDialog = page.getByRole('dialog', { name: 'Set your removal code' });
  await codeDialog.getByLabel('Code', { exact: true }).fill('aaaaaaa');
  await expect(codeDialog.getByText('Don’t use the same character over and over')).toBeVisible();
  await codeDialog.getByLabel('Code', { exact: true }).fill('harbour-blue-77');
  await codeDialog.getByLabel('Type it again').fill('harbour-blue-7');
  await expect(codeDialog.getByRole('button', { name: 'Save code' })).toBeDisabled();
  await codeDialog.getByLabel('Type it again').fill('harbour-blue-77');
  await codeDialog.getByRole('button', { name: 'Save code' }).click();
  await expect.poll(() => calls.find((c) => c.action === 'set_code')).toMatchObject({ code: 'harbour-blue-77' });
  await expect(page.getByText('Set', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change code' })).toBeVisible();

  // Close with a wrong code, then the right one.
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  const close = page.getByRole('dialog', { name: 'Close Island Shuttles?' });
  await expect(close.getByText('Its records are kept, so you can reopen it later.')).toBeVisible();
  await close.getByLabel('Your removal code').fill('wrong-code');
  await close.getByRole('button', { name: 'Close operator' }).click();
  await expect(page.getByText('That removal code is wrong').first()).toBeVisible();
  await close.getByLabel('Your removal code').fill('harbour-blue-77');
  await close.getByRole('button', { name: 'Close operator' }).click();
  await expect(page.getByText('Island Shuttles closed').first()).toBeVisible();
  await expect(page.getByText('Closed', { exact: true })).toBeVisible();
  // A closed operator offers only Reopen and Delete everything.
  await expect(page.getByRole('button', { name: 'Look at this operator' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reopen' })).toBeVisible();
  await shot(page, 'operators-closed');

  // Reopen, close again, then delete: only by its name and the code.
  await page.getByRole('button', { name: 'Reopen' }).click();
  const reopen = page.getByRole('dialog', { name: 'Reopen Island Shuttles?' });
  await reopen.getByLabel('Your removal code').fill('harbour-blue-77');
  await reopen.getByRole('button', { name: 'Reopen operator' }).click();
  await expect.poll(() => calls.filter((c) => c.action === 'reopen').length).toBe(1);
  await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('dialog', { name: 'Close Island Shuttles?' }).getByLabel('Your removal code').fill('harbour-blue-77');
  await page.getByRole('dialog', { name: 'Close Island Shuttles?' }).getByRole('button', { name: 'Close operator' }).click();
  await page.getByRole('button', { name: 'Delete everything' }).click();
  const del = page.getByRole('dialog', { name: 'Delete Island Shuttles and everything of it?' });
  await expect(del.getByText("This can't be undone.", { exact: false })).toBeVisible();
  await del.getByLabel('Your removal code').fill('harbour-blue-77');
  await del.getByLabel(/Type Island Shuttles to confirm/).fill('Island');
  await expect(del.getByRole('button', { name: 'Delete everything' })).toBeDisabled();
  await del.getByLabel(/Type Island Shuttles to confirm/).fill('Island Shuttles');
  await shot(page, 'operators-delete');
  await del.getByRole('button', { name: 'Delete everything' }).click();
  await expect.poll(() => calls.find((c) => c.action === 'delete')).toMatchObject({ operator_id: 'op-b', code: 'harbour-blue-77', confirm_name: 'Island Shuttles' });
  await expect(page.getByText('Island Shuttles deleted').first()).toBeVisible();
  await expect(page.getByText('Island Shuttles', { exact: true })).toHaveCount(0);
});
