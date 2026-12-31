import { test, expect } from '@playwright/test';
import { withAdminBatch } from './helpers/adminBatchMock.js';
import { mockFleet } from './helpers/fleetFixture.js';
import { hotelMonth } from '../base44/shared/hotelReport.ts';

// Staff schedule: the admin sets shifts and puts staff on them, staff see
// their bus times, and the driver tablet shows today's runs with stop times.
const SHOTS = process.env.TT_SHOT_DIR || '';
const shot = async (page, name, fullPage = true) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); };

// Monday 14 Dec 2026, 10:54 in Grenada (UTC-4).
const NOW = new Date('2026-12-14T14:54:00Z');
const at = (h, m = 0) => h * 60 + m;

// ---------- admin ----------

const stops = (list) => list.map(([key, name, auto, riders = []]) => ({ key, name, auto, minute: auto, riders }));
function adminData() {
  const morning = {
    id: 's1', name: 'Morning', company_id: 'a', workplace_id: 'w1', workplace_name: 'Spice Bay Resort', active: true,
    times: { weekday: { pickup: '06:18', dropoff: '15:10' }, holiday: { pickup: '07:18', dropoff: '' } },
    runs: { to_work: { vehicle_id: 'bus-1', vehicle_name: 'White bus', adjust: {} }, to_home: { vehicle_id: 'bus-1', vehicle_name: 'White bus', adjust: {} } },
  };
  const evening = {
    id: 's2', name: 'Evening', company_id: 'a', workplace_id: 'w1', workplace_name: 'Spice Bay Resort', active: true,
    times: { weekday: { pickup: '14:15', dropoff: '' }, holiday: null },
    runs: { to_work: { vehicle_id: 'bus-2', vehicle_name: 'Blue bus', adjust: {} }, to_home: { vehicle_id: '', vehicle_name: '', adjust: {} } },
  };
  const toWork = { depart: at(6, 18), arrive: at(6, 50), speed_kmh: 32, stops: stops([
    ['fixed:Gouyave', 'Gouyave', at(6, 18)], ['pickup:user:ann', 'Pickup 1', at(6, 24), ['Ann Lee', 'Ben Cole']],
    ['fixed:Grand Roy', 'Grand Roy', at(6, 31)], ['pickup:contact:cara', 'Pickup 2', at(6, 37), ['Cara Diaz']], ['fixed:Concord', 'Concord', at(6, 42)]]) };
  const toHome = { depart: at(15, 10), arrive: at(15, 44), speed_kmh: 32, stops: stops([
    ['fixed:Concord', 'Concord', at(15, 18)], ['pickup:contact:cara', 'Pickup 2', at(15, 23), ['Cara Diaz']], ['fixed:Grand Roy', 'Grand Roy', at(15, 29)],
    ['pickup:user:ann', 'Pickup 1', at(15, 36), ['Ann Lee', 'Ben Cole']], ['fixed:Gouyave', 'Gouyave', at(15, 44)]]) };
  const holidays = (year) => [
    { date: `${year}-01-01`, name: "New Year's Day" }, { date: `${year}-02-07`, name: 'Independence Day' },
    { date: `${year}-05-01`, name: 'Labour Day' }, { date: `${year}-12-25`, name: 'Christmas Day' }, { date: `${year}-12-26`, name: 'Boxing Day' }];
  return {
    company: { id: 'a', name: 'Spice Bay Resort' },
    companies: [{ id: 'a', name: 'Spice Bay Resort' }, { id: 'b', name: 'Harbour Hotel' }],
    shifts: [morning, evening],
    previews: {
      s1: { to_work: { weekday: toWork, holiday: { ...toWork, stops: toWork.stops.map((s) => ({ ...s, auto: s.auto + 60, minute: s.minute + 60 })), depart: at(7, 18), arrive: at(7, 50) } }, to_home: { weekday: toHome } },
      s2: { to_work: { weekday: { no_road: true, depart: at(14, 15), arrive: null, stops: [] } }, to_home: {} },
    },
    people: [
      { key: 'user:ann', name: 'Ann Lee', bus_name: 'White bus', has_pickup: true, days: { 1: 's1', 2: 's1', 3: 's1', 4: 's1', 5: 's1' }, dates: { '2026-12-24': 'off' } },
      { key: 'user:ben', name: 'Ben Cole', bus_name: 'White bus', has_pickup: true, days: { 1: 's1', 2: 's2', 3: 's2' } },
      { key: 'contact:cara', name: 'Cara Diaz', bus_name: 'White bus', has_pickup: true, days: { 1: 's1' } },
      { key: 'user:dev', name: 'Dev Persaud', bus_name: '', has_pickup: false, days: {} },
    ],
    buses: [{ id: 'bus-1', name: 'White bus', route_id: 'r1' }, { id: 'bus-2', name: 'Blue bus', route_id: '' }],
    notices: [{ key: 'user:ben', name: 'Ben Cole', first: false, changes: ['Tue 15 Dec: Evening', 'Wed 16 Dec: Evening'], count: 2 }, { key: 'user:dev', name: 'Dev Persaud', first: true, changes: [], count: 5 }],
    workplaces: [{ id: 'w1', name: 'Spice Bay Resort' }],
    holidays: { changes: [{ id: 'h1', date: '2026-12-24', name: 'Christmas Eve', kind: 'extra' }], years: [2026, 2027].map((year) => ({ year, built_in: holidays(year), effective: [...holidays(year).map((h) => ({ ...h, built_in: true })), ...(year === 2026 ? [{ date: '2026-12-24', name: 'Christmas Eve', built_in: false }] : [])] })) },
  };
}

