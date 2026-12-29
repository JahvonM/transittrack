import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { mockFleet } from './helpers/fleetFixture.js';

// Advertisements (docs/ads.md): a main admin adds and changes ads, picks where
// and when each shows and sees how often it was shown and tapped; the
// passenger app and the bus tablets take turns showing them.
const SHOTS = process.env.TT_SHOT_DIR || '';
const shot = async (page, name, fullPage = false) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); };
const PICTURE = readFileSync(new URL('../public/images/boarding-coast.webp', import.meta.url));

const ad = (id, more = {}) => ({
  id, title: `Ad ${id}`, message: '', link: '', image_url: '', video_url: '', starts_on: '', ends_on: '', placements: ['passenger', 'tablet'],
  seconds: 10, active: true, order: 1, company_id: '', state: 'live', counts: { views: 0, taps: 0, views_7d: 0, taps_7d: 0, by_place: {} }, ...more,
});

async function adminAds(page, ads) {
  const calls = [];
  const state = { ads };
  await mockFleet(page, { role: 'admin' });
  await page.context().route('https://files.test/**', (r) => r.fulfill({ status: 200, body: PICTURE, headers: { 'content-type': 'image/webp' } }));
  await page.route('**/functions/v1/integrations', (r) => r.fulfill({ json: { file_url: r.request().headers()['content-type']?.includes('multipart') ? 'https://files.test/upload.webp' : '' } }));
  await page.route('**/functions/v1/ads', async (route) => {
    const body = route.request().postDataJSON() || {};
    calls.push(body);
    if (body.action === 'list') return route.fulfill({ json: { today: '2026-12-29', places: ['passenger', 'tablet', 'office_tv'], ads: state.ads, counts_ok: true, companies: [{ id: 'a', name: 'Sandals Grenada' }] } });
    if (body.action === 'save') {
      if (body.id) state.ads = state.ads.map((a) => (a.id === body.id ? { ...a, ...body.ad, state: body.ad.active === false ? 'hidden' : a.state } : a));
      else state.ads = [...state.ads, ad('new', { ...body.ad, order: state.ads.length + 1 })];
      return route.fulfill({ json: { ad: state.ads.at(-1) } });
    }
    if (body.action === 'delete') { state.ads = state.ads.filter((a) => a.id !== body.id); return route.fulfill({ json: { ok: true } }); }
    if (body.action === 'move') {
      const i = state.ads.findIndex((a) => a.id === body.id), j = i + body.direction;
      const list = [...state.ads];
      [list[i], list[j]] = [list[j], list[i]];
      state.ads = list;
      return route.fulfill({ json: { ok: true, moved: true } });
    }
    return route.fulfill({ status: 400, json: { error: 'Unknown action' } });
  });
  return { calls, state };
}

test.use({ viewport: { width: 1440, height: 900 }, timezoneId: 'America/Grenada', deviceScaleFactor: SHOTS ? 2 : 1 });

test('a main admin sees each ad: where it stands, where it shows, and how often it was shown and tapped', async ({ page }) => {
  await adminAds(page, [
    ad('sale', { title: 'Airport pickups 20% off', message: 'Book in the app.', image_url: 'https://files.test/sale.webp', link: 'https://shop.test/sale', placements: ['passenger', 'tablet', 'office_tv'], ends_on: '2027-01-31',
      counts: { views: 1234, taps: 56, views_7d: 300, taps_7d: 9, by_place: { passenger: { views: 800, taps: 56, views_7d: 200, taps_7d: 9 }, tablet: { views: 400, taps: 0 }, office_tv: { views: 34, taps: 0 } } } }),
    ad('ny', { title: 'New year schedule', video_url: 'https://files.test/clip.mp4', image_url: 'https://files.test/sale.webp', placements: ['tablet', 'office_tv'], starts_on: '2027-01-01', state: 'scheduled', seconds: 20, company_id: 'a', order: 2 }),
    ad('old', { title: 'Christmas tours', ends_on: '2026-12-26', state: 'ended', order: 3 }),
  ]);
  await page.goto('/admin/ads');
  const list = page.getByRole('list', { name: 'Advertisements, in turn order' });
  const items = list.getByRole('listitem');
  await expect(items).toHaveCount(3);
  const sale = items.nth(0);
  await expect(sale).toContainText('Live');
  await expect(sale.getByLabel('Where it shows')).toHaveText('Passenger appBus tabletsOffice TVs');
  await expect(sale).toContainText('Until 31 Jan 2027 · 10 seconds a turn · Everyone');
  await expect(sale.getByTestId('ad-counts')).toContainText('1,234 shown');
  await expect(sale.getByTestId('ad-counts')).toContainText('56 taps');
  await expect(sale.getByTestId('ad-counts')).toContainText('Last 7 days: 300 shown, 9 taps');
  await expect(sale.getByTestId('ad-counts')).toContainText('Passenger app: 800 shown, 56 taps · Bus tablets: 400 shown · Office TVs: 34 shown');
  const ny = items.nth(1);
  await expect(ny).toContainText('Starts 1 Jan 2027');
  await expect(ny).toContainText('Video');
  await expect(ny).toContainText('From 1 Jan 2027, no last day · 20 seconds a turn · Only Sandals Grenada');
  await expect(items.nth(2)).toContainText('Ended 26 Dec 2026');
  await shot(page, 'ads-list');
});

