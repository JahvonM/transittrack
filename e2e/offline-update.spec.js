import { test, expect } from '@playwright/test';

// The service worker only switches the offline copy to a new version once
// every file of that version is saved, so a half-finished update can't leave
// a device unable to open.
const SHELL = 'tt-shell-v1';

async function ready(page) {
  await page.route('**/api/**', (r) => r.fulfill({ json: { id: 'test-app', public_settings: { authentication_required: false } } }));
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(async (name) => !!(await caches.match('/', { cacheName: name })), SHELL), { timeout: 30000 }).toBe(true);
  return page.evaluate(async (name) => (await (await caches.match('/', { cacheName: name })).text()), SHELL);
}
const stageNow = (page) => page.evaluate(() => new Promise((resolve) => {
  const ch = new MessageChannel();
  ch.port1.onmessage = (e) => resolve(e.data);
  navigator.serviceWorker.controller.postMessage({ type: 'tt-stage-update' }, [ch.port2]);
}));
async function newDeploy(context, oldHtml, { brokenFile }) {
  const entry = oldHtml.match(/src="(\/assets\/index-[^"]+\.js)"/)[1];
  const renamed = entry.replace('/index-', '/index-NEWBUILD-');
  const html = oldHtml.replace(entry, renamed);
  await context.route(/^http:\/\/localhost:4173\/(\?.*)?$/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: html }));
  await context.route('**' + renamed, async (r) => {
    if (brokenFile) return r.fulfill({ status: 404, body: '' });
    const real = await r.fetch({ url: 'http://localhost:4173' + entry });
    return r.fulfill({ response: real });
  });
  // A real release publishes its own list of files along with its page.
  await context.route('**/offline-manifest.json', async (r) => {
    const real = await (await r.fetch()).json();
    return r.fulfill({ json: { ...real, files: real.files.map((f) => ('/' + f === entry ? renamed.slice(1) : f)) } });
  });
  return renamed;
}

test('an update that cannot fully download keeps the last working version offline', async ({ page, context }) => {
  const oldHtml = await ready(page);
  const renamed = await newDeploy(context, oldHtml, { brokenFile: true });
  expect(await stageNow(page)).toEqual({ ok: false });
  const shell = await page.evaluate(async (name) => (await (await caches.match('/', { cacheName: name })).text()), SHELL);
  expect(shell).not.toContain(renamed);
  await context.unrouteAll();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
});

test('a complete update becomes the offline copy and opens with no connection', async ({ page, context }) => {
  const oldHtml = await ready(page);
  const renamed = await newDeploy(context, oldHtml, { brokenFile: false });
  expect(await stageNow(page)).toEqual({ ok: true });
  const shell = await page.evaluate(async (name) => (await (await caches.match('/', { cacheName: name })).text()), SHELL);
  expect(shell).toContain(renamed);
  await context.unrouteAll();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
});

// A phone kept opening a saved copy from weeks before whose Staff portal
// file was neither saved nor on the website any more; reloading opened the
// same broken copy again.
test('a saved copy missing one of its own screens is forgotten, and the next open comes from the website', async ({ page, context }) => {
  const oldHtml = await ready(page);
  const entry = oldHtml.match(/src="(\/assets\/index-[^"]+\.js)"/)[1];
  const screen = await page.evaluate(async (entry) => '/' + (await (await caches.match(entry)).text()).match(/assets\/StaffPortal-[\w-]+\.js/)[0], entry);
  await page.evaluate(async (screen) => (await caches.open('tt-assets-v1')).delete(screen), screen);
  await context.route('**' + screen, (r) => r.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' }));
  expect(await page.evaluate((screen) => fetch(screen).then((r) => r.status), screen)).toBe(404);
  expect(await page.evaluate(async (name) => !!(await caches.match('/', { cacheName: name })), SHELL)).toBe(false);
  await context.unrouteAll();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(async (name) => !!(await caches.match('/', { cacheName: name })), SHELL), { timeout: 30000 }).toBe(true);
  expect(await page.evaluate(async (screen) => !!(await caches.match(screen)), screen)).toBe(true);
});

test('a missing file of another version leaves the saved copy alone', async ({ page, context }) => {
  await ready(page);
  await context.route('**/assets/StaffPortal-OLDBUILD.js', (r) => r.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' }));
  expect(await page.evaluate(() => fetch('/assets/StaffPortal-OLDBUILD.js').then((r) => r.status))).toBe(404);
  expect(await page.evaluate(async (name) => !!(await caches.match('/', { cacheName: name })), SHELL)).toBe(true);
});

test('the saved copy opens a Home Screen tablet page with its own manifest, and stays the main page', async ({ page }) => {
  await ready(page);
  // Opened from the saved copy: the page names the sign-up app's manifest,
  // so iPad Safari saves an icon that opens /kiosk/signup.
  await page.goto('/kiosk/signup');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/signup.webmanifest?v=signup1');
  const html = await page.evaluate(async () => (await fetch('/kiosk/signup', { headers: { Accept: 'text/html' } })).text());
  expect(html).toContain('href="/signup.webmanifest?v=signup1"');
  // The saved copy itself is still the main page.
  const shell = await page.evaluate(async (name) => (await (await caches.match('/', { cacheName: name })).text()), SHELL);
  expect(shell).toContain('href="/manifest.webmanifest?v=mcsween1"');
});

test('every file the app asks devices to save really exists', async ({ request }) => {
  // A listed file that isn't in the build stops every device from saving a
  // new version (and some hosts answer it with the app's page, not "not found").
  const manifest = await (await request.get('/offline-manifest.json')).json();
  expect(manifest.files.length).toBeGreaterThan(20);
  for (const file of manifest.files) {
    const res = await request.get('/' + file);
    expect(res.status(), file).toBe(200);
    expect(res.headers()['content-type'] || '', file).not.toContain('text/html');
  }
});