async function admin(page, extra = {}) {
  const calls = [];
  const data = { ...adminData(), ...extra };
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(() => { localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: 'mock-authenticated-session', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: 'test-user' } })); });
  await page.route('https://api.mapbox.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route(/basemaps|cartocdn/, (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/api/**', withAdminBatch(async (route) => {
    const url = route.request().url();
    if (url.includes('/functions/v1/staffSchedule')) {
      const body = route.request().postDataJSON() || {};
      calls.push(body);
      if (body.action === 'save_assignment') return route.fulfill({ json: { ok: true, days: body.days } });
      if (body.action === 'save_date') {
        const person = data.people.find((p) => p.key === body.person_key);
        person.dates = { ...(person.dates || {}) };
        if (body.shift_id) person.dates[body.date] = body.shift_id; else delete person.dates[body.date];
        return route.fulfill({ json: { ok: true, days: person.days, dates: person.dates } });
      }
      if (body.action === 'notify_staff') { data.notices = []; return route.fulfill({ json: { ok: true, sent: 1, no_phone: 1, ...data } }); }
      if (body.action === 'suggest') {
        return route.fulfill({ json: { stops: [
          { key: 'fixed:Gouyave', name: 'Gouyave', planned: at(6, 18), auto: at(6, 18), usual: null, trips: 0, adjust: null },
          { key: 'pickup:user:ann', name: 'Pickup 1', planned: at(6, 24), auto: at(6, 24), usual: at(6, 28), trips: 9, adjust: 4 },
          { key: 'fixed:Grand Roy', name: 'Grand Roy', planned: at(6, 31), auto: at(6, 31), usual: null, trips: 0, adjust: null },
          { key: 'pickup:contact:cara', name: 'Pickup 2', planned: at(6, 37), auto: at(6, 37), usual: at(6, 37), trips: 6, adjust: 0 },
          { key: 'fixed:Concord', name: 'Concord', planned: at(6, 42), auto: at(6, 42), usual: null, trips: 0, adjust: null }] } });
      }
      if (body.action === 'bus_week') {
        const run = (shift, direction, base, names) => ({ id: shift + ':' + direction, shift_name: shift, direction, depart: base, arrive: base + 32,
          stops: [['Gouyave', 0, []], ['Pickup 1', 6, names], ['Grand Roy', 13, []], ['Pickup 2', 19, ['Cara Diaz']], ['Concord', 24, []]].map(([name, d, riders]) => ({ name, minute: base + d, riders })) });
        const days = Array.from({ length: 7 }, (_, i) => {
          const date = new Date(Date.parse('2026-12-14T12:00:00Z') + i * 86400000).toISOString().slice(0, 10);
          const weekend = i >= 6;
          return { date, day_type: weekend ? 'holiday' : 'weekday', holiday: '', runs: [run('Morning', 'to_work', at(weekend ? 7 : 6, 18), ['Ann Lee', 'Ben Cole']), run('Morning', 'to_home', at(weekend ? 14 : 15, 10), ['Ann Lee', 'Ben Cole'])] };
        });
        return route.fulfill({ json: { bus: { id: body.bus_id, name: 'White bus' }, route_name: 'Gouyave to Concord', no_road: false, from: body.from, days } });
      }
      if (body.action === 'month_report') {
        // Two weeks of real-looking taps on the White bus, worked out by the real report code.
        const taps = [];
        for (let d = 1; d <= 14; d++) {
          const date = `${body.month}-${String(d).padStart(2, '0')}`;
          const late = d % 5 === 0 ? 22 : d % 3;
          for (let i = 0; i < 9; i++) taps.push({ vehicle_id: 'bus-1', company_id: 'a', status: 'boarded', person_key: 'user:' + i, boarded_at: new Date(Date.parse(date + 'T10:18:00Z') + (late + i) * 60000).toISOString() });
        }
        const report = hotelMonth({ month: body.month, buses: data.buses, shifts: data.shifts, taps,
          exceptions: [{ kind: 'no_show', person_ref: 'user:ben', person_name: 'Ben Cole', at: `${body.month}-03T10:20:00Z` }],
          incidents: [{ type: 'breakdown', vehicle_name: 'White bus', occurred_at: `${body.month}-09T11:00:00Z`, details: 'Flat tyre near Grand Roy, spare bus sent.' }],
          cases: [5, 5, 4, 5, 3].map((rating, i) => ({ kind: 'feedback', rating, vehicle_id: 'bus-1', vehicle_name: 'White bus', created_date: `${body.month}-0${i + 2}T11:00:00Z`, details: i === 4 ? 'Bus came a bit late but the driver was kind.' : '' })),
          driverShifts: [{ vehicle_id: 'bus-1', driver_name: 'Kevin Thomas', started_at: `${body.month}-01T09:00:00Z` }] });
        return route.fulfill({ json: { company: data.company, report, settings: data.reportSettings || { email: '', auto: false, last_sent: '' } } });
      }
      if (body.action === 'email_month_report') return route.fulfill({ json: { ok: true } });
      if (body.action === 'home_layout') return route.fulfill({ json: { staff_home: body.sections } });
      if (body.action === 'report_settings') { data.reportSettings = { email: body.email, auto: body.auto, last_sent: '' }; return route.fulfill({ json: { settings: data.reportSettings } }); }
      if (body.action === 'save_shift') {
        data.shifts = data.shifts.map((s) => (s.id === body.shift.id ? body.shift : s));
        return route.fulfill({ json: data });
      }
      return route.fulfill({ json: data });
    }
    if (url.includes('/functions/v1/entityAccess')) {
      const body = route.request().postDataJSON() || {};
      const me = { id: 'admin', role: 'admin', email: 'admin@test.local', full_name: 'Ada Admin' };
      if (body.entity === 'User' && (body.id === 'me' || body.operation === 'get')) return route.fulfill({ json: { result: me } });
      return route.fulfill({ json: { result: [] } });
    }
    return route.fulfill({ json: [] });
  }));
  return calls;
}

