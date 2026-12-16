import { test, expect } from '@playwright/test';
import { fleetData, mockFleet } from './helpers/fleetFixture.js';

// Admin → Live fleet is one page: the map and every bus; tap a bus for
// everything about it in one panel. The camera wall (a tile per bus), saved
// clips, the whole-fleet health table, past trips and reports open on the
// same page. Live cameras keep the same rules: only when an admin opens one,
// driver tablets' front and back cameras only (never a boarding tablet), at
// most 4 at once.

async function open(page, { camera = true, path = '/admin/fleet-workspace' } = {}) {
  const data = fleetData();
  // Set both times here: the shared fixture's times are fixed when the test worker starts.
  Object.assign(data.vehicles[0], { tracking_active: true, speed: 10, last_location_update: new Date(Date.now() - 20_000).toISOString(), driver_name: 'Kevin Thomas', driver_email: 'kevin@test.local' });
  data.vehicles[1].last_location_update = new Date(Date.now() - 40 * 60_000).toISOString();
  Object.assign(data.kiosks[1].helper_health, { support_available: camera, support_transport: 'webrtc', recordings_available: true, management_available: true, management_owner: true, kiosk_enabled: true, kiosk_locked: false });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const session = await mockFleet(page, { role: 'admin', data });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(path);
  return { data, errors, session };
}
const cameras = (page) => page.getByRole('dialog', { name: 'Cameras' });
// Wait until no sheet is still sliding closed, so the next key goes to what's open.
const settled = (page) => expect(page.locator('[role=dialog][data-state=closed]')).toHaveCount(0);

