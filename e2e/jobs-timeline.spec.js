import { test, expect } from '@playwright/test';

// Admin → Jobs → Day board as a timeline: a row per bus, the day's hours
// across, each job a block that opens it. The list is one tap away and the
// choice is remembered.
const SHOTS = process.env.TT_SHOT_DIR || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const at = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };

const buses = [
  { id: 'bus', name: 'Bus 12', company_id: 'a', company_name: 'Island Transit Co.', driver_name: 'Kofi', status: 'idle', type: 'bus', capacity: 30 },
  { id: 'bus2', name: 'Grenville', company_id: 'a', company_name: 'Island Transit Co.', driver_name: 'Ana', status: 'idle', type: 'bus', capacity: 15 },
  { id: 'bus3', name: 'St. Pauls', company_id: 'a', company_name: 'Island Transit Co.', status: 'idle', type: 'bus', capacity: 15 },
];
const trips = [
  { id: 'j1', job_type: 'airport_pickup', vehicle_id: 'bus', vehicle_name: 'Bus 12', scheduled_time: at(7, 30), status: 'completed', completed_at: at(8, 20), pickup_name: 'Maurice Bishop Airport', dropoff_name: 'Grand Hotel', flight_number: 'AA 1234', guests: 3, client_name: 'Grand Hotel Group', price: 60, currency: 'USD' },
  { id: 'j2', job_type: 'transfer', vehicle_id: 'bus', vehicle_name: 'Bus 12', scheduled_time: at(10, 0), status: 'on_the_way', pickup_name: 'Grand Hotel', dropoff_name: "St. George's", guests: 6 },
  { id: 'j3', job_type: 'airport_dropoff', vehicle_id: 'bus', vehicle_name: 'Bus 12', scheduled_time: at(10, 30), status: 'scheduled', pickup_name: 'Grand Hotel', dropoff_name: 'Maurice Bishop Airport', flight_number: 'BW 456', guests: 2 },
  { id: 'j4', job_type: 'hotel_tour', vehicle_id: 'bus2', vehicle_name: 'Grenville', scheduled_time: at(9, 0), status: 'arrived', pickup_name: 'Grand Hotel', dropoff_name: 'Grand Etang', guests: 12 },
  { id: 'j5', job_type: 'staff_run', vehicle_id: 'bus2', vehicle_name: 'Grenville', scheduled_time: at(17, 0), status: 'scheduled', pickup_name: 'Grand Hotel', dropoff_name: 'Grenville', guests: 14 },
  { id: 'j6', job_type: 'transfer', scheduled_time: at(18, 30), status: 'scheduled', pickup_name: 'Grand Hotel', dropoff_name: 'Grand Anse', guests: 4 },
];

async function open(page, { width = 1440, height = 1000, layout } = {}) {
  await page.addInitScript((saved) => {
    localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: 'isolated-test-session', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: 'test-user' } }));
    localStorage.setItem('tt-map-engine', 'basic');
    if (saved) localStorage.setItem('tt-jobs-layout', saved);
  }, layout || '');
  await page.route('https://api.mapbox.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/api/**', (r) => {
    const body = r.request().postDataJSON(), url = r.request().url();
    if (url.includes('/functions/v1/entityAccess')) {
      if (body.entity === 'User') return r.fulfill({ json: { result: { id: 'admin-test', role: 'admin', full_name: 'Test Admin' } } });
      if (body.entity === 'AdminBootstrap') {
        const lists = { vehicles: buses, places: [], clients: [], trips, completedTrips: [], routes: [] };
        return r.fulfill({ json: { result: { datasets: Object.fromEntries(body.datasets.map((k) => [k, lists[k] || []])), errors: {} } } });
      }
      return r.fulfill({ json: { result: [] } });
    }
    return r.fulfill({ json: { id: 'test-app', public_settings: { authentication_required: false } } });
  });
  await page.setViewportSize({ width, height });
  await page.goto('/admin/trips');
}

test('the day board is a timeline: a row per bus, overlapping jobs stacked, a job opens on tap', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);
  const timeline = page.getByRole('group', { name: 'Day timeline' });
  await expect(timeline).toBeVisible();
  // Rows: jobs not on a bus first, then each bus, with how many jobs.
  const rows = timeline.getByRole('region');
  await expect(rows).toHaveText([/Not given to a bus\s*1 job/, /Bus 12\s*Kofi\s*3 jobs/, /Grenville\s*Ana\s*2 jobs/, /St\. Pauls\s*Free/]);
  const bus12 = page.getByRole('region', { name: 'Bus 12' });
  await expect(bus12.getByRole('button')).toHaveCount(3);
  // The two jobs that overlap on Bus 12 sit one above the other and say so.
  const transfer = bus12.getByRole('button', { name: /Transfer, Grand Hotel → St\. George's.*On the way, overlaps another job$/ });
  const dropoff = bus12.getByRole('button', { name: /Airport drop-off, Grand Hotel → Maurice Bishop Airport, 2 guests · Flight BW 456, Scheduled, overlaps another job$/ });
  const [a, b] = [await transfer.boundingBox(), await dropoff.boundingBox()];
  expect(b.y).toBeGreaterThan(a.y + a.height - 1);
  expect(b.x).toBeGreaterThan(a.x);
  // A longer job is a longer block: the hotel tour (4 h) against the 1 h transfer.
  const tour = page.getByRole('region', { name: 'Grenville' }).getByRole('button', { name: /Hotel tour/ });
  expect((await tour.boundingBox()).width).toBeGreaterThan(a.width * 2);
  await expect(bus12.getByText('Flight AA 1234')).toHaveCount(1);
  await shot(page, 'jt-01-desktop');

  // A block opens its job.
  await transfer.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a job under the red now line still opens', async ({ page }) => {
  // A tap lands in the middle of a block. Pin the clock to the middle of the
  // 10:30 to 12:00 airport drop-off, so the now line crosses that very spot.
  const now = new Date(); now.setHours(11, 15, 0, 0);
  await page.clock.setFixedTime(now);
  await open(page);
  await page.getByRole('region', { name: 'Bus 12' }).getByRole('button', { name: /Airport drop-off/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('the list is one tap away and the choice is remembered; phones start on the list', async ({ page }) => {
  await open(page);
  await page.getByRole('group', { name: 'Board layout' }).getByRole('button', { name: 'List' }).click();
  await expect(page.getByRole('group', { name: 'Day timeline' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Bus 12' })).toContainText('Maurice Bishop Airport');
  await page.reload();
  await expect(page.getByRole('region', { name: 'Bus 12' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Day timeline' })).toHaveCount(0);
  // A status tile shows those jobs as a list, whatever the layout.
  await page.getByRole('group', { name: 'Board layout' }).getByRole('button', { name: 'Timeline' }).click();
  await expect(page.getByRole('group', { name: 'Day timeline' })).toBeVisible();
  await page.getByRole('button', { name: /^Scheduled/ }).click();
  await expect(page.getByRole('group', { name: 'Day timeline' })).toHaveCount(0);
});

test('on a phone: the list first, and the timeline scrolls inside its box', async ({ page }) => {
  await open(page, { width: 390, height: 844 });
  await expect(page.getByRole('region', { name: 'Bus 12' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Day timeline' })).toHaveCount(0);
  await page.getByRole('group', { name: 'Board layout' }).getByRole('button', { name: 'Timeline' }).click();
  await expect(page.getByRole('group', { name: 'Day timeline' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await shot(page, 'jt-02-phone');
});