test.describe('admin', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('shifts show worked-out stop times that can be nudged and saved', async ({ page }) => {
    const calls = await admin(page);
    await page.goto('/admin/staff-schedule');
    const pickup = page.getByRole('region', { name: 'Pickup run stop times' }).first();
    await expect(pickup).toContainText('Leaves 6:18 AM', { timeout: 15000 });
    await expect(pickup).toContainText('2 riders');
    await expect(page.getByText("This bus's route has no drawn road yet")).toBeVisible();
    await expect(page.getByRole('region', { name: 'Evening' })).toContainText('Leaves 2:15 PM');
    await shot(page, 'schedule-admin-shifts');

    await page.getByRole('button', { name: '1 minute later at Grand Roy' }).first().click();
    await page.getByRole('button', { name: '1 minute later at Grand Roy' }).first().click();
    await expect(pickup).toContainText('+2 min from calculated');
    await page.getByRole('button', { name: 'Save stop times' }).click();
    await expect.poll(() => calls.find((c) => c.action === 'save_shift')?.shift?.runs?.to_work?.adjust).toEqual({ 'fixed:Grand Roy': 2 });
  });

  test('each staff member gets a shift per day of the week', async ({ page }) => {
    const calls = await admin(page);
    await page.goto('/admin/staff-schedule');
    await page.getByRole('button', { name: /^Staff/ }).first().click();
    const dev = page.getByLabel('Dev Persaud, Mon');
    await expect(dev).toHaveValue('');
    await dev.selectOption({ label: 'Evening' });
    await expect.poll(() => calls.find((c) => c.action === 'save_assignment')).toMatchObject({ person_key: 'user:dev', days: { 1: 's2' } });
    await page.getByRole('row', { name: /Dev Persaud/ }).getByRole('button', { name: 'Mon → Sat' }).click();
    await expect(page.getByLabel('Dev Persaud, Fri')).toHaveValue('s2');
    await shot(page, 'schedule-admin-staff');

    await page.getByRole('button', { name: /^Holidays/ }).first().click();
    await expect(page.getByText('Independence Day').first()).toBeVisible();
    await expect(page.getByText('Christmas Eve')).toBeVisible();
    await shot(page, 'schedule-admin-holidays');
  });

  test('one person can be on a different shift, or off, for a single date', async ({ page }) => {
    const calls = await admin(page);
    await page.goto('/admin/staff-schedule');
    await page.getByRole('button', { name: /^Staff/ }).first().click();
    await page.getByRole('button', { name: 'Dates for Ann Lee' }).click();
    const dialog = page.getByRole('dialog', { name: 'Dates for Ann Lee' });
    const list = dialog.getByRole('list', { name: 'Changed dates' });
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await expect(list).toContainText('Day off');
    await expect(list).toContainText('Usually Morning');
    await dialog.getByLabel('Date', { exact: true }).fill('2026-12-19');
    await dialog.getByLabel('Shift that day').selectOption({ label: 'Evening' });
    await expect(dialog).toContainText('Usually that day: Off');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect.poll(() => calls.find((c) => c.action === 'save_date')).toMatchObject({ person_key: 'user:ann', date: '2026-12-19', shift_id: 's2' });
    await expect(list.getByRole('listitem')).toHaveCount(2);
    await expect(list.getByRole('listitem').first()).toContainText('Evening');
    await shot(page, 'schedule-admin-dates', false);
    await dialog.getByRole('button', { name: 'Remove change on Thu, 24 Dec 2026' }).click();
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Dates for Ann Lee' })).toContainText('Dates · 1');
  });

  test('staff whose times changed are told with one press', async ({ page }) => {
    const calls = await admin(page);
    await page.goto('/admin/staff-schedule');
    const bar = page.getByRole('region', { name: 'Staff to tell' });
    await expect(bar).toContainText('Bus times changed for 2 staff members', { timeout: 15000 });
    await bar.getByRole('button', { name: 'Show who' }).click();
    await expect(bar).toContainText('Tue 15 Dec: Evening · Wed 16 Dec: Evening');
    await expect(bar).toContainText('First bus times');
    await shot(page, 'schedule-admin-tell-staff', false);
    await bar.getByRole('button', { name: 'Tell staff' }).click();
    await expect.poll(() => calls.some((c) => c.action === 'notify_staff')).toBe(true);
    // Exact: the pop-up also puts a hidden copy ("Notification Told 1 …") in a
    // screen-reader announcement for about a second, which a loose match also finds.
    await expect(page.getByText('Told 1 staff member by phone alert', { exact: true })).toBeVisible();
    await expect(bar).toHaveCount(0);
  });

  test('real boarding times can replace the worked-out ones', async ({ page }) => {
    const calls = await admin(page);
    await page.goto('/admin/staff-schedule');
    const pickup = page.getByRole('region', { name: 'Pickup run stop times' }).first();
    await pickup.getByRole('button', { name: 'Check real times' }).click();
    await expect.poll(() => calls.find((c) => c.action === 'suggest')).toMatchObject({ shift_id: 's1', direction: 'to_work', day_type: 'weekday' });
    await expect(pickup).toContainText('1 stop usually differs from the planned time.');
    await expect(pickup).toContainText('Usually 6:28 AM (9 trips) · 4 min later than planned');
    await expect(pickup).toContainText('Usually 6:37 AM (6 trips) · matches');
    await shot(page, 'schedule-admin-real-times', false);
    await pickup.getByRole('button', { name: 'Use real times' }).click();
    await expect(pickup).toContainText('+4 min from calculated');
    await expect(pickup).toContainText('Every stop with enough boarding taps matches its time.');
    await page.getByRole('button', { name: 'Save stop times' }).click();
    await expect.poll(() => calls.find((c) => c.action === 'save_shift')?.shift?.runs?.to_work?.adjust).toEqual({ 'pickup:user:ann': 4 });
  });

  test('a bus timetable for the week opens ready to print', async ({ page }) => {
    const calls = await admin(page);
    await page.goto('/admin/staff-schedule');
    await page.getByRole('button', { name: 'Print timetable' }).click();
    const sheet = page.getByRole('dialog', { name: 'Print timetable' });
    await expect(sheet.getByRole('heading', { name: 'White bus timetable' })).toBeVisible({ timeout: 15000 });
    await expect.poll(() => calls.find((c) => c.action === 'bus_week')).toMatchObject({ bus_id: 'bus-1', from: '2026-12-14' });
    await expect(sheet).toContainText('Monday 14 December');
    await expect(sheet).toContainText('Ann Lee, Ben Cole');
    await expect(sheet.getByRole('table')).toHaveCount(14);
    await shot(page, 'schedule-admin-print', false);
    await page.emulateMedia({ media: 'print' });
    await expect(sheet.getByRole('button', { name: 'Print' })).toBeHidden();
    if (SHOTS) await page.pdf({ path: `${SHOTS}/schedule-bus-timetable.pdf`, format: 'A4' }).catch(() => {});
    await page.emulateMedia({ media: 'screen' });
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toHaveCount(0);
  });

  test('a new shift asks for bus times per kind of day and a bus for each run', async ({ page }) => {
    const calls = await admin(page);
    await page.goto('/admin/staff-schedule');
    await page.getByRole('button', { name: /New shift/ }).first().click();
    const dialog = page.getByRole('dialog', { name: 'New shift' });
    await expect(dialog.getByLabel('Pickup run bus')).toBeVisible();
    await expect(dialog.getByLabel('Drop-off run bus')).toBeVisible();
    // Bus times: Monday to Saturday, and Sundays with public holidays.
    await dialog.getByLabel('Name').fill('Early, out 7:30 PM');
    await dialog.getByRole('checkbox', { name: 'Mon–Sat' }).check();
    await dialog.getByLabel('Mon–Sat pickup leaves').fill('04:45');
    await dialog.getByLabel('Mon–Sat drop-off leaves').fill('19:30');
    await dialog.getByLabel('Pickup run bus').selectOption({ label: 'White bus' });
    await dialog.getByLabel('Drop-off run bus').selectOption({ label: 'White bus' });
    await shot(page, 'schedule-admin-new-shift', false);
    await dialog.getByRole('button', { name: 'Save shift' }).click();
    await expect.poll(() => calls.find((c) => c.action === 'save_shift')?.shift).toMatchObject({ name: 'Early, out 7:30 PM', times: { weekday: { pickup: '04:45', dropoff: '19:30' }, holiday: null }, runs: { to_work: { vehicle_id: 'bus-1' }, to_home: { vehicle_id: 'bus-1' } } });
  });
});