test('the old Fleet workspace address opens the camera wall: a tile per bus with its location, speed and shift', async ({ page }) => {
  const { data, errors } = await open(page);
  const wall = cameras(page);
  const tiles = wall.getByRole('list', { name: 'Bus tiles' });
  const bus1 = tiles.getByRole('listitem', { name: data.vehicles[0].name });
  await expect(bus1).toContainText('2 cams');
  await expect(bus1).toContainText('36 km/h');
  await expect(bus1).toContainText(/On shift since/);
  const bus2 = tiles.getByRole('listitem', { name: data.vehicles[1].name });
  await expect(bus2).toContainText('No live camera');
  await expect(bus2).toContainText(/Last known/);
  // Search and filter.
  await wall.getByLabel('Search buses').fill(data.vehicles[1].name);
  await expect(tiles.getByRole('listitem')).toHaveCount(1);
  await wall.getByLabel('Search buses').fill('');
  await expect(tiles.getByRole('listitem')).toHaveCount(2);
  await wall.getByLabel('Show', { exact: true }).selectOption('camera');
  await expect(tiles.getByRole('listitem')).toHaveCount(1);
  await page.screenshot({ path: '/tmp/tt-fleet-monitor.png' });
  // A bus's name opens its panel; it opens no camera.
  await tiles.getByRole('button', { name: `Open ${data.vehicles[0].name}`, exact: true }).click();
  await expect(wall).toBeHidden();
  await expect(page.getByRole('dialog', { name: data.vehicles[0].name })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Remote tablet viewing' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/admin\/fleet\?bus=bus-a$/);
  expect(errors).toEqual([]);
});

// The live-viewing service: switched on; every view waits for the tablet.
async function liveViewing(page) {
  const support = [];
  await page.route('**/functions/v1/tabletSupport', (r) => {
    const b = r.request().postDataJSON() || {};
    support.push(b);
    if (b.operation === 'config') return r.fulfill({ json: { enabled: true, relay_configured: true } });
    const id = b.session_id || `view-${support.filter((x) => x.operation === 'request').length}`;
    return r.fulfill({ json: { session: { id, state: b.operation === 'end' ? 'ended' : 'waiting_permission', expires_at: new Date(Date.now() + 600_000).toISOString() } } });
  });
  return support;
}

test('one tap starts a bus\'s back camera in its box; the driver tablet\'s cameras only', async ({ page }) => {
  const { data, errors } = await open(page);
  const support = await liveViewing(page);
  const tablet = data.kiosks.find((k) => k.kiosk_type === 'driver');
  const wall = cameras(page);
  const tiles = wall.getByRole('list', { name: 'Bus tiles' });
  await expect(wall.getByRole('region', { name: 'Remote tablet viewing' })).toHaveCount(0);
  await expect(wall.getByText(/Tap a bus to watch live/)).toBeVisible();
  await expect(tiles.getByRole('button', { name: `${data.vehicles[1].name}: no live camera` })).toBeDisabled();
  expect(support.filter((x) => x.operation === 'request')).toEqual([]);
  // One tap: the back camera is asked for straight away, inside the box.
  await tiles.getByRole('button', { name: `Open live camera: ${data.vehicles[0].name}` }).click();
  const viewer = wall.getByRole('region', { name: 'Remote tablet viewing' });
  await expect(viewer).toBeVisible();
  await expect.poll(() => support.filter((x) => x.operation === 'request')).toEqual([{ operation: 'request', device_id: tablet.id, capability: 'camera_back' }]);
  await expect(viewer.getByText('Waiting for the tablet…')).toBeVisible();
  const cams = viewer.getByRole('group', { name: 'Camera' });
  await expect(cams.getByRole('button', { name: 'Back camera' })).toHaveAttribute('aria-pressed', 'true');
  await expect(cams.getByRole('button', { name: 'Front camera' })).toHaveAttribute('aria-pressed', 'false');
  await expect(viewer.getByRole('button', { name: /screen/i })).toHaveCount(0);
  await expect(wall.getByText(/1 live view open/)).toBeVisible();
  await page.screenshot({ path: '/tmp/tt-fleet-one-tap.png' });
  // One tap to change camera: the back view ends, the front one is asked for.
  await cams.getByRole('button', { name: 'Front camera' }).click();
  await expect.poll(() => support.filter((x) => x.operation === 'request').map((x) => x.capability)).toEqual(['camera_back', 'camera_front']);
  expect(support.filter((x) => x.operation === 'end').map((x) => x.session_id)).toEqual(['view-1']);
  await expect(cams.getByRole('button', { name: 'Front camera' })).toHaveAttribute('aria-pressed', 'true');
  // Close ends it.
  await tiles.getByRole('button', { name: `Close camera: ${data.vehicles[0].name}` }).click();
  await expect(viewer).toHaveCount(0);
  await expect.poll(() => support.filter((x) => x.operation === 'end').map((x) => x.session_id)).toEqual(['view-1', 'view-2']);
  // A view whose tile is searched off the screen ends and stops counting.
  await tiles.getByRole('button', { name: `Open live camera: ${data.vehicles[0].name}` }).click();
  await expect(wall.getByText(/1 live view open/)).toBeVisible();
  await wall.getByLabel('Search buses').fill(data.vehicles[1].name);
  await expect(viewer).toHaveCount(0);
  await expect(wall.getByText(/live views? open/)).toHaveCount(0);
  await wall.getByLabel('Search buses').fill('');
  await expect(tiles.getByRole('button', { name: `Open live camera: ${data.vehicles[0].name}` })).toBeEnabled();
  await expect.poll(() => support.filter((x) => x.operation === 'end').length).toBe(3);
  // Closing the wall ends any view still open. The box shows before the view
  // is asked for (it checks viewing is available first), so wait for the ask:
  // closing earlier leaves nothing to end.
  await tiles.getByRole('button', { name: `Open live camera: ${data.vehicles[0].name}` }).click();
  await expect(viewer).toBeVisible();
  await expect.poll(() => support.filter((x) => x.operation === 'request').length).toBe(4);
  await page.keyboard.press('Escape');
  await expect(wall).toBeHidden();
  // Every view asked for was ended, this last one included.
  await expect.poll(() => support.filter((x) => x.operation === 'end').map((x) => x.session_id)).toEqual(['view-1', 'view-2', 'view-3', 'view-4']);
  await expect(page).toHaveURL(/\/admin\/fleet$/);
  expect(errors).toEqual([]);
});

test('a bus box says plainly when live viewing is off, and asks the tablet nothing', async ({ page }) => {
  const { data, errors } = await open(page);
  const support = [];
  await page.route('**/functions/v1/tabletSupport', (r) => { support.push(r.request().postDataJSON() || {}); return r.fulfill({ json: { enabled: false } }); });
  await cameras(page).getByRole('list', { name: 'Bus tiles' }).getByRole('button', { name: `Open live camera: ${data.vehicles[0].name}` }).click();
  const viewer = page.getByRole('region', { name: 'Remote tablet viewing' });
  await expect(viewer.getByText("Live viewing isn't switched on yet.")).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Back camera' })).toBeDisabled();
  expect(support.length).toBeGreaterThan(0);
  expect(support.every((x) => x.operation === 'config')).toBe(true);
  expect(errors).toEqual([]);
});

test('a bus panel has everything about it: now, tracking, its camera, its tablets and GPS, what needs attention', async ({ page }) => {
  const { data, errors } = await open(page, { path: '/admin/fleet' });
  const support = await liveViewing(page);
  const name = data.vehicles[0].name;
  await page.getByRole('region', { name: 'Buses' }).getByRole('button', { name: new RegExp(`^${name},`) }).click();
  const panel = page.getByRole('dialog', { name });
  await expect(panel).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/fleet\?bus=bus-a$/);
  const now = panel.getByRole('region', { name: 'Now' });
  await expect(now).toContainText('Kevin Thomas');
  await expect(now).toContainText('36 km/h');
  await expect(now).toContainText(/Since .* Kevin Thomas/);
  const health = panel.getByRole('region', { name: 'Tablets and GPS' });
  await expect(health).toContainText('Live');
  await expect(health).toContainText('Driver: Protection failed');
  await expect(panel.getByRole('list', { name: `${name} alerts` })).toContainText('kiosk protection failed');
  // Its camera starts only when asked, back camera first.
  expect(support.filter((x) => x.operation === 'request')).toEqual([]);
  await panel.getByRole('button', { name: `Open live camera: ${name}` }).click();
  await expect(panel.getByRole('region', { name: 'Remote tablet viewing' })).toBeVisible();
  await expect.poll(() => support.filter((x) => x.operation === 'request').map((x) => x.capability)).toEqual(['camera_back']);
  await panel.getByRole('button', { name: `Close camera: ${name}` }).click();
  await expect(panel.getByRole('region', { name: 'Remote tablet viewing' })).toHaveCount(0);
  await page.screenshot({ path: '/tmp/tt-fleet-bus-panel.png' });
  // The panel sits beside the map: another bus can be picked straight from the list.
  await page.getByRole('region', { name: 'Buses' }).getByRole('button', { name: new RegExp(`^${data.vehicles[1].name},`) }).click();
  await expect(page.getByRole('dialog', { name: data.vehicles[1].name })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/fleet\?bus=bus-b$/);
  // Past trips opens the timeline for it; closing comes back to its panel.
  await page.getByRole('dialog', { name: data.vehicles[1].name }).getByRole('button', { name: 'Past trips' }).click();
  const timeline = page.getByRole('dialog', { name: 'Location timeline' });
  await expect(timeline).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(timeline).toBeHidden();
  await expect(page.getByRole('dialog', { name: data.vehicles[1].name })).toBeVisible();
  // Escape closes the panel and lets the bus go.
  await settled(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: data.vehicles[1].name })).toBeHidden();
  await expect(page).toHaveURL(/\/admin\/fleet$/);
  expect(errors).toEqual([]);
});

