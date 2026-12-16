import { test, expect } from '@playwright/test';

// Admin → Reports → Master report: the period's headline numbers and a bar
// chart for each part of the operation, each with its numbers as a table,
// and the whole report as one Excel file. The detailed reports are the
// Reports tabs.
const SHOTS = process.env.TT_SHOT_DIR || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const daysAgo = (n, h = 10) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, 0, 0, 0); return d.toISOString(); };

const data = {
  Trip: [
    { id: 't1', status: 'completed', completed_at: daysAgo(1), vehicle_name: 'Bus 12', client_name: 'Grand Hotel', price: 100, currency: 'USD' },
    { id: 't2', status: 'completed', completed_at: daysAgo(2), vehicle_name: 'Bus 12', client_name: 'Grand Hotel', price: 60, currency: 'XCD' },
    { id: 't3', status: 'completed', completed_at: daysAgo(3), vehicle_name: 'Grenville', client_name: 'Spice Tours', price: 200, currency: 'XCD' },
  ],
  StaffCheckIn: [
    { id: 's1', status: 'boarded', boarded_at: daysAgo(1), vehicle_name: 'Bus 12' },
    { id: 's2', status: 'boarded', boarded_at: daysAgo(1, 17), vehicle_name: 'Bus 12' },
    { id: 's3', status: 'boarded', boarded_at: daysAgo(2), vehicle_name: 'Grenville' },
    { id: 's4', status: 'off_board', boarded_at: daysAgo(2), vehicle_name: 'Grenville' },
  ],
  DrivingEvent: [{ id: 'd1', occurred_at: daysAgo(1), driver_name: 'Kofi', type: 'harsh_brake' }],
  Incident: [{ id: 'i1', type: 'speeding', occurred_at: daysAgo(2), driver_name: 'Kofi' }],
  Fault: [{ id: 'f1', created_date: daysAgo(4), vehicle_name: 'Grenville', title: 'Brake light' }],
  InspectionResult: [
    { id: 'r1', inspection_date: daysAgo(4), vehicle_name: 'Grenville', fault_found: true },
    { id: 'r2', inspection_date: daysAgo(4), vehicle_name: 'Grenville', fault_found: false },
  ],
  LostItemReport: [{ id: 'l1', created_date: daysAgo(5), description: 'Umbrella' }],
};

async function open(page) {
  const queries = [];
  await page.addInitScript(() => {
    localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: 'isolated-test-session', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: 'admin-test' } }));
    localStorage.setItem('tt-map-engine', 'basic');
  });
  await page.route('https://api.mapbox.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/api/**', (r) => {
    const url = r.request().url();
    const body = r.request().postDataJSON?.() || {};
    if (url.includes('/functions/v1/entityAccess')) {
      if (body.entity === 'User') return r.fulfill({ json: { result: { id: 'admin-test', role: 'admin', full_name: 'Test Admin' } } });
      if (body.entity === 'AdminBootstrap') return r.fulfill({ json: { result: { datasets: Object.fromEntries(body.datasets.map((k) => [k, []])), errors: {} } } });
      if (body.operation === 'filter' && data[body.entity]) {
        queries.push({ entity: body.entity, query: body.query });
        if (body.entity === 'LostItemReport' && body.query?.created_date?.$gte && Date.parse(body.query.created_date.$gte) > Date.now() - 8 * 86_400_000) return r.fulfill({ status: 500, json: { error: 'down' } });
        return r.fulfill({ json: { result: data[body.entity] } });
      }
      return r.fulfill({ json: { result: [] } });
    }
    if (url.includes('/functions/')) return r.fulfill({ json: {} });
    return r.fulfill({ json: { id: 'test-app', public_settings: { authentication_required: false } } });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/admin/master-report');
  return queries;
}

test('the master report: headline numbers and a bar chart for each part, with its numbers as a table', async ({ page }) => {
  const queries = await open(page);
  const tabs = page.getByRole('navigation', { name: 'Reports tabs' });
  await expect(tabs.getByRole('link', { name: 'Master report' })).toHaveAttribute('aria-current', 'page');
  for (const name of ['Vehicle log', 'Driver report', 'Route analysis', 'Fleet analysis']) await expect(tabs.getByRole('link', { name })).toBeVisible();

  // The last 30 days, asked of the server by date.
  await expect(page.getByText('Jobs done', { exact: true }).first()).toBeVisible();
  const trip = queries.find((q) => q.entity === 'Trip' && q.query?.completed_at);
  expect(trip.query.status).toBe('completed');
  expect(Date.parse(trip.query.completed_at.$gte)).toBeLessThan(Date.now() - 28 * 86_400_000);

  // US$100 at EC$2.70 + EC$60 + EC$200 = EC$530. Only boardings count, not getting off.
  const kpi = (label) => page.getByText(label, { exact: true }).first().locator('xpath=../..');
  await expect(kpi('Jobs done')).toContainText('3');
  await expect(kpi('Money from jobs')).toContainText('EC$530');
  await expect(kpi('Passengers boarded')).toContainText('3');
  await expect(kpi('Driving alerts')).toContainText('2');
  await expect(kpi('Faults reported')).toContainText('1 of 2 checks found one');
  await expect(kpi('Lost items')).toContainText('1');

  for (const title of ['Jobs done', 'Money from jobs, by client', 'Passengers boarding', 'Boardings by bus', 'Jobs by bus', 'Driving alerts, by driver', 'Faults reported, by bus', 'Inspection checks with a fault, by bus']) {
    await expect(page.getByRole('region', { name: title })).toBeVisible();
  }
  const money = page.getByRole('region', { name: 'Money from jobs, by client' });
  await money.getByText('Show as table').click();
  await expect(money.getByRole('row', { name: /Grand Hotel/ })).toContainText('EC$330');
  await expect(money.getByRole('row', { name: /Spice Tours/ })).toContainText('EC$200');
  await shot(page, 'report-01');

  // The whole report as one Excel file.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  expect((await download).suggestedFilename()).toBe('McSween master report 30 days.xlsx');
});

test('a shorter period asks again; a part that fails to load says so and the rest still shows', async ({ page }) => {
  const queries = await open(page);
  await expect(page.getByText('Jobs done', { exact: true }).first()).toBeVisible();
  await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: '7 days' }).click();
  await expect(page.getByRole('status').filter({ hasText: "Couldn't load lost items" })).toBeVisible();
  const last = queries.filter((q) => q.entity === 'Trip' && q.query?.completed_at).at(-1);
  expect(Date.parse(last.query.completed_at.$gte)).toBeGreaterThan(Date.now() - 8 * 86_400_000);
  await expect(page.getByRole('region', { name: 'Jobs by bus' })).toBeVisible();
});
