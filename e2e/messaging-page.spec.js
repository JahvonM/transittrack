import { test, expect } from '@playwright/test';

// Admin → Messaging, laid out like a phone's chat app: every chat on the
// left, newest first, with unread counts; the open conversation on the right
// with its box at the bottom. Messages to a driver and announcements to
// everyone start from New chat. On a phone the list and the chat take turns.
const SHOTS = process.env.TT_SHOT_DIR || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
// The page's clock is held at 11 in the morning, Grenada time, so a message
// from five minutes ago is always "Today", whenever the test runs.
const NOW = new Date('2026-11-10T15:00:00Z');
const ago = (minutes) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

const vehicles = [
  { id: 'bus-a', name: 'Bus A', driver_name: 'Kofi', driver_email: 'kofi@test.invalid', company_id: 'c1', company_name: 'Island Transit Co.', status: 'idle' },
  { id: 'bus-b', name: 'Bus B', driver_name: 'Ana', driver_email: 'ana@test.invalid', company_id: 'c1', company_name: 'Island Transit Co.', status: 'idle' },
];

async function open(page, { width = 1440, height = 900 } = {}) {
  const groupMessages = [
    { id: 'g1', vehicle_id: 'bus-a', vehicle_name: 'Bus A', channel: 'dispatch', sender_role: 'driver', sender_name: 'Kofi', text: 'Leaving the depot now', created_date: ago(90) },
    { id: 'g2', vehicle_id: 'bus-a', vehicle_name: 'Bus A', channel: 'dispatch', sender_role: 'admin', sender_name: 'Admin', text: 'Thanks Kofi', created_date: ago(85) },
    { id: 'g3', vehicle_id: 'bus-b', vehicle_name: 'Bus B', channel: 'staff', sender_role: 'staff', sender_name: 'Maria', text: 'Is the bus running late?', created_date: ago(5) },
  ];
  const broadcasts = [
    { id: 'b1', type: 'info', message: 'Pick up the guests at the hotel', driver_email: 'kofi@test.invalid', driver_name: 'Kofi', vehicle_name: 'Bus A', created_date: ago(60) },
    { id: 'b2', type: 'info', message: 'On my way', is_reply: true, driver_email: 'kofi@test.invalid', driver_name: 'Kofi', vehicle_name: 'Bus A', created_date: ago(30) },
  ];
  const created = { group: [], broadcast: [] };
  await page.clock.setFixedTime(NOW);
  await page.addInitScript((since) => {
    localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: 'isolated-test-session', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: 'admin-test' } }));
    localStorage.setItem('tt-map-engine', 'basic');
    // Messaging was first opened on this computer yesterday.
    localStorage.setItem('tt-chat-read', JSON.stringify({ __since: since }));
  }, ago(24 * 60));
  await page.route('https://api.mapbox.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/api/**', (r) => {
    const url = r.request().url();
    const body = r.request().postDataJSON?.() || {};
    if (url.includes('/functions/v1/entityAccess')) {
      if (body.entity === 'User') return r.fulfill({ json: { result: { id: 'admin-test', role: 'admin', full_name: 'Test Admin' } } });
      if (body.entity === 'AdminBootstrap') return r.fulfill({ json: { result: { datasets: Object.fromEntries(body.datasets.map((k) => [k, k === 'vehicles' ? vehicles : []])), errors: {} } } });
      if (body.entity === 'Vehicle') return r.fulfill({ json: { result: vehicles } });
      if (body.entity === 'GroupMessage' && body.operation === 'create') {
        const m = { ...body.data, id: `g-new-${created.group.length}`, created_date: NOW.toISOString() };
        created.group.push(body.data); groupMessages.unshift(m);
        return r.fulfill({ json: { result: m } });
      }
      if (body.entity === 'Broadcast' && body.operation === 'create') {
        const b = { ...body.data, id: `b-new-${created.broadcast.length}`, created_date: NOW.toISOString() };
        created.broadcast.push(body.data); broadcasts.unshift(b);
        return r.fulfill({ json: { result: b } });
      }
      if (body.entity === 'GroupMessage') return r.fulfill({ json: { result: groupMessages } });
      if (body.entity === 'Broadcast') return r.fulfill({ json: { result: broadcasts } });
      return r.fulfill({ json: { result: [] } });
    }
    if (url.includes('/functions/')) return r.fulfill({ json: {} });
    return r.fulfill({ json: { id: 'test-app', public_settings: { authentication_required: false } } });
  });
  await page.setViewportSize({ width, height });
  await page.goto('/admin/messaging');
  return created;
}