test('needs attention, saved clips and reports are on the same page', async ({ page }) => {
  const { errors } = await open(page, { path: '/admin/fleet' });
  await expect(page.getByRole('region', { name: 'Needs attention' }).getByRole('list', { name: 'Fleet alerts' })).toContainText(/kiosk protection failed/);
  await page.getByRole('main').getByRole('button', { name: 'Cameras', exact: true }).click();
  await cameras(page).getByRole('tab', { name: 'Saved clips' }).click();
  await expect(cameras(page).getByRole('group', { name: 'Choose a bus' }).getByRole('button')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(cameras(page)).toBeHidden();
  await page.getByRole('main').getByRole('button', { name: 'Reports', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Reports' }).getByRole('link', { name: /Driving reports/ })).toHaveAttribute('href', '/admin/driving-reports');
  expect(errors).toEqual([]);
});

test('the wall: pick a layout, favourite a bus, and show the map beside the cameras', async ({ page }) => {
  const { data, errors } = await open(page);
  const wall = cameras(page);
  const tiles = wall.getByRole('list', { name: 'Bus tiles' });
  // Layout is a display preference: 2 x 2 shows four tiles per page at most.
  await wall.getByLabel('Layout', { exact: true }).selectOption('2x2');
  expect(await tiles.getByRole('listitem').count()).toBeLessThanOrEqual(4);
  // Favourites filter.
  const name = data.vehicles[0].name;
  await wall.getByLabel('Show', { exact: true }).selectOption('all');
  await tiles.getByRole('button', { name: `Add ${name} to favourites` }).click();
  await expect(tiles.getByRole('button', { name: `Remove ${name} from favourites` })).toHaveAttribute('aria-pressed', 'true');
  await wall.getByLabel('Show', { exact: true }).selectOption('favourites');
  await expect(tiles.getByRole('listitem')).toHaveCount(1);
  // The map opens beside the cameras and each tile with a location can be found on it.
  await wall.getByRole('button', { name: 'Show map' }).click();
  await expect(wall.getByRole('button', { name: 'Hide map' })).toHaveAttribute('aria-expanded', 'true');
  await expect(tiles.getByRole('button', { name: `Show ${name} on the map` })).toBeVisible();
  await wall.getByRole('button', { name: 'Hide map' }).click();
  await expect(tiles.getByRole('button', { name: `Show ${name} on the map` })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the monitor window: full screen, cycling, and cameras start by themselves only there', async ({ page }) => {
  const { data, errors } = await open(page, { path: '/admin/fleet-workspace?monitor=1' });
  const support = await liveViewing(page);
  const wall = cameras(page);
  const tiles = wall.getByRole('list', { name: 'Bus tiles' });
  await expect(wall.getByRole('button', { name: 'Open on another screen' })).toHaveCount(0);
  await expect(wall.getByRole('button', { name: 'Full screen' })).toBeVisible();
  await expect(wall.getByLabel('Change page automatically')).toBeVisible();
  expect(support.filter((x) => x.operation === 'request')).toEqual([]);
  await wall.getByLabel('Start cameras automatically').check();
  await expect.poll(() => support.filter((x) => x.operation === 'request').map((x) => x.capability)).toEqual(['camera_back']);
  await expect(tiles.getByRole('button', { name: `Close camera: ${data.vehicles[0].name}` })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the normal window offers a second-screen window and never starts cameras by itself', async ({ page }) => {
  const { errors } = await open(page);
  const support = await liveViewing(page);
  const wall = cameras(page);
  await expect(wall.getByRole('button', { name: 'Open on another screen' })).toBeVisible();
  await expect(wall.getByLabel('Start cameras automatically')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(support.filter((x) => x.operation === 'request')).toEqual([]);
  expect(errors).toEqual([]);
});

test('the wall: filter by shift and online state, and pick which camera opens first', async ({ page }) => {
  const { data, errors } = await open(page);
  const support = await liveViewing(page);
  const wall = cameras(page);
  const tiles = wall.getByRole('list', { name: 'Bus tiles' });
  await expect(tiles.getByRole('listitem')).toHaveCount(2);
  await wall.getByLabel('Online', { exact: true }).selectOption('offline');
  await expect(tiles.getByRole('listitem')).toHaveCount(1);
  await expect(tiles.getByRole('listitem', { name: data.vehicles[1].name })).toBeVisible();
  await wall.getByLabel('Online', { exact: true }).selectOption('online');
  await expect(tiles.getByRole('listitem', { name: data.vehicles[0].name })).toBeVisible();
  await expect(tiles.getByRole('listitem')).toHaveCount(1);
  await wall.getByLabel('Online', { exact: true }).selectOption('any');
  await wall.getByLabel('Shift', { exact: true }).selectOption('active');
  await expect(tiles.getByRole('listitem').first()).toBeVisible();
  await wall.getByLabel('Shift', { exact: true }).selectOption('any');
  await expect(tiles.getByRole('listitem')).toHaveCount(2);
  await wall.getByLabel('Camera', { exact: true }).selectOption('camera_front');
  await tiles.getByRole('button', { name: `Open live camera: ${data.vehicles[0].name}` }).click();
  await expect.poll(() => support.filter((x) => x.operation === 'request').map((x) => x.capability)).toEqual(['camera_front']);
  expect(errors).toEqual([]);
});

test('enlarging a camera asks for the better picture, and shrinking it goes back to low data', async ({ page }) => {
  const { data, errors } = await open(page);
  const support = await liveViewing(page);
  const wall = cameras(page);
  const tiles = wall.getByRole('list', { name: 'Bus tiles' });
  await tiles.getByRole('button', { name: `Open live camera: ${data.vehicles[0].name}` }).click();
  await expect(wall.getByRole('region', { name: 'Remote tablet viewing' })).toBeVisible();
  await expect.poll(() => support.filter((x) => x.operation === 'request').length).toBe(1);
  expect(support.filter((x) => x.operation === 'quality')).toEqual([]);
  await tiles.getByRole('button', { name: `Full screen: ${data.vehicles[0].name}` }).click();
  await expect.poll(() => support.filter((x) => x.operation === 'quality').map((x) => x.quality)).toEqual(['enlarged']);
  await page.evaluate(() => document.exitFullscreen());
  await expect.poll(() => support.filter((x) => x.operation === 'quality').map((x) => x.quality)).toEqual(['enlarged', 'grid']);
  expect(errors).toEqual([]);
});

test('snapshot mode: a bus shows a labelled snapshot, never "Live", and can be switched to live video', async ({ page }) => {
  const { data, errors } = await open(page);
  const support = await liveViewing(page);
  const wall = cameras(page);
  const tiles = wall.getByRole('list', { name: 'Bus tiles' });
  await wall.getByLabel('Live video or snapshots').selectOption('30');
  await expect(wall.getByText(/Snapshot mode: each picture is labelled with its age/)).toBeVisible();
  await tiles.getByRole('button', { name: `Open live camera: ${data.vehicles[0].name}` }).click();
  const viewer = wall.getByRole('region', { name: 'Remote tablet viewing' });
  await expect(viewer.getByText(/Snapshot · waiting for the first picture · not live|Snapshot ·/)).toBeVisible();
  await expect(viewer.getByText(/^Live ·/)).toHaveCount(0);
  await expect(viewer.getByText('Snapshot every 30 s')).toBeVisible();
  await expect.poll(() => support.filter((x) => x.operation === 'request').length).toBe(1);
  // One bus can be switched to continuous video, then back.
  await tiles.getByRole('button', { name: `Watch live: ${data.vehicles[0].name}` }).click();
  await expect(tiles.getByRole('button', { name: `Back to snapshots: ${data.vehicles[0].name}` })).toBeVisible();
  await expect(viewer.getByText('Stays live until stopped')).toBeVisible();
  // Back to live video for the whole wall: the snapshot labels go away.
  await wall.getByLabel('Live video or snapshots').selectOption('0');
  await expect(wall.getByText(/Snapshot mode: each picture/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('data usage: each bus, its restriction, measured vs estimated vs carrier, and saving an allowance', async ({ page }) => {
  const { data, errors } = await open(page);
  const calls = [];
  const used = (cam, est, car = 0) => ({ camera: Math.max(cam, est), cameraMeasured: cam, cameraEstimated: est, audio: 0, app: 1e8, total: Math.max(cam, est) + 1e8, carrier: car });
  await page.route('**/functions/v1/vehicleData', (r) => {
    const b = r.request().postDataJSON() || {};
    calls.push(b);
    if (b.operation !== 'summary') return r.fulfill({ json: { ok: true } });
    const policy = { allowanceGb: 20, reducePct: 70, restrictPct: 80, suspendPct: 90, blockPct: 100 };
    return r.fulfill({ json: { note: 'Used = counted by the app on the tablet, or estimated by the server. It is not the carrier’s figure.', defaults: policy, plans: [],
      vehicles: [
        { vehicle_id: data.vehicles[0].id, name: data.vehicles[0].name, company_id: 'c1', company_name: 'Alpha', plan_scope: 'default', allowance_gb: 20, policy, billing_day: 1, period_start: '2026-12-01', used: used(0, 15e9, 12e9), today: null, used_pct: 75.5, restriction: 'reduced', message: 'Video quality reduced: this vehicle has used most of its data allowance.', projected: 30e9 },
        { vehicle_id: data.vehicles[1].id, name: data.vehicles[1].name, company_id: 'c1', company_name: 'Alpha', plan_scope: 'default', allowance_gb: 20, policy, billing_day: 1, period_start: '2026-12-01', used: used(1e9, 0), today: null, used_pct: 5.5, restriction: 'normal', message: '', projected: null },
      ] } });
  });
  const wall = cameras(page);
  await wall.getByRole('tab', { name: 'Data usage' }).click();
  const list = wall.getByRole('list', { name: 'Data used by each bus' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  // The bus nearest its limit comes first, with its restriction and the reason in words.
  await expect(list.getByRole('listitem').first()).toContainText(data.vehicles[0].name);
  await expect(list.getByRole('listitem').first()).toContainText('Quality reduced');
  await expect(list.getByRole('listitem').first()).toContainText('Video quality reduced');
  await expect(list.getByRole('listitem').first()).toContainText('(estimated)');
  await expect(list.getByRole('listitem').first()).toContainText('carrier says 12.0 GB');
  await expect(wall.getByText(/not the carrier/)).toBeVisible();
  // Saving a bus's allowance sends exactly what was typed.
  await list.getByRole('listitem').first().getByRole('button', { name: /Change this bus/ }).click();
  const form = wall.getByRole('form', { name: 'Data allowance' });
  await form.getByLabel('Allowance (GB / month)').fill('8');
  await form.getByRole('button', { name: /allowance/i }).first().click();
  await expect.poll(() => calls.filter((x) => x.operation === 'set_plan')).toEqual([expect.objectContaining({ scope: 'vehicle', vehicle_id: data.vehicles[0].id, allowance_gb: 8, reduce_pct: 70, billing_day: 1 })]);
  expect(errors).toEqual([]);
});
