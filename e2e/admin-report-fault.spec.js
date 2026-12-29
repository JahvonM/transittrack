// Admin: Report a fault from the dashboard's top bar, and from Faults (Admin's
// old Faults address opens the Workshop's Maintenance → Faults). Choose the
// bus, say what's wrong and how serious; the fault joins Faults and the
// dashboard's Open faults count (and the bus's open faults in the Workshop).
// The test server names the bus and who reported it, as entityAccess does.
import { expect, test } from '@playwright/test';
import { fleetData, mockFleet } from './helpers/fleetFixture.js';
import { memoryTables } from './helpers/memoryTables.js';
import { noSideScroll } from './helpers/workshopScan.js';

async function open(page, path, { width = 1440, height = 900 } = {}) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const data = fleetData();
  const t = { Fault: data.tables.Fault };
  await mockFleet(page, { role: 'admin', data });
  const server = await memoryTables(page, t, { who: 'Ann Admin', vehicles: { 'bus:bus-a': 'Bus 1', 'bus:bus-b': 'Bus 2' } });
  await page.setViewportSize({ width, height });
  await page.goto(path);
  return { errors, server };
}

async function report(page, { bus, title, severity }) {
  const sheet = page.getByRole('dialog', { name: 'Report a fault' });
  await expect(sheet.getByText('Choose the bus.')).toBeVisible();
  await expect(sheet.getByLabel('Bus').locator('option')).toHaveText(['Choose…', 'Bus 1', 'Bus 2']);
  await sheet.getByLabel("What's wrong").fill(title);
  await expect(sheet.getByRole('button', { name: 'Report', exact: true })).toBeDisabled();
  await sheet.getByLabel('Bus').selectOption({ label: bus });
  if (severity) await sheet.getByLabel('How serious').selectOption(severity);
  await sheet.getByRole('button', { name: 'Report', exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText('Fault reported', { exact: true })).toBeVisible();
}

test('from the dashboard, an administrator picks the bus and reports a fault', async ({ page }) => {
  const { errors, server } = await open(page, '/admin');
  const stats = page.getByRole('region', { name: 'Fleet overview' });
  await expect(stats.getByRole('button', { name: /1\s*Open faults/ })).toBeVisible();
  // In the top bar, beside Add vehicle.
  await page.getByRole('button', { name: 'Report a fault' }).click();
  await report(page, { bus: 'Bus 1', title: 'Wipers stopped', severity: 'high' });

  expect(server.tables.Fault.find((f) => f.title === 'Wipers stopped')).toMatchObject({
    vehicle_id: 'bus-a', vehicle_name: 'Bus 1', severity: 'high', source: 'manual', status: 'open', reported_by: 'Ann Admin',
  });
  // The dashboard counts it straight away.
  await expect(stats.getByRole('button', { name: /2\s*Open faults/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('Faults has Report a fault too, and the new fault is first in the list', async ({ page }) => {
  const { errors, server } = await open(page, '/admin/faults');
  await expect(page).toHaveURL(/\/workshop\/maintenance\/faults$/);
  await expect(page.getByRole('heading', { name: 'Left mirror loose' })).toBeVisible();
  await page.getByRole('button', { name: 'Report a fault' }).click();
  await report(page, { bus: 'Bus 2', title: 'Step light out' });

  expect(server.tables.Fault.find((f) => f.title === 'Step light out')).toMatchObject({ vehicle_id: 'bus-b', vehicle_name: 'Bus 2', severity: 'medium', reported_by: 'Ann Admin' });
  const added = page.getByRole('heading', { name: 'Step light out' });
  await expect(added).toBeVisible();
  expect((await added.boundingBox()).y).toBeLessThan((await page.getByRole('heading', { name: 'Left mirror loose' }).boundingBox()).y);
  await expect(page.getByText('Reported by Ann Admin')).toBeVisible();
  expect(errors).toEqual([]);
});

test("a fault the server refuses keeps the sheet open with the server's words", async ({ page }) => {
  const { errors } = await open(page, '/admin');
  await page.route('**/api/functions/v1/entityAccess', async (route) => {
    const body = route.request().postDataJSON();
    if (body?.entity === 'Fault' && body.operation === 'create') return route.fulfill({ status: 400, json: { error: 'Bus not found' } });
    return route.fallback();
  });
  await page.getByRole('button', { name: 'Report a fault' }).click();
  const sheet = page.getByRole('dialog', { name: 'Report a fault' });
  await sheet.getByLabel('Bus').selectOption({ label: 'Bus 2' });
  await sheet.getByLabel("What's wrong").fill('Horn weak');
  await sheet.getByRole('button', { name: 'Report', exact: true }).click();
  await expect(page.getByText("Couldn't report the fault", { exact: true })).toBeVisible();
  await expect(page.getByText('Bus not found').first()).toBeVisible();
  await expect(sheet).toBeVisible();
  await expect(sheet.getByLabel("What's wrong")).toHaveValue('Horn weak');
  expect(errors).toEqual([]);
});

test('on a phone the button is in view at the top of the dashboard and the sheet fits', async ({ page }) => {
  const { errors } = await open(page, '/admin', { width: 390, height: 844 });
  const button = page.getByRole('button', { name: 'Report a fault' });
  await expect(button).toBeInViewport();
  await noSideScroll(page);
  await button.click();
  const sheet = page.getByRole('dialog', { name: 'Report a fault' });
  await expect(sheet).toBeVisible();
  // The sheet slides in; once still, it fills the phone's width and no more.
  await expect.poll(async () => Math.round((await sheet.boundingBox()).x)).toBe(0);
  await noSideScroll(page);
  expect(errors).toEqual([]);
});
