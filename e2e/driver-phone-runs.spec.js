import { withAdminBatch } from "./helpers/adminBatchMock.js";
import { test, expect } from '@playwright/test';

// The driver phone has what the bus tablet has: today's runs from the staff
// schedule (with the alert before one leaves and planned stop times), the
// bus's jobs with their steps, and an SOS button that works while driving.
const SHOTS = process.env.TT_SHOT_DIR || '';
const shot = async (page, name, fullPage = false) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); };
test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

// Monday 14 Dec 2026, 4:38 AM in Grenada (UTC-4): the 4:45 AM pickup is 7 minutes away.
const NOW = new Date('2026-12-14T08:38:00Z');
const at = (h, m = 0) => h * 60 + m;
const runStops = (base) => [['fixed:Town', 0], ['pickup:user:jane', 4], ['pickup:user:keisha', 9], ['fixed:Grand Anse', 15]].map(([key, d]) => ({ key, name: key.split(':').pop(), minute: base + d }));
const SCHEDULE = { date: '2026-12-14', day_type: 'weekday', holiday: '', runs: [
  { id: 'to_work:04:45', shift_id: 's1', shift_ids: ['s1', 's2'], shift_name: 'Early / Early late', direction: 'to_work', depart: at(4, 45), arrive: at(5, 5), stops: runStops(at(4, 45)), refs: ['jane'] },
  { id: 'to_work:13:00', shift_id: 's3', shift_ids: ['s3'], shift_name: 'Afternoon', direction: 'to_work', depart: at(13), arrive: at(13, 20), stops: runStops(at(13)), refs: ['keisha'] },
  { id: 'to_home:19:30', shift_id: 's1', shift_ids: ['s1'], shift_name: 'Early', direction: 'to_home', depart: at(19, 30), arrive: at(19, 50), stops: runStops(at(19, 30)), refs: ['jane'] },
] };
const TODAY = {
  buses: [{ id: 'bus-a', name: 'St.George', trip_direction: 'to_work' }],
  bus: { id: 'bus-a', name: 'St.George', trip_direction: 'to_work' },
  route: { id: 'route-a', name: 'St.George', stops: [
    { key: 'fixed:Town', name: 'Town', order: 0, lat: 12.05, lng: -61.75, fixed: true },
    { key: 'pickup:user:jane', name: 'Pickup 1', order: 1, lat: null, lng: null, fixed: false },
    { key: 'pickup:user:keisha', name: 'Pickup 2', order: 2, lat: null, lng: null, fixed: false },
    { key: 'fixed:Grand Anse', name: 'Grand Anse', order: 3, lat: 12.0, lng: -61.78, fixed: true }] },
  pickups: [
    { ref: 'jane', name: 'Jane R.', stop: 'Pickup 1', skipping: false, late: false },
    { ref: 'keisha', name: 'Keisha B.', stop: 'Pickup 2', skipping: false, late: false },
    { ref: 'sam', name: 'Sam P.', stop: 'Pickup 2', skipping: false, late: false }],
  shift: { mine: true, started_at: '2026-12-14T08:20:00Z' }, last_shift: null, notices: [],
  contacts: { dispatch_phone: '+1 473 555 0100', manager_phone: '' },
  workplace: { name: 'Six Senses' }, walkaround: { status: 'passed', created_date: '2026-12-14T08:25:00Z' },
  schedule: SCHEDULE,
  jobs: [{ id: 't1', status: 'scheduled', scheduled_time: '2026-12-14T15:00:00Z', pickup_name: 'Maurice Bishop Airport', pickup_lat: 12.004, pickup_lng: -61.786, dropoff_name: 'Six Senses', passenger_name: 'Mr Lewis', guests: 2, flight_number: 'BA 2157', passenger_phone: '+1 473 555 0144' }],
  sos: false,
};
const ME = { driver: { name: 'Dana Driver', email: 'dana@test.invalid' }, company: { id: 'a', name: 'Six Senses' }, buses: [TODAY.bus] };

async function phone(page, { speed = 0 } = {}) {
  const calls = [];
  const today = structuredClone(TODAY);
  await page.clock.setFixedTime(NOW);
  await page.addInitScript((s) => {
    localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: 'mock-authenticated-session', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: 'test-user' } }));
    let v = s; window.__setSpeed = (x) => { v = x; };
    navigator.geolocation.watchPosition = (ok) => setInterval(() => ok({ coords: { latitude: 12.01, longitude: -61.76, speed: v, accuracy: 5 }, timestamp: Date.now() }), 200);
    navigator.geolocation.clearWatch = (id) => clearInterval(id);
  }, speed);
  await page.route('https://api.mapbox.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/api/**', withAdminBatch(async (route) => {
    const url = route.request().url();
    if (url.includes('/functions/v1/driverPhone')) {
      const body = route.request().postDataJSON();
      calls.push(body);
      if (body.action === 'me') return route.fulfill({ json: ME });
      if (body.action === 'today') return route.fulfill({ json: today });
      if (body.action === 'set_direction') { today.bus.trip_direction = body.direction; return route.fulfill({ json: { ok: true, direction: body.direction } }); }
      if (body.action === 'sos') { today.sos = true; return route.fulfill({ json: { ok: true, incident: { id: 'i1' } } }); }
      if (body.action === 'cancel_sos') { today.sos = false; return route.fulfill({ json: { ok: true } }); }
      if (body.action === 'job_step') {
        const job = today.jobs.find((j) => j.id === body.trip_id);
        if (body.step === 'accept') job.driver_accepted_at = NOW.toISOString(); else job.status = body.step;
        return route.fulfill({ json: { trip: { ...job } } });
      }
      if (body.action === 'messages') return route.fulfill({ json: { messages: [] } });
      return route.fulfill({ json: { ok: true } });
    }
    if (url.includes('/functions/v1/companyAccess')) return route.fulfill({ status: 401, json: { error: 'Company code required', code: 'COMPANY_ACCESS_REQUIRED' } });
    if (url.includes('/functions/v1/entityAccess')) {
      const body = route.request().postDataJSON();
      if (body.entity === 'User') return route.fulfill({ json: { result: { id: 'u1', email: 'dana@test.invalid', full_name: 'Dana Driver', role: 'user' } } });
      return route.fulfill({ json: { result: [] } });
    }
    return route.fulfill({ json: { id: 'test-app', public_settings: { authentication_required: false } } });
  }));
  return calls;
}

