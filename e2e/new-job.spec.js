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

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = dayKey(new Date());
const plusDays = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return dayKey(d); };

// Admin → Jobs with the buses and jobs above; saves are recorded, not sent.
async function open(page, { width = 1440, height = 1000, customFields = null, clients = [] } = {}) {
  const saves = [];
  await page.addInitScript(() => {
    localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: 'isolated-test-session', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: 'test-user' } }));
    localStorage.setItem('tt-map-engine', 'basic');
    localStorage.setItem('tt-jobs-layout', 'timeline');
  });
  await page.route('https://api.mapbox.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/api/**', (r) => {
    const body = r.request().postDataJSON(), url = r.request().url();
    if (customFields && url.includes('/functions/v1/operators')) {
      if (body.action === 'save_fields') { saves.push(body); customFields = body.fields.map((f) => ({ ...f, id: f.id || f.label.toLowerCase().replace(/\W+/g, '_') })); return r.fulfill({ json: { custom_fields: customFields } }); }
      return r.fulfill({ json: { operator: { id: 'op', name: 'Island Transit' }, custom_fields: customFields } });
    }
    if (url.includes('/functions/v1/entityAccess')) {
      if (body.entity === 'User') return r.fulfill({ json: { result: { id: 'admin-test', role: 'admin', full_name: 'Test Admin' } } });
      if (body.entity === 'AdminBootstrap') {
        const lists = { vehicles: buses, places: [], clients, trips, completedTrips: [], routes: [] };
        return r.fulfill({ json: { result: { datasets: Object.fromEntries(body.datasets.map((k) => [k, lists[k] || []])), errors: {} } } });
      }
      if (body.entity === 'Trip' && ['create', 'update', 'bulkCreate'].includes(body.operation)) {
        saves.push(body);
        const made = (d, i) => ({ ...d, id: `new-${saves.length}-${i}` });
        return r.fulfill({ json: { result: body.operation === 'bulkCreate' ? body.data.map(made) : made(body.data, 0) } });
      }
      return r.fulfill({ json: { result: [] } });
    }
    return r.fulfill({ json: { id: 'test-app', public_settings: { authentication_required: false } } });
  });
  await page.setViewportSize({ width, height });
  await page.goto('/admin/trips');
  await expect(page.getByRole('group', { name: 'Day timeline' })).toBeVisible();
  return saves;
}
const dialog = (page) => page.getByRole('dialog');

test('the bus list says which buses are free at the job time, with seats; too many guests is flagged', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'New job' }).click();
  const d = dialog(page);
  await d.getByLabel('Pickup time').fill(`${today}T10:15`);
  await expect(d.getByText('1 of 3 free then')).toHaveAttribute('title', 'From 10:15 AM to 11:45 AM');
  await d.getByRole('combobox', { name: 'Bus and driver' }).click();
  // Each bus reads its seats and whether it's free (shown, and read out as its description).
  await expect(page.getByRole('option', { name: 'Bus 12 · Kofi' })).toHaveAccessibleDescription('30 seats · Busy 10:00 AM–11:00 AM +1');
  await expect(page.getByRole('option', { name: 'Grenville · Ana' })).toHaveAccessibleDescription('15 seats · Busy 9:00 AM–1:00 PM');
  await expect(page.getByRole('option', { name: 'St. Pauls · no driver' })).toHaveAccessibleDescription('15 seats · Free');
  await shot(page, 'nj-free-buses');
  await page.getByRole('option', { name: 'St. Pauls · no driver' }).click();
  // The closed box shows just the bus.
  await expect(d.getByRole('combobox', { name: 'Bus and driver' })).toHaveText('St. Pauls · no driver');
  await d.getByLabel('Guests').fill('18');
  await expect(d.getByText('St. Pauls has 15 seats; this job has 18 guests.')).toBeVisible();
  await d.getByLabel('Guests').fill('12');
  await expect(d.getByText(/has 15 seats/)).toHaveCount(0);
});

test('the flight time fills in the pickup time until it is typed by hand', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'New job' }).click();
  const d = dialog(page);
  // Airport pickup: 30 min after landing.
  await d.getByLabel('Lands at').fill(`${today}T14:05`);
  await expect(d.getByLabel('Pickup time')).toHaveValue(`${today}T14:35`);
  await expect(d.getByText('Set from the flight: 30 min after the flight lands.')).toBeVisible();
  // Airport drop-off: 3 h before it leaves.
  await d.getByRole('group', { name: 'Kind of job' }).getByRole('button', { name: 'Airport drop-off' }).click();
  await expect(d.getByLabel('Pickup time')).toHaveValue(`${today}T11:05`);
  await expect(d.getByLabel('Finished by')).toHaveValue(`${today}T12:35`);
  // Typed by hand: the flight no longer moves it, and offers its time instead.
  await d.getByLabel('Pickup time').fill(`${today}T10:30`);
  await d.getByLabel('Departs at').fill(`${today}T16:00`);
  await expect(d.getByLabel('Pickup time')).toHaveValue(`${today}T10:30`);
  await d.getByRole('button', { name: 'Use 1:00 PM' }).click();
  await expect(d.getByLabel('Pickup time')).toHaveValue(`${today}T13:00`);
  await d.getByLabel('Departs at').fill(`${today}T17:00`);
  await expect(d.getByLabel('Pickup time')).toHaveValue(`${today}T14:00`);
});