test('a main admin adds an ad with a video, its places, its days and its turn length', async ({ page }) => {
  const { calls } = await adminAds(page, []);
  await page.goto('/admin/ads');
  await expect(page.getByText('No ads yet')).toBeVisible();
  await page.getByRole('button', { name: 'New ad' }).click();
  const form = page.getByRole('dialog', { name: 'New advertisement' });
  await form.getByLabel('Title').fill('Island tours');
  await form.getByLabel('Message').fill('Every Saturday from Grand Anse.');
  await form.getByLabel('Link (optional)').fill('https://tours.test/saturday');
  await form.getByLabel('Upload a picture').setInputFiles({ name: 'tour.webp', mimeType: 'image/webp', buffer: PICTURE });
  await expect(form.getByRole('img', { name: "The ad's picture" })).toBeVisible();
  // Not a video: refused before it uploads.
  await form.getByLabel('Upload a video').setInputFiles({ name: 'tour.gif', mimeType: 'image/gif', buffer: PICTURE });
  await expect(form.getByRole('alert')).toHaveText('Use an MP4 or WebM video.');
  await form.getByLabel('Upload a video').setInputFiles({ name: 'tour.mp4', mimeType: 'video/mp4', buffer: Buffer.from('fake-mp4') });
  await expect(form.getByLabel("The ad's video")).toBeVisible();
  await form.getByRole('checkbox', { name: 'Passenger app' }).click();
  await form.getByRole('checkbox', { name: 'Office TVs' }).click();
  await form.getByLabel('First day').fill('2027-01-05');
  await form.getByLabel('Last day').fill('2027-01-02');
  await form.getByLabel('Seconds each turn').fill('15');
  await form.getByRole('button', { name: 'Add ad' }).click();
  await expect(form.getByRole('alert')).toHaveText('The last day is before the first day.');
  await form.getByLabel('Last day').fill('2027-02-28');
  await expect(form.getByRole('alert')).toHaveCount(0);
  await form.getByRole('combobox', { name: 'Who sees it' }).click();
  await page.getByRole('option', { name: 'Only Sandals Grenada' }).click();
  await shot(page, 'ads-new');
  await form.getByRole('button', { name: 'Add ad' }).click();
  await expect.poll(() => calls.find((c) => c.action === 'save')).toEqual({ action: 'save', ad: {
    title: 'Island tours', message: 'Every Saturday from Grand Anse.', link: 'https://tours.test/saturday', image_url: 'https://files.test/upload.webp', video_url: 'https://files.test/upload.webp',
    starts_on: '2027-01-05', ends_on: '2027-02-28', placements: ['tablet', 'office_tv'], seconds: 15, company_id: 'a',
  } });
  await expect(form).toBeHidden();
  await expect(page.getByRole('list', { name: 'Advertisements, in turn order' }).getByRole('listitem')).toHaveCount(1);
});

