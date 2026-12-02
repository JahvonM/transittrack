import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { mockFleet } from './helpers/fleetFixture.js';
import { readXlsx } from '../src/lib/xlsx.js';

// Admin -> Passengers -> Backup: download every passenger and bus card (full
// card numbers) as an Excel file, and put one back after a preview.
const SHOTS = process.env.TT_SHOT_DIR || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

const TABLES = {
  Contact: [{ id: 'ct-1', name: 'Rita Rider', email: 'rita@test.local', phone: '473-555-0101', company_id: 'a', company_name: 'Coyaba Transport', vehicle_id: 'bus-a', vehicle_name: 'Bus 1', pickup_name: 'True Blue', pickup_lat: 12.0021, pickup_lng: -61.7801 }],
  NfcCard: [
    { id: 'card-1', card_uid: '04A28B22', holder_name: 'Rita Rider', holder_type: 'staff', holder_source: 'contact', holder_id: 'ct-1', company_id: 'a', is_active: true, status: 'active', issue_date: '2026-11-20T10:00:00.000Z' },
    { id: 'card-2', card_uid: '0042BEEF', holder_name: 'Dana Driver', holder_type: 'driver', holder_source: 'driver', holder_id: 'drv-1', is_active: false, status: 'lost' },
  ],
  CardHolder: [],
  CompanyMembership: [{ id: 'm-1', user_id: 'u-pass', company_id: 'a', vehicle_id: 'bus-a', vehicle_name: 'Bus 1', active: true, user_email: 'rita@test.local' }],
};
const PLAN = {
  Contact: { sheet: 'Passengers', in_file: true, add: 1, changed: 1, same: 0, changed_list: [{ name: 'Sam', fields: ['Phone'] }], problems: [], problem_count: 0, notes: [], note_count: 0 },
  NfcCard: { sheet: 'Bus cards', in_file: true, add: 1, changed: 0, same: 0, changed_list: [], problems: [{ id: 'card-2', reason: "Card 0042BEEF: already works for New Holder, so this copy isn't put back" }], problem_count: 1, notes: [], note_count: 0 },
  CardHolder: { sheet: 'Other card holders', in_file: true, add: 0, changed: 0, same: 0, changed_list: [], problems: [], problem_count: 0, notes: [], note_count: 0 },
  CompanyMembership: { sheet: 'App passengers', in_file: true, add: 0, changed: 0, same: 1, changed_list: [], problems: [], problem_count: 0, notes: [], note_count: 0 },
};

async function open(page, { freshSignIn = true } = {}) {
  await mockFleet(page, { role: 'admin' });
  const calls = [];
  await page.route('**/functions/v1/passengerBackup', async (route) => {
    const body = route.request().postDataJSON();
    calls.push(body);
    if (!freshSignIn) return route.fulfill({ status: 403, json: { error: 'For safety, passenger backups need a fresh sign-in. Sign out, sign in again, and try within 30 minutes.', code: 'sign_in_again' } });
    if (body.action === 'export') return route.fulfill({ json: { exported_at: new Date().toISOString(), tables: TABLES, counts: { Contact: 1, NfcCard: 2, CardHolder: 0, CompanyMembership: 1 } } });
    if (body.action === 'preview') return route.fulfill({ json: { plan: PLAN } });
    if (body.action === 'restore') return route.fulfill({ json: { ok: true, done: { Contact: { added: 1, updated: body.include_changed ? 1 : 0, failed: 0 }, NfcCard: { added: 1, updated: 0, failed: 0 } }, plan: PLAN } });
    return route.fulfill({ status: 400, json: { error: 'Unknown action' } });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/admin/directory');
  await page.getByRole('button', { name: 'Backup', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Passenger backup' });
  await expect(panel).toBeVisible();
  return { calls, panel };
}

test('downloads an Excel backup with the full card numbers, and restores it after a preview', async ({ page }, info) => {
  const { calls, panel } = await open(page);
  await expect(panel).toContainText('full card number');
  await shot(page, 'b-01-panel');

  const [download] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download backup' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^McSween passenger backup \d{4}-\d{2}-\d{2}\.xlsx$/);
  const file = info.outputPath('backup.xlsx');
  await download.saveAs(file);
  const sheets = readXlsx(fs.readFileSync(file));
  expect(Object.keys(sheets)).toEqual(['Read me', 'Passengers', 'Bus cards', 'Other card holders', 'App passengers']);
  expect(sheets['Read me'][4][0]).toContain('The card numbers in it are enough to copy a bus card.');
  expect(sheets['Bus cards'][0].slice(0, 4)).toEqual(['ID', 'Card number', 'Card type', 'Holder']);
  expect(sheets['Bus cards'].slice(1).map((r) => r[1])).toEqual(['04A28B22', '0042BEEF']);
  expect(sheets.Passengers[1]).toContain('True Blue');
  expect(sheets['App passengers'][1]).toContain('rita@test.local');
  await expect(page.getByText('Backup downloaded', { exact: true })).toBeVisible();

  // Putting it back: a preview first, nothing saved until Restore is confirmed.
  await panel.getByLabel('Backup file').setInputFiles(file);
  const preview = panel.getByRole('region', { name: 'What the restore would do' });
  await expect(preview).toContainText('Passengers: 1 to add · 1 different now · 0 the same');
  await expect(preview.getByRole('list', { name: 'Passengers different now' })).toContainText('Sam: Phone');
  await expect(preview.getByRole('list', { name: 'Bus cards not put back' })).toContainText('already works for New Holder');
  expect(calls.map((c) => c.action)).toEqual(['export', 'preview']);
  expect(calls[1].sheets['Bus cards'][1][1]).toBe('04A28B22');
  await shot(page, 'b-02-preview');

  await preview.getByRole('checkbox').click();
  await preview.getByRole('button', { name: 'Restore', exact: true }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('2 records will be added and 1 record put back as in the file. Nothing is deleted.');
  await confirm.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('Restored', { exact: true })).toBeVisible();
  expect(calls.at(-1)).toMatchObject({ action: 'restore', include_changed: true });
  await expect(preview).toHaveCount(0);
});

test('asks for a fresh sign-in, and fits a phone', async ({ page }) => {
  const { panel } = await open(page, { freshSignIn: false });
  await panel.getByRole('button', { name: 'Download backup' }).click();
  const alert = panel.getByRole('alert');
  await expect(alert).toContainText('need a fresh sign-in');
  await expect(alert.getByRole('button', { name: 'Sign out and sign in again' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await shot(page, 'b-03-phone');
});