test('every chat in one list, newest first with unread counts; a chat opens beside it and sends', async ({ page }) => {
  const created = await open(page);
  const chats = page.getByRole('region', { name: 'Chats' });
  const rows = chats.getByRole('listitem');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Bus B · Passengers');
  await expect(rows.nth(0)).toContainText('Maria: Is the bus running late?');
  await expect(rows.nth(0).getByLabel('1 unread')).toBeVisible();
  await expect(rows.nth(1)).toContainText('Kofi');
  await expect(rows.nth(1)).toContainText('On my way');
  await expect(rows.nth(2)).toContainText('Bus A · Dispatch');
  await expect(rows.nth(2)).toContainText('You: Thanks Kofi');
  await expect(page.getByText('Pick a chat')).toBeVisible();
  // The chat bubble isn't on this page: it would sit on the Send button.
  await expect(page.getByRole('button', { name: /^Open messages/ })).toHaveCount(0);

  await rows.nth(0).getByRole('button').click();
  const chat = page.getByRole('region', { name: 'Chat: Bus B · Passengers' });
  await expect(chat.getByRole('log', { name: 'Messages' })).toContainText('Is the bus running late?');
  await expect(chat.getByText('Today', { exact: true })).toBeVisible();
  // Opening it marks it read.
  await expect(rows.nth(0).getByLabel('1 unread')).toHaveCount(0);
  await shot(page, 'msg-01-desktop');

  await chat.getByRole('textbox', { name: 'Message' }).fill('About ten minutes away');
  await chat.getByRole('button', { name: 'Send message' }).click();
  await expect(chat.getByRole('log')).toContainText('About ten minutes away');
  expect(created.group[0]).toMatchObject({ vehicle_id: 'bus-b', channel: 'staff', sender_role: 'admin', text: 'About ten minutes away' });
  await expect(rows.nth(0)).toContainText('You: About ten minutes away');

  // The driver's chat: what popped up on their screen, and their reply.
  await rows.filter({ hasText: 'Kofi' }).filter({ hasText: 'On my way' }).getByRole('button').first().click();
  const kofi = page.getByRole('region', { name: 'Chat: Kofi' });
  await expect(kofi.getByRole('log')).toContainText('Pick up the guests at the hotel');
  await expect(kofi.getByRole('log')).toContainText('On my way');
  await expect(kofi.getByText("Pops up on the driver's screen")).toBeVisible();
});

test('New chat sends an announcement to everyone, or a message to one driver', async ({ page }) => {
  const created = await open(page);
  await page.getByRole('button', { name: 'New chat' }).click();
  await page.getByRole('dialog', { name: 'New chat' }).getByRole('button', { name: /^Everyone/ }).click();
  const all = page.getByRole('region', { name: 'Chat: Everyone' });
  await all.getByLabel('Announcement title (optional)').fill('Road closed');
  await all.getByRole('textbox', { name: 'Message' }).fill('Use the bypass today');
  await all.getByRole('button', { name: 'Send message' }).click();
  await expect(all.getByRole('log')).toContainText('Use the bypass today');
  expect(created.broadcast[0]).toMatchObject({ type: 'info', title: 'Road closed', message: 'Use the bypass today' });
  expect(created.broadcast[0].driver_email).toBeUndefined();

  await page.getByRole('button', { name: 'New chat' }).click();
  await page.getByRole('dialog', { name: 'New chat' }).getByRole('button', { name: /^Ana/ }).click();
  const ana = page.getByRole('region', { name: 'Chat: Ana' });
  await ana.getByRole('textbox', { name: 'Message' }).fill('Please call the office');
  await ana.getByRole('button', { name: 'Send message' }).click();
  await expect(ana.getByRole('log')).toContainText('Please call the office');
  expect(created.broadcast[1]).toMatchObject({ type: 'info', message: 'Please call the office', driver_email: 'ana@test.invalid', driver_name: 'Ana', vehicle_name: 'Bus B' });

  // A bus chat on a channel with no messages yet.
  await page.getByRole('button', { name: 'New chat' }).click();
  const pick = page.getByRole('dialog', { name: 'New chat' });
  await pick.getByRole('button', { name: /^Bus A/ }).click();
  await page.getByRole('dialog', { name: 'Bus A: which chat?' }).getByRole('button', { name: 'Mechanic' }).click();
  await expect(page.getByRole('region', { name: 'Chat: Bus A · Mechanic' })).toBeVisible();
});

test('on a phone the list and the chat take turns', async ({ page }) => {
  await open(page, { width: 390, height: 844 });
  await expect(page.getByRole('region', { name: 'Chats' })).toBeVisible();
  await page.getByRole('region', { name: 'Chats' }).getByRole('listitem').first().getByRole('button').click();
  const chat = page.getByRole('region', { name: 'Chat: Bus B · Passengers' });
  await expect(chat).toBeVisible();
  await expect(page.getByRole('region', { name: 'Chats' })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await shot(page, 'msg-02-phone');
  await chat.getByRole('button', { name: 'Back to chats' }).click();
  await expect(page.getByRole('region', { name: 'Chats' })).toBeVisible();
});