// ---------- staff ----------

test('staff see their bus times for the week in My rides', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await mockFleet(page, { role: 'staff' });
  await page.route('**/functions/v1/passengerAccount', (r) => {
    const body = r.request().postDataJSON();
    if (body?.action === 'rides') return r.fulfill({ json: { events: [] } });
    return r.fulfill({ json: { card: { issued: true, active: true, status: 'Active' }, history: [] } });
  });
  const day = (date, weekday, shift) => ({
    date, weekday, day_type: weekday === 0 ? 'holiday' : 'weekday', holiday: '',
    shift: shift ? { name: 'Morning', pickup: at(6, 18), dropoff: at(15, 10) } : null,
    pickup: shift ? { bus_name: 'White bus', stop_name: 'Pickup 1', minute: at(6, 24), leaves: at(6, 18), arrive: at(6, 50) } : null,
    dropoff: shift ? { bus_name: 'White bus', stop_name: 'Pickup 1', minute: at(15, 36), leaves: at(15, 10) } : null,
  });
  const days = [day('2026-12-14', 1, true), day('2026-12-15', 2, true), day('2026-12-16', 3, true), day('2026-12-17', 4, true), day('2026-12-18', 5, true), day('2026-12-19', 6, false), day('2026-12-20', 0, false)];
  days[2] = { ...days[2], special: 'off', shift: null, pickup: null, dropoff: null };
  days[5] = { ...day('2026-12-19', 6, true), special: 'changed' };
  await page.route('**/functions/v1/staffSchedule', (r) => r.fulfill({ json: { days } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/rides');
  const times = page.getByRole('region', { name: 'My bus times' });
  await expect(times).toBeVisible({ timeout: 15000 });
  await expect(times.getByRole('listitem').first()).toContainText('Pickup 6:24');
  await expect(times.getByRole('listitem').first()).toContainText('Home bus leaves work 3:10');
  await expect(times.getByRole('listitem').nth(2)).toContainText('Day off');
  await expect(times.getByRole('listitem').nth(5)).toContainText('Changed shift');
  // Today's card uses the planned times until the bus is live.
  const today = page.locator('section[aria-labelledby=px-rides-today]');
  await expect(today).toContainText('6:24 AM (planned)');
  await today.getByText('Return').click();
  await expect(today).toContainText('Bus leaves work');
  await expect(today).toContainText('3:10 PM (planned)');
  await times.scrollIntoViewIfNeeded();
  await shot(page, 'schedule-staff-bus-times');
  const download = page.waitForEvent('download');
  await times.getByRole('button', { name: 'Add to my calendar' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('my-bus-times.ics');
  const chunks = [];
  for await (const c of await file.createReadStream()) chunks.push(c);
  const text = Buffer.concat(chunks).toString('utf8');
  expect(text).toContain('BEGIN:VEVENT');
  expect(text).toContain('SUMMARY:Bus to work');
});

// ---------- driver tablet ----------

const kiosk = { id: 'driver-test', kiosk_type: 'driver', vehicle_id: 'bus-a', company_id: 'company-a', company_name: 'Company A', status: 'active', paired: true };
const vehicle = { id: 'bus-a', name: 'White bus', company_id: 'company-a', capacity: 25, status: 'idle', route_id: 'route-a', tracking_active: false };
const ROAD = [{ lat: 12.05, lng: -61.75 }, { lat: 12.02, lng: -61.76 }, { lat: 12.0, lng: -61.78 }];
const onFirstLeg = (t) => ({ lat: 12.05 - 0.03 * t, lng: -61.75 - 0.01 * t });
const route = { id: 'route-a', name: 'Coastal', path: ROAD, stops: [
  { name: 'Town', lat: 12.05, lng: -61.75, order: 0 }, { name: 'True Blue', lat: 12.02, lng: -61.76, order: 1 }, { name: 'Grand Anse', lat: 12.0, lng: -61.78, order: 2 }] };
const roadStops = { stops: [
  { key: 'fixed:Town', name: 'Town', ...ROAD[0], along: 0, fixed: true, riders: [] },
  { key: 'pickup:user:cara', name: 'Pickup 1', ...onFirstLeg(0.2), along: 698, fixed: false, riders: [{ ref: 'cara', name: 'Cara Diaz', moved_m: 0 }] },
  { key: 'pickup:user:ann', name: 'Pickup 3', ...onFirstLeg(0.5), along: 1745, fixed: false, riders: [{ ref: 'ann', name: 'Ann Lee', moved_m: 0 }] },
  { key: 'fixed:True Blue', name: 'True Blue', ...ROAD[1], along: 3491, fixed: true, riders: [] },
  { key: 'fixed:Grand Anse', name: 'Grand Anse', ...ROAD[2], along: 6560, fixed: true, riders: [] },
], off_road: [] };
const runStops = (base) => [['fixed:Town', 0], ['pickup:user:cara', 2], ['pickup:user:ann', 6], ['fixed:True Blue', 12], ['fixed:Grand Anse', 20]].map(([key, d]) => ({ key, name: key.split(':').pop(), minute: base + d }));
const schedule = { date: '2026-12-14', day_type: 'weekday', holiday: '', runs: [
  { id: 's1:to_work', shift_id: 's1', shift_name: 'Morning', direction: 'to_work', depart: at(6, 18), arrive: at(6, 50), stops: runStops(at(6, 18)), refs: ['ann', 'cara'] },
  { id: 's2:to_work', shift_id: 's2', shift_name: 'Midday', direction: 'to_work', depart: at(11), arrive: at(11, 30), stops: runStops(at(11)), refs: ['ann'] },
  { id: 's1:to_home', shift_id: 's1', shift_name: 'Morning', direction: 'to_home', depart: at(15, 10), arrive: at(15, 40), stops: runStops(at(15, 10)), refs: ['ann', 'cara'] },
] };

test('the driver tablet lists today\'s runs, warns before the next one and shows planned stop times', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await page.setViewportSize({ width: 1280, height: 800 });
  const bus = onFirstLeg(0.3);
  const live = { vehicle: { ...vehicle, current_lat: bus.lat, current_lng: bus.lng, last_location_update: NOW.toISOString() }, driver_name: 'Kofi', has_driver_pin: true, occupancy: 0, check_ins: [], broadcasts: [], group_messages: [], trips: [], inspection_templates: [], recent_inspections: [], open_shift: null, emergency_contacts: { boss_phone: '', secretary_phone: '' },
    staff: [{ id: 'ann', full_name: 'Ann Lee' }, { id: 'cara', full_name: 'Cara Diaz' }, { id: 'faye', full_name: 'Faye Far' }], route, road_stops: roadStops, schedule };
  await page.route('**/api/**', async (r) => {
    const url = r.request().url();
    const body = r.request().postDataJSON();
    if (url.includes('/functions/v1/kioskHeartbeat')) return r.fulfill({ json: kiosk });
    if (url.includes('/functions/v1/driverSession')) {
      if (body?.action === 'set_direction') { live.vehicle.trip_direction = body.direction; return r.fulfill({ json: { ok: true, direction: body.direction } }); }
      if (body?.action === 'verify_pin') return r.fulfill({ json: { ok: true, driver_grant: 'a'.repeat(64) } });
      return r.fulfill({ json: live });
    }
    if (url.includes('/entities/')) return r.fulfill({ status: 403, json: {} });
    return r.fulfill({ json: { id: 'test-app', public_settings: { authentication_required: false } } });
  });
  await page.route('https://api.mapbox.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.addInitScript(() => { localStorage.setItem('tt_driver_device_id', 'driver-test'); localStorage.setItem('tt-map-engine', 'basic'); });
  await page.goto('/driver/track');
  await page.locator('input[type=password]').fill('1234');
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();

  await expect(page.getByRole('alert').filter({ hasText: 'Midday · Pickup run leaves at 11:00 AM' })).toBeVisible({ timeout: 15000 });
  // Cara is only on the Morning shift, so her pickup isn't on this run.
  const next = page.getByRole('region', { name: 'Next stop', exact: true });
  await expect(next).toContainText('Town');
  await expect(next).toContainText('Planned 11:00 AM · 6 min early');
  await expect(next).toContainText('Stop 1 of 4');
  await shot(page, 'schedule-driver-runs', false);

  // The whole panel fits without scrolling.
  expect(await page.locator('.dl-panel-scroll').evaluate((e) => e.scrollHeight <= e.clientHeight + 1)).toBe(true);

  // An hour later there's no alert; one line shows the run, opening the list.
  await page.clock.setFixedTime(new Date('2026-12-14T15:20:00Z'));
  await page.reload();
  const pin = page.locator('input[type=password]');
  const runLine = page.getByRole('button', { name: /^Today's runs: now Midday/ });
  await expect(pin.or(runLine).first()).toBeVisible({ timeout: 15000 });
  if (await pin.isVisible()) { await pin.fill('1234'); await page.getByRole('button', { name: 'Unlock', exact: true }).click(); }
  await shot(page, 'schedule-driver-run-line', false);
  await page.getByRole('button', { name: /^Today's runs: now Midday/ }).click();
  const runs = page.getByRole('region', { name: "Today's runs" });
  await expect(runs.getByRole('listitem')).toHaveCount(3);
  await expect(runs.locator('[aria-current=true]')).toContainText('Midday');
  await expect(runs).toContainText('Next');
  const list = page.getByRole('tabpanel').getByRole('listitem');
  await expect(list.first()).toContainText('Town', { timeout: 15000 });
  await expect(page.getByLabel('Picking up Cara Diaz', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Picking up Ann Lee', { exact: true })).toBeVisible();
  await shot(page, 'schedule-driver-stops', false);
});

test('the monthly report: a hotel\'s month to print or email', async ({ page }) => {
  const calls = await admin(page);
  await page.goto('/admin/staff-schedule');
  await page.getByRole('button', { name: 'Monthly report' }).click();
  const report = page.getByRole('dialog', { name: 'Monthly report' });
  await expect(report.getByRole('heading', { name: 'Spice Bay Resort: November 2026' })).toBeVisible();
  expect(calls.find((c) => c.action === 'month_report')).toMatchObject({ month: '2026-11' });
  const glance = report.getByRole('region', { name: 'The month at a glance' });
  await expect(glance).toContainText('126');      // 14 days × 9 riders
  await expect(glance).toContainText('Runs left on time');
  await expect(report.getByRole('table').first()).toContainText('White bus');
  await expect(report).toContainText('Ben Cole');
  await expect(report).toContainText('Flat tyre near Grand Roy');
  // Ride ratings: the average and the comments, without driver names.
  await expect(glance).toContainText('4.4 of 5');
  const ratings = report.getByRole('region', { name: 'Ride ratings' });
  await expect(ratings).toContainText('Bus came a bit late but the driver was kind.');
  await expect(ratings).not.toContainText('Kevin Thomas');
  await shot(page, 'hotel-report');
  await report.getByLabel('Email it to').fill('manager@spicebay.test');
  await report.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => calls.find((c) => c.action === 'email_month_report')).toMatchObject({ month: '2026-11', to: 'manager@spicebay.test' });
  await expect(page.getByText('Report sent to manager@spicebay.test').first()).toBeVisible();
  // Every month, by itself.
  const monthly = report.getByRole('region', { name: 'Send every month' });
  await monthly.getByLabel('Monthly report email').fill('gm@spicebay.test');
  await monthly.getByRole('button', { name: 'Send every month' }).click();
  await expect.poll(() => calls.find((c) => c.action === 'report_settings')).toMatchObject({ email: 'gm@spicebay.test', auto: true });
  await expect(monthly).toContainText("On the 1st of each month, last month's report goes to gm@spicebay.test.");
  await monthly.getByRole('button', { name: 'Stop' }).click();
  await expect.poll(() => calls.filter((c) => c.action === 'report_settings').at(-1)?.auto).toBe(false);
});

test('the hotel lays out its staff app home', async ({ page }) => {
  const calls = await admin(page);
  await page.goto('/admin/staff-schedule');
  await page.getByRole('button', { name: 'Staff app home' }).click();
  const dialog = page.getByRole('dialog', { name: 'Staff app home' });
  const cards = dialog.getByRole('list', { name: 'Home screen cards' }).getByRole('listitem');
  await expect(cards).toHaveCount(7);
  await expect(dialog.getByRole('button', { name: 'Move Company update down' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Move Live map button up' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Move Message us up' }).click();
  await dialog.getByRole('switch', { name: /^Tell your driver/ }).click();
  await page.waitForTimeout(400);
  await shot(page, 'staff-home-layout', false);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const saved = calls.find((c) => c.action === 'home_layout').sections;
  expect(saved.map((s) => s.id)).toEqual(['notice', 'map', 'journey', 'flags', 'alerts', 'message', 'quick']);
  expect(saved.find((s) => s.id === 'flags').hidden).toBe(true);
});

test('full and nearly full buses are flagged, and putting someone on a full bus asks first', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const run = { bus_id: 'bus-2', bus_name: 'Blue bus', run_id: 'to_work:14:15', direction: 'to_work', depart: 855, shift_name: 'Evening', shift_ids: ['s2'] };
  const calls = await admin(page, { loads: { from: '2026-12-14', days: 14, warn_pct: 90, no_seats: [{ bus_id: 'bus-1', bus_name: 'White bus' }], runs: [
    { ...run, date: '2026-12-15', booked: 14, seats: 15, level: 'nearly' },
    { ...run, date: '2026-12-21', booked: 15, seats: 15, level: 'full' },
  ] } });
  await page.goto('/admin/staff-schedule');
  const panel = page.getByRole('region', { name: 'Bus loads' });
  await expect(panel).toContainText('1 run full, 1 nearly full in the next 14 days.');
  await expect(panel).toContainText('Add the number of seats for White bus in Vehicles');
  await panel.getByRole('button', { name: 'Show runs' }).click();
  await expect(panel.getByRole('listitem')).toHaveCount(2);
  await expect(panel.getByRole('listitem').nth(1)).toContainText('Full');
  await expect(panel.getByRole('listitem').nth(1)).toContainText('15 booked, 15 seats');
  await shot(page, 'schedule-bus-loads', false);
  // Dev on Evening for Mondays: the 21st is a Monday with the bus full.
  await page.getByRole('button', { name: /^Staff/ }).first().click();
  await page.getByLabel('Dev Persaud, Mon').selectOption({ label: 'Evening' });
  const ask = page.getByRole('alertdialog').or(page.getByRole('dialog'));
  await expect(ask).toContainText('Blue bus is full');
  await expect(ask).toContainText('15 booked, 15 seats');
  await ask.getByRole('button', { name: 'Save anyway' }).click();
  await expect.poll(() => calls.find((c) => c.action === 'save_assignment')).toMatchObject({ person_key: 'user:dev', days: { 1: 's2' } });
});
