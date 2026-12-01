import { test, expect } from '@playwright/test';
import { fleetData, mockFleet } from './helpers/fleetFixture.js';
import { memoryTables } from './helpers/memoryTables.js';

// Admin's Maintenance screens live in the Workshop now (Workshop ›
// Maintenance): faults, the service queue, the schedule and calendar,
// inspection history, service history and safety standards for mechanics and
// administrators; inspection templates and incident reports for
// administrators. Admin's menu has one Workshop link, and the old /admin
// addresses lead to their new places.
const SHOTS = process.env.TT_SHOT_DIR || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();

function tables() {
  return {
    Fault: [
      { id: 'f1', vehicle_id: 'bus-a', vehicle_name: 'Bus 1', company_id: 'a', title: 'Brake light out', description: 'Left side', severity: 'medium', status: 'open', created_date: ago(1) },
      { id: 'f2', vehicle_id: 'bus-b', vehicle_name: 'Bus 2', company_id: 'a', title: 'Wiper blade torn', severity: 'low', status: 'resolved', created_date: ago(9) },
    ],
    MaintenanceSchedule: [{ id: 'm1', vehicle_id: 'bus-a', vehicle_name: 'Bus 1', company_id: 'a', service_type: 'Engine oil and filter', due_type: 'mileage', interval_km: 10000, last_service_mileage: 40000, status: 'upcoming' }],
    InspectionTemplate: [], InspectionResult: [], Inspection: [], MaintenanceSettings: [],
  };
}

async function open(page, path, { role = 'admin', width = 1280, height = 900 } = {}) {
  const data = fleetData();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const t = tables();
  Object.assign(data.tables, t);
  await mockFleet(page, { role, data });
  await memoryTables(page, t, { who: role === 'admin' ? 'Admin Person' : 'Mo Mechanic' });
  await page.setViewportSize({ width, height });
  await page.goto(path);
  return { errors };
}

test("Admin's menu has one Workshop link; the Workshop's Maintenance has every screen that was under it", async ({ page }) => {
  const { errors } = await open(page, '/admin');
  const nav = page.getByRole('navigation', { name: 'Admin', exact: true });
  await expect(nav.getByRole('button', { name: 'Maintenance', exact: true })).toHaveCount(0);
  await expect(nav.getByRole('button', { name: 'Faults', exact: true })).toHaveCount(0);
  await nav.getByRole('button', { name: 'Workshop', exact: true }).click();
  await expect(page).toHaveURL(/\/workshop$/);

  const maintenance = page.getByRole('region', { name: 'Maintenance' });
  await expect(maintenance.getByRole('link')).toHaveText([/^Faults/, /^Service queue/, /^Maintenance schedule/, /^Maintenance calendar/, /^Inspection history/, /^Service history/, /^Safety standards/, /^Inspection templates/, /^Incident reports/]);
  await expect(maintenance.getByRole('link', { name: /^Faults/ })).toContainText('1 open fault');
  await shot(page, 'wm-01-home');

  // The same Faults screen, inside the Workshop.
  await maintenance.getByRole('link', { name: /^Faults/ }).click();
  await expect(page).toHaveURL(/\/workshop\/maintenance\/faults$/);
  await expect(page.getByRole('navigation', { name: 'Where you are' })).toContainText('Workshop');
  await expect(page.getByRole('heading', { name: 'Brake light out' })).toBeVisible();
  await shot(page, 'wm-02-faults');
  await page.getByRole('navigation', { name: 'Where you are' }).getByRole('link', { name: 'Maintenance' }).click();
  await expect(page).toHaveURL(/\/workshop\/maintenance$/);
  await expect(page.getByRole('link', { name: /^Incident reports/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('old Admin addresses and the search box open the screens in the Workshop', async ({ page }) => {
  const { errors } = await open(page, '/admin/schedule');
  await expect(page).toHaveURL(/\/workshop\/maintenance\/schedule$/);
  await expect(page.getByText('Engine oil and filter').first()).toBeVisible();
  await page.goto('/admin/safety-standards');
  await expect(page).toHaveURL(/\/workshop\/maintenance\/safety-standards$/);
  await expect(page.getByRole('heading', { name: 'Safety standards' }).first()).toBeVisible();
  await page.goto('/admin');
  await page.getByRole('combobox', { name: 'Search admin' }).fill('service q');
  await page.getByRole('option', { name: 'Service Queue', exact: true }).click();
  await expect(page).toHaveURL(/\/workshop\/maintenance\/service$/);
  expect(errors).toEqual([]);
});

test('a mechanic gets the maintenance screens the server lets them read, not incident reports or the checklists', async ({ page }) => {
  const { errors } = await open(page, '/workshop', { role: 'mechanic' });
  const maintenance = page.getByRole('region', { name: 'Maintenance' });
  await expect(maintenance.getByRole('link')).toHaveCount(7);
  await expect(maintenance.getByRole('link', { name: /^Incident reports/ })).toHaveCount(0);
  await expect(maintenance.getByRole('link', { name: /^Inspection templates/ })).toHaveCount(0);
  await page.goto('/workshop/maintenance/incident-reports');
  await expect(page).toHaveURL(/\/workshop\/maintenance$/);
  await page.goto('/workshop/maintenance/faults');
  await expect(page.getByRole('heading', { name: 'Brake light out' })).toBeVisible();
  expect(errors).toEqual([]);
});