test('a main admin changes an ad after adding it, hides it, moves it and deletes it', async ({ page }) => {
  const { calls } = await adminAds(page, [ad('a1', { title: 'First' }), ad('a2', { title: 'Second', order: 2 })]);
  await page.goto('/admin/ads');
  const items = page.getByRole('list', { name: 'Advertisements, in turn order' }).getByRole('listitem');
  await items.nth(1).getByRole('button', { name: 'Edit' }).click();
  const form = page.getByRole('dialog', { name: 'Change Second' });
  await expect(form.getByLabel('Title')).toHaveValue('Second');
  await form.getByLabel('Title').fill('Second, now longer');
  await form.getByLabel('Last day').fill('2027-03-01');
  await form.getByRole('button', { name: 'Save ad' }).click();
  await expect.poll(() => calls.find((c) => c.action === 'save')).toMatchObject({ action: 'save', id: 'a2', ad: { title: 'Second, now longer', ends_on: '2027-03-01', placements: ['passenger', 'tablet'] } });
  await expect(items.nth(1)).toContainText('Second, now longer');
  await items.nth(1).getByRole('button', { name: 'Hide' }).click();
  await expect.poll(() => calls.filter((c) => c.action === 'save').at(-1)).toEqual({ action: 'save', id: 'a2', ad: { active: false } });
  await expect(items.nth(1)).toContainText('Hidden');
  await expect(items.nth(0).getByRole('button', { name: 'Move First earlier' })).toBeDisabled();
  await items.nth(1).getByRole('button', { name: 'Move Second, now longer earlier' }).click();
  await expect.poll(() => calls.find((c) => c.action === 'move')).toEqual({ action: 'move', id: 'a2', direction: -1 });
  await expect(items.nth(0)).toContainText('Second, now longer');
  await items.nth(0).getByRole('button', { name: 'Delete Second, now longer' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete ad' }).click();
  await expect.poll(() => calls.find((c) => c.action === 'delete')).toEqual({ action: 'delete', id: 'a2' });
  await expect(items).toHaveCount(1);
});

test('on a phone the ads list and the form fit', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await adminAds(page, [ad('sale', { title: 'Airport pickups 20% off', message: 'Book in the app.', image_url: 'https://files.test/sale.webp', counts: { views: 1234, taps: 56, views_7d: 300, taps_7d: 9, by_place: { passenger: { views: 1234, taps: 56 } } } })]);
  await page.goto('/admin/ads');
  await expect(page.getByRole('list', { name: 'Advertisements, in turn order' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'New ad' }).click();
  const form = page.getByRole('dialog', { name: 'New advertisement' });
  await form.getByRole('checkbox', { name: 'Office TVs' }).scrollIntoViewIfNeeded();
  await expect(form.getByRole('checkbox', { name: 'Office TVs' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test('the passenger app takes turns with its ads, and counts each as seen once and Learn more as a tap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const calls = [];
  await mockFleet(page, { role: 'staff' });
  await page.route('**/functions/v1/ads', async (route) => {
    const body = route.request().postDataJSON() || {};
    calls.push(body);
    if (body.action === 'feed') return route.fulfill({ json: { ads: [
      { id: 'p1', title: 'Spice Island tours', message: 'Saturdays from Grand Anse.', image_url: '', link: 'https://tours.test/sat', seconds: 5 },
      { id: 'p2', title: 'Airport pickups', message: '20% off this month.', image_url: '', link: '', seconds: 5 },
    ] } });
    return route.fulfill({ json: { ok: true, counted: 1 } });
  });
  // The link opens in a new tab, which gets its requests from the browser context.
  await page.context().route('https://tours.test/**', (r) => r.fulfill({ status: 200, body: 'ok' }));
  await page.goto('/');
  const sponsor = page.getByRole('complementary', { name: 'Sponsored message' });
  await expect(sponsor).toContainText('Spice Island tours');
  await expect.poll(() => calls.filter((c) => c.action === 'seen').map((c) => c.ad_ids)).toEqual([['p1']]);
  await sponsor.scrollIntoViewIfNeeded();
  await shot(page, 'ads-passenger');
  expect(calls.find((c) => c.action === 'feed')).toEqual({ action: 'feed', place: 'passenger' });
  const popup = page.waitForEvent('popup');
  await sponsor.getByRole('link', { name: 'Learn more' }).click();
  await (await popup).close();
  await expect.poll(() => calls.find((c) => c.action === 'tap')).toEqual({ action: 'tap', place: 'passenger', ad_id: 'p1' });
  // Its turn ends after 5 seconds and the next one shows.
  await expect(sponsor).toContainText('Airport pickups', { timeout: 8000 });
  await expect.poll(() => calls.filter((c) => c.action === 'seen').map((c) => c.ad_ids)).toEqual([['p1'], ['p2']]);
  await expect(sponsor.getByRole('link', { name: 'Learn more' })).toHaveCount(0);
  // Back to the first: not counted again.
  await expect(sponsor).toContainText('Spice Island tours', { timeout: 8000 });
  expect(calls.filter((c) => c.action === 'seen')).toHaveLength(2);
});