test('tapping an empty spot on a bus row starts a job on that bus at that time', async ({ page }) => {
  await open(page);
  const timeline = page.getByRole('group', { name: 'Day timeline' });
  // Whichever of these hour labels isn't hidden behind the Now tag.
  const label = (await timeline.getByText('8 AM', { exact: true }).count()) ? '8 AM' : '12 PM';
  const hourBox = await timeline.getByText(label, { exact: true }).boundingBox();
  const row = await page.getByRole('region', { name: 'St. Pauls' }).boundingBox();
  await page.mouse.move(hourBox.x + hourBox.width / 2 + 3, row.y + row.height / 2);
  await expect(timeline.getByText(`+ ${label.replace(' ', ':00 ')}`)).toBeVisible();
  await shot(page, 'nj-tap-timeline');
  await page.mouse.click(hourBox.x + hourBox.width / 2 + 3, row.y + row.height / 2);
  const d = dialog(page);
  await expect(d.getByRole('heading', { name: 'New job' })).toBeVisible();
  await expect(d.getByRole('combobox', { name: 'Bus and driver' })).toHaveText('St. Pauls · no driver');
  await expect(d.getByLabel('Pickup time')).toHaveValue(`${today}T${label === '8 AM' ? '08' : '12'}:00`);
});

test('a job makes its return trip and a copy on another day; nothing about how it went comes along', async ({ page }) => {
  const saves = await open(page);
  // The airport drop-off (Grand Hotel → airport) comes back as an airport pickup.
  await page.getByRole('region', { name: 'Bus 12' }).getByRole('button', { name: /Airport drop-off/ }).click();
  await dialog(page).getByRole('button', { name: 'Make the return trip' }).click();
  let d = dialog(page);
  await expect(d.getByRole('heading', { name: 'Return trip' })).toBeVisible();
  await expect(d.getByRole('group', { name: 'Kind of job' }).getByRole('button', { name: 'Airport pickup' })).toHaveAttribute('aria-pressed', 'true');
  await expect(d.getByLabel('Pickup time')).toHaveValue('');
  await expect(d.getByLabel('Flight number')).toHaveValue('');
  await d.getByLabel('Flight number').fill('BW 457');
  await d.getByLabel('Lands at').fill(`${plusDays(7)}T15:10`);
  await expect(d.getByLabel('Pickup time')).toHaveValue(`${plusDays(7)}T15:40`);
  await d.getByRole('button', { name: 'Create job' }).click();
  await expect(d).toBeHidden();
  const back = saves.at(-1);
  expect(back.operation).toBe('create');
  expect(back.data).toMatchObject({ job_type: 'airport_pickup', pickup_name: 'Maurice Bishop Airport', dropoff_name: 'Grand Hotel', vehicle_id: 'bus', guests: 2, flight_number: 'BW 457', status: 'scheduled', notes: '' });

  // The completed airport pickup copies to tomorrow, same time, as a new scheduled job.
  await page.getByRole('region', { name: 'Bus 12' }).getByRole('button', { name: /Airport pickup/ }).click();
  await dialog(page).getByRole('button', { name: 'Copy to another day' }).click();
  d = dialog(page);
  await expect(d.getByRole('heading', { name: 'Copy of a job' })).toBeVisible();
  await expect(d.getByLabel('Pickup time')).toHaveValue(`${plusDays(1)}T07:30`);
  await d.getByRole('button', { name: 'Create job' }).click();
  await expect(d).toBeHidden();
  const copy = saves.at(-1);
  expect(copy.operation).toBe('create');
  expect(copy.data).toMatchObject({ job_type: 'airport_pickup', pickup_name: 'Maurice Bishop Airport', dropoff_name: 'Grand Hotel', flight_number: 'AA 1234', guests: 3, price: 60, currency: 'USD', status: 'scheduled' });
  expect(copy.data.completed_at).toBeUndefined();
  expect(copy.data.id).toBeUndefined();
  // A hotel tour already comes back, so it has no return trip.
  await page.getByRole('region', { name: 'Grenville' }).getByRole('button', { name: /Hotel tour/ }).click();
  await expect(dialog(page).getByRole('button', { name: 'Copy to another day' })).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: 'Make the return trip' })).toHaveCount(0);
});