test('Today shows the runs, warns before the next one, and narrows the lists to its riders', async ({ page }) => {
  await phone(page);
  await page.goto('/driver-phone');
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole('alert').filter({ hasText: 'Pickup run leaves at 4:45 AM' })).toBeVisible();
  const runs = page.getByRole('region', { name: "Today's runs" });
  await expect(runs.getByRole('listitem')).toHaveCount(3);
  await expect(runs.locator('[aria-current=true]')).toContainText('4:45 AM');
  await shot(page, 'phone-runs', true);

  // Keisha rides the 1 PM run, so she isn't on this one; Sam is on no shift and stays.
  await page.getByRole('button', { name: 'Passenger list' }).click();
  const list = page.getByRole('list', { name: 'Passengers to pick up' });
  await expect(list).toContainText('Jane R.');
  await expect(list).toContainText('Sam P.');
  await expect(list).not.toContainText('Keisha B.');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Bus stops' }).click();
  const stops = page.getByRole('dialog');
  await expect(stops.getByRole('listitem').filter({ hasText: 'Pickup 1' })).toContainText('4:49 AM');
  await expect(stops.getByRole('listitem').filter({ hasText: 'Grand Anse' })).toContainText('5:00 AM');
  await shot(page, 'phone-stop-times');
});

test('a job goes from accepted to completed on the phone', async ({ page }) => {
  const calls = await phone(page);
  await page.goto('/driver-phone');
  const jobs = page.getByRole('region', { name: 'Jobs' });
  await expect(jobs).toContainText('Maurice Bishop Airport → Six Senses', { timeout: 15000 });
  await expect(jobs).toContainText('Flight BA 2157');
  await expect(jobs.getByRole('link', { name: 'To pickup' })).toHaveAttribute('href', /destination=12\.004,-61\.786/);
  await jobs.scrollIntoViewIfNeeded();
  await shot(page, 'phone-jobs');
  for (const [button, step] of [['Accept job', 'accept'], ['On my way', 'on_the_way'], ['Arrived at pickup', 'arrived'], ['Job completed', 'completed']]) {
    await jobs.getByRole('button', { name: button }).click();
    await expect.poll(() => calls.filter((c) => c.action === 'job_step').map((c) => c.step).at(-1)).toBe(step);
  }
  await expect(jobs).toHaveCount(0);
});

test('SOS needs a 2-second hold, and can be cancelled', async ({ page }) => {
  const calls = await phone(page);
  await page.goto('/driver-phone');
  const sos = page.getByRole('button', { name: /^SOS: hold/ });
  await expect(sos).toBeVisible({ timeout: 15000 });
  // A quick tap sends nothing.
  await sos.dispatchEvent('pointerdown');
  await sos.dispatchEvent('pointerup');
  await page.waitForTimeout(2500);
  expect(calls.some((c) => c.action === 'sos')).toBe(false);
  await sos.scrollIntoViewIfNeeded();
  await sos.dispatchEvent('pointerdown');
  await page.waitForTimeout(2300);
  await expect.poll(() => calls.some((c) => c.action === 'sos')).toBe(true);
  const sent = page.getByRole('alert', { name: 'SOS sent' });
  await expect(sent).toBeVisible();
  await expect(sent.getByRole('link', { name: 'Call dispatch' })).toHaveAttribute('href', /^tel:/);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'phone-sos-sent');
  await sent.getByRole('button', { name: 'Cancel SOS (false alarm)' }).click();
  await expect.poll(() => calls.some((c) => c.action === 'cancel_sos')).toBe(true);
  await expect(sent).toHaveCount(0);
});

test('SOS stays on the Driving screen while the bus moves', async ({ page }) => {
  const calls = await phone(page);
  await page.goto('/driver-phone');
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible({ timeout: 15000 });
  await page.evaluate(() => window.__setSpeed(12));
  const driving = page.getByRole('alertdialog');
  await expect(driving.getByRole('heading', { name: 'Driving' })).toBeVisible();
  const sos = driving.getByRole('button', { name: /^SOS: hold/ });
  await expect(sos).toBeVisible();
  await shot(page, 'phone-driving-sos');
  await sos.dispatchEvent('pointerdown');
  await page.waitForTimeout(2300);
  await expect.poll(() => calls.some((c) => c.action === 'sos')).toBe(true);
  await expect(driving.getByRole('alert')).toContainText('SOS sent');
});