test('repeat makes the same job on the chosen weekdays when saved', async ({ page }) => {
  const saves = await open(page);
  await page.getByRole('region', { name: 'Grenville' }).getByRole('button', { name: /Staff run/ }).click();
  const d = dialog(page);
  await d.getByRole('switch', { name: 'Repeat this job' }).click();
  await d.getByRole('button', { name: 'Weekdays' }).click();
  await d.getByLabel('Until').fill(plusDays(14));
  // Weekdays from tomorrow to two weeks today.
  let expected = 0;
  for (let i = 1; i <= 14; i += 1) { const w = new Date(`${plusDays(i)}T12:00:00`).getDay(); if (w >= 1 && w <= 5) expected += 1; }
  await expect(d.getByText(new RegExp(`^Also makes ${expected} more jobs, `))).toBeVisible();
  await shot(page, 'nj-repeat');
  await d.getByRole('button', { name: 'Save changes' }).click();
  await expect(d).toBeHidden();
  const [update, bulk] = saves.slice(-2);
  expect(update.operation).toBe('update');
  expect(bulk.operation).toBe('bulkCreate');
  expect(bulk.data).toHaveLength(expected);
  for (const c of bulk.data) {
    const at = new Date(c.scheduled_time);
    expect([at.getHours(), at.getMinutes(), at.getDay() >= 1 && at.getDay() <= 5]).toEqual([17, 0, true]);
    expect(c).toMatchObject({ status: 'scheduled', vehicle_id: 'bus2', pickup_name: 'Grand Hotel', dropoff_name: 'Grenville', guests: 14 });
  }
  await expect(page.getByRole('region', { name: /Notifications/ }).getByText(`Also ${expected} more jobs on the days you chose.`)).toBeVisible();
});

test("the office's own job fields show in the job form, and a required one must be filled in", async ({ page }) => {
  const saves = await open(page, { customFields: [
    { id: 'child_seat', label: 'Child seat', type: 'yes_no', place: 'job', required: true, options: [] },
    { id: 'room', label: 'Room number', type: 'text', place: 'job', required: false, options: [] },
    { id: 'desk', label: 'Front desk note', type: 'text', place: 'passenger', required: false, options: [] },
  ] });
  await page.getByRole('region', { name: 'Grenville' }).getByRole('button', { name: /Staff run/ }).click();
  const d = dialog(page);
  await expect(d.getByLabel('Front desk note')).toHaveCount(0);
  const save = d.getByRole('button', { name: 'Save changes' });
  await expect(save).toBeDisabled();
  await d.getByLabel('Child seat *').selectOption('yes');
  await d.getByLabel('Room number').fill('214');
  await expect(save).toBeEnabled();
  await shot(page, 'nj-custom-fields');
  await save.click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0].data.custom_values).toEqual({ child_seat: true, room: '214' });
});

test("an admin adds the office's own fields in Settings", async ({ page }) => {
  const saves = await open(page, { customFields: [] });
  await page.goto('/admin/profile');
  const card = page.getByRole('region', { name: 'Your own fields' });
  const passengers = card.getByRole('group', { name: 'Passengers', exact: true });
  const jobs = card.getByRole('group', { name: 'Jobs', exact: true });
  await passengers.getByRole('button', { name: 'Add a passenger field' }).click();
  const save = card.getByRole('button', { name: 'Save fields' });
  await expect(save).toBeDisabled();
  await passengers.getByLabel('Name').fill('Room number');
  await passengers.getByRole('switch', { name: 'Must be filled in' }).click();
  await jobs.getByRole('button', { name: 'Add a job field' }).click();
  await jobs.getByLabel('Name').fill('Vehicle size');
  await jobs.getByLabel('Kind').selectOption('list');
  await expect(save).toBeDisabled();
  await jobs.getByLabel('Choices, separated by commas').fill('Small, Large');
  await shot(page, 'custom-fields-setting');
  await save.click();
  await expect(card.getByRole('status')).toHaveText(/Saved/);
  expect(saves.at(-1).fields).toEqual([
    { id: '', label: 'Room number', type: 'text', place: 'passenger', required: true, options: [] },
    { id: '', label: 'Vehicle size', type: 'list', place: 'job', required: false, options: ['Small', 'Large'] },
  ]);
});

test("a client's price list fills in the price until one is typed", async ({ page }) => {
  await open(page, { clients: [{ id: 'grand', name: 'Grand Hotel Group', kind: 'hotel', currency: 'USD', prices: { staff_run: 45, transfer: 30 } }] });
  await page.getByRole('region', { name: 'Grenville' }).getByRole('button', { name: /Staff run/ }).click();
  const d = dialog(page);
  await d.getByRole('combobox', { name: 'Client' }).click();
  await page.getByRole('option', { name: 'Grand Hotel Group' }).click();
  await expect(d.getByLabel('Price')).toHaveValue('45');
  await expect(d.getByText("From the client's price list")).toBeVisible();
  await d.getByRole('button', { name: 'Transfer', exact: true }).click();
  await expect(d.getByLabel('Price')).toHaveValue('30');
  // No price for tours: the list price goes, and a typed price stays.
  await d.getByRole('button', { name: 'Hotel tour', exact: true }).click();
  await expect(d.getByLabel('Price')).toHaveValue('');
  await d.getByLabel('Price').fill('120');
  await d.getByRole('button', { name: 'Transfer', exact: true }).click();
  await expect(d.getByLabel('Price')).toHaveValue('120');
  await expect(d.getByText("From the client's price list")).toHaveCount(0);
});
