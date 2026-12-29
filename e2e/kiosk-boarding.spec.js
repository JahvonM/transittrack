import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import QRCode from 'qrcode';
import { chromium } from '@playwright/test';
import { test, expect } from '@playwright/test';

// The bus boarding tablet, end to end, with the server mocked.
const TOKEN = 'a'.repeat(64);
const person = { id: 'p1', full_name: 'Maria Joseph', photo_url: '' };
const device = () => ({
  device_id: 'tab-1', paired: true, status: 'active', kiosk_type: 'bus_boarding', company_id: 'a', company_name: 'Spice Isle Tours',
  vehicle_id: 'bus-a', vehicle_name: 'Bus 12',
  context: { vehicle: { id: 'bus-a', name: 'Bus 12', capacity: 30, current_lat: 12.05, current_lng: -61.75 }, route: { stops: [{ name: 'Grand Anse', lat: 12.02, lng: -61.76 }] }, ads: [], occupancy: 4, today_count: 9 },
});

async function setup(page, { heartbeat = () => ({ json: device() }), checkIn = () => null, paired = true, queue } = {}) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(({ paired, TOKEN, queue }) => {
    if (paired) { localStorage.setItem('tt_kiosk_device_id', 'tab-1'); localStorage.setItem('tt_device_token_tab-1', TOKEN); }
    if (queue !== undefined) localStorage.setItem('tt_offline_checkins', queue);
  }, { paired, TOKEN, queue });
  await page.route('https://api.mapbox.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/api.open-meteo.com/**', (r) => r.fulfill({ json: { current: { temperature_2m: 29, weather_code: 1 } } }));
  const calls = [];
  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    let body = {};
    try { body = route.request().postDataJSON() || {}; } catch { /* no body */ }
    if (url.includes('/functions/v1/kioskHeartbeat')) return route.fulfill(heartbeat(body));
    if (url.includes('/functions/v1/pairKioskDevice')) { calls.push(['pair', body.pairing_code]); return route.fulfill({ json: { ...device(), device_token: TOKEN } }); }
    if (url.includes('/functions/v1/kioskCheckIn')) {
      calls.push([body.action, body.status || '']);
      const r = checkIn(body);
      if (r === 'abort') return route.abort('internetdisconnected');
      // Like the server: a both-way reader's card tap (auto_toggle) records by itself.
      if (r?.json?.staff && body.action === 'lookup_tag' && body.auto_toggle === true && r.json.automatic === undefined && [undefined, 'both'].includes(r.json.reader_mode))
        r.json = { ...r.json, automatic: true };
      if (r) return route.fulfill(r);
      if (body.action === 'offline_directory') return route.fulfill({ json: { staff: [] } });
      return route.fulfill({ status: 400, json: { error: 'Unknown action' } });
    }
    return route.fulfill({ json: { id: 'test-app', public_settings: { authentication_required: false } } });
  });
  return { calls, errors };
}

async function unlock(page) {
  const track = page.getByText('Slide to enter a code', { exact: true }).locator('..');
  const b = await track.boundingBox();
  await page.mouse.move(b.x + 36, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 30, b.y + b.height / 2, { steps: 12 });
  await page.mouse.up();
}
const tap = (page) => page.evaluate(() => {
  localStorage.setItem('tt_badge_reader', '1');
  window.dispatchEvent(new CustomEvent('tt-badge', { detail: '04FFEE' + Math.floor(Math.random() * 1e6) }));
});
async function inView(locator, page) {
  const b = await locator.boundingBox();
  const v = page.viewportSize();
  return !!b && b.y >= 0 && b.y + b.height <= v.height;
}

for (const [w, h] of [[1280, 800], [800, 1280], [1024, 600], [1920, 1200]]) {
  test(`boarding tablet keeps the slider and keypad on screen at ${w}x${h}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    const { errors } = await setup(page);
    await page.goto('/kiosk');
    const slider = page.getByText('Slide to enter a code', { exact: true }).locator('..');
    await expect(slider).toBeVisible();
    expect(await inView(slider, page)).toBe(true);
    await page.screenshot({path: `/tmp/boarding-home-${w}.png`, fullPage:true});
    await unlock(page);
    const submit = page.getByRole('button', { name: 'Submit code', exact: true });
    await expect(submit).toBeVisible();
    expect(await inView(submit, page)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}

test('card tap boards a passenger and the tablet locks again', async ({ page }) => {
  const { calls } = await setup(page, {
    checkIn: (b) => b.action === 'lookup_tag' ? { json: { staff: person, next_status: 'boarded', verification_grant: 'b'.repeat(64) } }
      : b.action === 'check_in' ? { json: { record: { staff_name: 'Maria Joseph', status: b.status }, occupancy: 5, today_count: 10 } } : null,
  });
  await page.goto('/kiosk');
  await expect(page.getByText('Slide to enter a code', { exact: true })).toBeVisible();
  await tap(page);
  // A two-way reader records the card by itself: no "boarding or exiting?".
  await expect(page.getByText(/Welcome aboard, Maria!/)).toBeVisible();
  await expect(page.getByText('Check in the same way again when you get off.')).toBeVisible();
  await expect(page.getByText('Are you boarding or exiting?')).toHaveCount(0);
  await expect(page.locator('.kiosk-mascot-idle, .kiosk-mascot-arm')).toHaveCount(0);
  await expect(page.getByText('Slide to enter a code', { exact: true })).toBeVisible({ timeout: 6000 });
  expect(calls.filter(([a]) => a === 'check_in')).toEqual([['check_in', 'boarded']]);
});

test('a repeated card tap says already recorded and records nothing new', async ({ page }) => {
  const at = new Date(Date.now() - 3 * 60_000).toISOString();
  const { calls } = await setup(page, {
    checkIn: (b) => b.action === 'lookup_tag' ? { json: { staff: person, next_status: 'off_board', reader_mode: 'both', already: { status: 'boarded', at }, verification_grant: 'b'.repeat(64) } }
      : b.action === 'check_in' ? { json: { record: { staff_name: 'Maria Joseph', status: b.status }, occupancy: 3, today_count: 9 } } : null,
  });
  await page.goto('/kiosk');
  await expect(page.getByText('Slide to enter a code', { exact: true })).toBeVisible();
  await tap(page);
  await expect(page.getByRole('status').filter({ hasText: 'Already recorded' })).toBeVisible();
  await expect(page.getByText(/Maria, you boarded at/)).toBeVisible();
  // A double tap is never asked "boarding or exiting", and nothing is sent.
  await expect(page.getByText('Are you boarding or exiting?')).toHaveCount(0);
  expect(calls.filter(([a]) => a === 'check_in')).toEqual([]);
  // Getting off is the next tap, after the short wait: no button to press.
  await expect(page.getByRole('button', { name: "I'm getting off" })).toHaveCount(0);
  await expect(page.getByText(/^Wait [12]m \d\ds, then tap again to get off\.$/)).toBeVisible();
});

test('the next card tap after boarding records getting off by itself', async ({ page }) => {
  const at = new Date(Date.now() - 20 * 60_000).toISOString();
  const { calls } = await setup(page, {
    checkIn: (b) => b.action === 'lookup_tag' ? { json: { staff: person, next_status: 'off_board', reader_mode: 'both', already: null, verification_grant: 'b'.repeat(64) } }
      : b.action === 'check_in' ? { json: { record: { staff_name: 'Maria Joseph', status: b.status, boarded_at: at }, occupancy: 3, today_count: 9 } } : null,
  });
  await page.goto('/kiosk');
  await expect(page.getByText('Slide to enter a code', { exact: true })).toBeVisible();
  await tap(page);
  await expect(page.getByText('See you later, Maria!')).toBeVisible();
  await expect(page.getByText('Exit recorded', { exact: true })).toBeVisible();
  expect(calls.filter(([a]) => a === 'check_in')).toEqual([['check_in', 'off_board']]);
});

test('a tablet without the new server still asks boarding or exiting', async ({ page }) => {
  const { calls } = await setup(page, {
    checkIn: (b) => b.action === 'lookup_tag' ? { json: { staff: person, next_status: 'boarded', automatic: false, verification_grant: 'b'.repeat(64) } }
      : b.action === 'check_in' ? { json: { record: { staff_name: 'Maria Joseph', status: b.status }, occupancy: 5, today_count: 10 } } : null,
  });
  await page.goto('/kiosk');
  await expect(page.getByText('Slide to enter a code', { exact: true })).toBeVisible();
  await tap(page);
  await expect(page.getByText('Are you boarding or exiting?')).toBeVisible();
  await page.getByRole('button', { name: /Boarding/ }).click();
  await expect(page.getByText(/Welcome aboard, Maria!/)).toBeVisible();
  expect(calls.filter(([a]) => a === 'check_in')).toEqual([['check_in', 'boarded']]);
});

test('a boarding-only tablet records the boarding straight away and refuses exits clearly', async ({ page }) => {
  const state = { refuse: false };
  const { calls } = await setup(page, {
    checkIn: (b) => b.action === 'lookup_tag' ? { json: { staff: person, next_status: 'boarded', reader_mode: 'boarding', already: null, verification_grant: 'b'.repeat(64) } }
      : b.action === 'check_in' ? (state.refuse
        ? { status: 409, json: { error: 'wrong_direction', message: 'This reader records boarding only. Tap the exit reader when you get off.' } }
        : { json: { record: { staff_name: 'Maria Joseph', status: b.status }, occupancy: 5, today_count: 10 } }) : null,
  });
  await page.goto('/kiosk');
  await expect(page.getByText('Slide to enter a code', { exact: true })).toBeVisible();
  await tap(page);
  await expect(page.getByText(/Welcome aboard, Maria!/)).toBeVisible();
  await expect(page.getByText('Boarding recorded', { exact: true })).toBeVisible();
  await expect(page.getByText('Are you boarding or exiting?')).toHaveCount(0);
  expect(calls.filter(([a]) => a === 'check_in')).toEqual([['check_in', 'boarded']]);
  await expect(page.getByText('Slide to enter a code', { exact: true })).toBeVisible({ timeout: 6000 });
  state.refuse = true;
  await tap(page);
  await expect(page.getByRole('alert').filter({ hasText: 'records boarding only' })).toBeVisible();
});

test('boarding tablet explains unknown cards, rate limits and lost pairing', async ({ page }) => {
  await page.clock.install();
  const state = { mode: 'unknown' };
  await setup(page, {
    checkIn: (b) => {
      if (b.action !== 'lookup_tag') return null;
      if (state.mode === 'unknown') return { status: 404, json: { error: 'badge_not_registered' } };
      if (state.mode === '429') return { status: 429, json: { error: 'Too many attempts' } };
      return { status: 401, json: { error: 'Invalid or unpaired kiosk device' } };
    },
  });
  await page.goto('/kiosk');
  await expect(page.getByText('Slide to enter a code', { exact: true })).toBeVisible();
  await tap(page);
  await expect(page.getByText(/This card isn't registered yet/)).toBeVisible();
  await expect(page.getByText('Slide to enter a code', { exact: true })).toBeVisible({ timeout: 6000 });
  state.mode = '429';
  await tap(page);
  await expect(page.getByText('Too many attempts. Try again in a minute.')).toBeVisible();
  await expect(page.getByText(/Connect to WiFi to verify/)).toHaveCount(0);
  await expect(page.getByText('Slide to enter a code', { exact: true })).toBeVisible({ timeout: 8000 });
  await page.clock.fastForward(16000);
  state.mode = 'unpaired';
  await tap(page);
  await expect(page.getByText(/pairing was reset/)).toBeVisible();
});

test('a typed code check-in is saved on the tablet when the connection drops', async ({ page }) => {
  await setup(page, {
    checkIn: (b) => b.action === 'lookup_code' ? { json: { staff: person, next_status: 'off_board', code_type: 'access', verification_grant: 'c'.repeat(64) } }
      : b.action === 'check_in' ? 'abort' : null,
  });
  await page.goto('/kiosk');
  await unlock(page);
  for (const d of '123456789012') await page.getByRole('button', { name: d, exact: true }).click();
  await page.getByRole('button', { name: 'Submit code', exact: true }).click();
  await expect(page.getByText('Are you boarding or exiting?')).toBeVisible();
  await page.getByRole('button', { name: /Exiting/ }).click();
  await expect(page.getByText('See you later, Maria!')).toBeVisible();
  await expect(page.getByText(/Saved offline/)).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tt_offline_checkins') || '[]').length)).toBe(1);
});

test('an unpaired tablet keeps the real reason on screen', async ({ page }) => {
  await setup(page, { heartbeat: () => ({ status: 401, json: { error: 'Device authentication required' } }) });
  await page.goto('/kiosk');
  await expect(page.getByText(/no longer paired/)).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByText(/no longer paired/)).toBeVisible();
});

test('pairing from a link removes the code from the address bar', async ({ page }) => {
  const { calls } = await setup(page, { paired: false });
  await page.goto('/kiosk?code=PAIRCODE123');
  await expect(page.getByText('Slide to enter a code', { exact: true })).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
  expect(calls[0]).toEqual(['pair', 'PAIRCODE123']);
});

test('a damaged saved check-in list does not crash the boarding tablet', async ({ page }) => {
  const { errors } = await setup(page, { queue: '{not json' });
  await page.goto('/kiosk');
  await expect(page.getByText('Slide to enter a code', { exact: true })).toBeVisible();
  await unlock(page);
  await expect(page.getByText(/Saved check-ins cannot be read/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit code', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the tablet shows the names on its saved card list', async ({ page }) => {
  const now = Date.now();
  await setup(page, {
    checkIn: (b) => b.action === 'offline_directory' ? {
      json: {
        version: 1, device_id: 'tab-1', company_id: 'a', vehicle_id: 'bus-a', directory_grant: 'd'.repeat(64),
        generated_at: new Date(now).toISOString(), expires_at: new Date(now + 3600_000).toISOString(),
        staff: [{ id: 'p2', full_name: 'Zane Charles', card_fingerprint: 'e'.repeat(64) }, { id: 'p1', full_name: 'Maria Joseph', card_fingerprint: 'f'.repeat(64) }],
      },
    } : null,
  });
  await page.goto('/kiosk');
  await page.getByRole('button', { name: /Passenger list: 2 cards/ }).click();
  const list = page.getByRole('list', { name: 'Passengers with cards' });
  await expect(list.getByRole('listitem')).toHaveText(['Maria Joseph', 'Zane Charles']);
  expect(await page.evaluate(() => localStorage.getItem('tt_boarding_card_index_v1'))).not.toMatch(/04[0-9A-F]{6}/);
});

test('the check-in slider only unlocks on a real slide, not a cancelled one or a tap', async ({ page }) => {
  const { errors } = await setup(page);
  await page.goto('/kiosk');
  const handle = page.getByRole('button', { name: 'Slide to enter a code' });
  await expect(handle).toBeVisible();
  const b = await handle.boundingBox();
  const track = await page.getByText('Slide to enter a code', { exact: true }).locator('..').boundingBox();
  // The system takes the gesture over half-way: springs back, stays locked.
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width - 30, b.y + b.height / 2, { steps: 8 });
  await handle.dispatchEvent('pointercancel', { pointerId: 1, isPrimary: true });
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Submit code', exact: true })).toHaveCount(0);
  // A tap explains what to do.
  await handle.click();
  await expect(page.getByText('Drag the arrow all the way to the right.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit code', exact: true })).toHaveCount(0);
  // Keyboard and screen readers can unlock too.
  await handle.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Submit code', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the boarding screen says when the card reader helper stops reaching it', async ({ page }) => {
  await page.clock.install();
  await setup(page);
  await page.addInitScript(() => localStorage.setItem('tt_badge_reader', '1'));
  await page.goto('/kiosk');
  await expect(page.getByText('Slide to enter a code', { exact: true })).toBeVisible();
  const warning = page.getByText("Card reader isn't connected to this screen.");
  await expect(warning).toHaveCount(0);
  // The helper reports every minute; after 4 silent minutes the screen says so.
  await page.clock.fastForward('04:00');
  await expect(warning).toBeVisible();
  // A report from the helper clears it.
  await page.evaluate(() => { window.__ttHelperHealth = { at: Date.now(), version: '1.7' }; });
  await page.clock.fastForward('00:31');
  await expect(warning).toHaveCount(0);
});

test('the boarding tablet cannot open other websites', async ({ page }) => {
  const { errors } = await setup(page);
  await page.goto('/kiosk');
  await expect(page.getByText('Slide to enter a code', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    const a = document.createElement('a');
    a.href = 'https://example.com/'; a.target = '_blank'; a.id = 'outside'; a.textContent = 'Outside link';
    a.style.cssText = 'position:fixed;top:0;left:0;z-index:99999;padding:20px;background:#fff';
    document.body.appendChild(a);
  });
  const popup = page.waitForEvent('popup', { timeout: 1500 }).catch(() => null);
  await page.locator('#outside').click();
  await expect(page.getByRole('status').filter({ hasText: "Other websites can't be opened" })).toBeVisible();
  expect(await popup).toBeNull();
  expect(await page.evaluate(() => window.open('https://example.com/'))).toBeNull();
  expect(new URL(page.url()).pathname).toBe('/kiosk');
  expect(errors).toEqual([]);
});

for(const size of [{width:1280,height:800},{width:800,height:1280},{width:1024,height:600}]){
 test('boarding loading fits '+size.width+'x'+size.height+' and opens immediately after response',async({page})=>{
  await page.setViewportSize(size);await setup(page);
  let release;const pending=new Promise(resolve=>{release=resolve});
  await page.route('**/functions/v1/kioskHeartbeat',async r=>{await pending;return r.fallback();});
  await page.goto('/kiosk');
  const loading=page.getByRole('region',{name:'McSween Transport loading screen'});
  await expect(loading).toBeVisible();
  await expect(loading.getByRole('status')).toHaveText('Connecting this tablet…');
  const bounds=await loading.locator('.tt-loading-progress').boundingBox();
  expect(bounds.y+bounds.height).toBeLessThanOrEqual(size.height);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const bus=await loading.locator('.tt-loading-bus').boundingBox();
  const title=await loading.getByRole('heading').boundingBox();
  expect(bus.y+bus.height).toBeLessThanOrEqual(title.y);
  await page.screenshot({path:'/tmp/tt-loading-boarding-'+size.width+'.png'});
  release();
  await expect(loading).toHaveCount(0);
  await expect(page.getByText('Slide to enter a code',{exact:true})).toBeVisible();
 });
}


test('home QR camera stays beside NFC and a card still reaches both actions', async ({page}) => {
  await page.setViewportSize({width:1024,height:600});
  // The boarding-or-exiting question (still asked for codes and QR, and by
  // tablets on an older server) fits beside the camera.
  const {calls,errors}=await setup(page,{checkIn:b=>b.action==='lookup_tag'?{json:{staff:person,next_status:'boarded',automatic:false,verification_grant:'b'.repeat(64)}}:null});
  await page.goto('/kiosk');
  await page.getByRole('button',{name:/Scan QR code/}).click();
  await expect(page.getByRole('region',{name:'Home QR scanner'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Welcome aboard',exact:true})).toBeVisible();
  expect(await inView(page.getByRole('button',{name:'Close camera'}),page)).toBe(true);
  await tap(page);
  await expect(page.getByText('Maria Joseph',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Boarding',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Exiting',exact:true})).toBeVisible();
  expect(await inView(page.getByRole('button',{name:'Boarding',exact:true}),page)).toBe(true);
  expect(await inView(page.getByRole('button',{name:'Exiting',exact:true}),page)).toBe(true);
  expect(await inView(page.getByRole('button',{name:'Cancel',exact:true}),page)).toBe(true);
  await page.screenshot({path:'/tmp/boarding-passenger-id.png',fullPage:true});
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(page.getByRole('button',{name:/Scan QR code/})).toBeVisible();
  expect(calls.filter(([a])=>a==='lookup_tag')).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('boarding home uses the actual company, counts and admin bus photo',async({page})=>{
 const custom=device();custom.company_name='Island Transit Co.';custom.context.vehicle.image_url='/images/transit-bus-3d.webp';
 await setup(page,{heartbeat:()=>({json:custom})});await page.goto('/kiosk');
 await expect(page.getByRole('group',{name:'Company banner'})).toContainText('Island Transit Co.');
 await expect(page.locator('.tt-board-brand')).toContainText('McSween Transport');
 await expect(page.locator('.tt-board-brand')).not.toContainText('TRANSITTRACK');
 // The card-tap animation shows the admin's own photo of this bus.
 await expect(page.locator('.tt-coastal-bus')).toHaveAttribute('src','/images/transit-bus-3d.webp');
 await expect(page.locator('.tt-board-occupancy')).toContainText('4');
 await expect(page.locator('.tt-board-occupancy')).toContainText('9 riders today');
});
function cameraOf(text) {
  const W = 480, H = 480;
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size, cell = Math.floor((W - 80) / (n + 8)), off = Math.floor((W - cell * n) / 2);
  const y = Buffer.alloc(W * H, 235);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (!qr.modules.get(r, c)) continue;
    for (let dy = 0; dy < cell; dy++) y.fill(16, (off + r * cell + dy) * W + off + c * cell, (off + r * cell + dy) * W + off + (c + 1) * cell);
  }
  const uv = Buffer.alloc((W / 2) * (H / 2), 128);
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, uv, uv]);
  const file = path.join(os.tmpdir(), `tt-qr-camera-${process.pid}.y4m`);
  fs.writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), frame, frame]));
  return file;
}

test('home QR decodes once and keeps Boarding and Exiting available',async()=>{
 const camera=cameraOf('tt-code:DEV-BOARDING-QR');
 const browser=await chromium.launch({args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture='+camera]});
 try{
 const page=await browser.newPage({viewport:{width:1024,height:600}});
 // Chromium's fake webcam has no front-camera metadata. Record the actual
 // request, then remove that constraint only in this isolated camera fixture.
 await page.addInitScript(()=>{
  const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia=(constraints)=>{
   window.testCameraFacing=constraints.video?.facingMode;
   const video={...constraints.video};delete video.facingMode;
   return original({...constraints,video});
  };
 });
 const {calls,errors}=await setup(page,{checkIn:b=>b.action==='lookup_code'?{json:{staff:person,next_status:'boarded',code_type:'qr',verification_grant:'b'.repeat(64)}}:null});
 await page.goto('/kiosk');await page.getByRole('button',{name:/Scan QR code/}).click();
 await expect(page.getByText('Maria Joseph',{exact:true})).toBeVisible({timeout:15000});
 await expect(page.getByRole('button',{name:'Boarding',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Exiting',exact:true})).toBeVisible();
 expect(calls.filter(([a])=>a==='lookup_code')).toHaveLength(1);
 expect(await page.evaluate(()=>window.testCameraFacing)).toEqual({exact:'user'});
 expect(errors).toEqual([]);
 }finally{await browser.close();fs.unlinkSync(camera);}
});


test('boarding scene assets load without a network after being saved',async({page,context})=>{
 await setup(page);await page.goto('/kiosk');
 await expect(page.getByRole('button',{name:/Scan QR code/})).toBeVisible();
 await page.evaluate(()=>navigator.serviceWorker.ready);
 await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
 await expect.poll(()=>page.evaluate(async()=>{
  const paths=['/images/boarding-coast.webp','/images/mcsween-van-cut.webp'];
  return (await Promise.all(paths.map(p=>caches.match(p,{cacheName:'tt-assets-v1'})))).every(Boolean);
 }),{timeout:30000}).toBe(true);
 await context.setOffline(true);
 const loaded=await page.evaluate(async()=>Promise.all(['/images/boarding-coast.webp','/images/mcsween-van-cut.webp'].map(async p=>{
  const r=await fetch(p);return r.ok && (await r.arrayBuffer()).byteLength>10000;
 })));
 expect(loaded).toEqual([true,true]);
});

async function installNativeHelper(page, enabled = true, bleEnabled = false, networkOptions = {}) {
  await page.addInitScript(({ enabled, bleEnabled, networkOptions }) => {
    let state = { available: true, enabled, status: enabled ? 'Connected' : 'Off', delivery: 'No tap yet', lastTapAt: 0, autoAcceptEnabled: false };
    const listeners = new Map();
    window.__nativeTapResults = [];
    window.__nativeReady = false;
    window.__emitNativeCard = raw => { for (const cb of listeners.get('card') || []) cb(raw); };
    const emitState = () => { for (const cb of listeners.get('readerState') || []) cb({ ...state }); };
    const nfc = {
      getState: async () => ({ ...state }),
      setReady: async ({ ready }) => { window.__nativeReady = ready; return { ...state }; },
      addListener: async (name, cb) => { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(cb); return { remove: async () => listeners.get(name).delete(cb) }; },
      acknowledge: async result => { window.__nativeTapResults.push(result); return { acknowledged: true }; },
      setEnabled: async ({ enabled }) => { state = { ...state, enabled, status: enabled ? 'Looking for USB reader' : 'Off' }; emitState(); return { ...state }; },
      rescan: async () => { state = { ...state, status: 'Reconnecting' }; emitState(); return { ...state }; },
    };
    const health = {
      getSnapshot: async () => ({ available: true, at: Date.now(), battery: 67, charging: true, batteryTemperature: 32.5, freeStorageMb: 8192, totalStorageMb: 32768, model: 'Test tablet', androidVersion: '10', network: 'wifi', internetValidated: true, cellular: { state: 'ready', carrier: 'FLOW', bars: 0 }, usbDevices: 1, reader: { ...state }, gps: { enabled: false }, events: [{ at: Date.now(), component: 'reader', code: 'READER_CONNECTED' }] }),
      openWifiSettings: async () => { window.__wifiSettingsOpened = true; },
      openHotspotSettings: async () => { window.__hotspotSettingsOpened = true; },
    };
    let bleState = { available: true, enabled: bleEnabled, status: 'Off', permissionGranted: true };
    window.__nativeBleEnabled = bleEnabled; window.__nativeBleReady = false;
    window.__emitNativeBle = value => { if (bleState.enabled && window.__nativeBleReady) for (const cb of listeners.get('boardingCode') || []) cb(value); };
    const ble = {
      getState: async () => ({ ...bleState }),
      addListener: nfc.addListener,
      setReady: async ({ ready }) => { window.__nativeBleReady = ready; return { ...bleState }; },
      setEnabled: async ({ enabled }) => { bleState = { ...bleState, enabled, status: enabled ? 'Ready as Bus 12' : 'Off' }; window.__nativeBleEnabled = enabled; for (const cb of listeners.get('receiverState') || []) cb({ ...bleState }); return { ...bleState }; },
      retry: async () => { window.__nativeBleRetried = true; return { ...bleState }; },
      openSettings: async () => { window.__nativeBluetoothSettingsOpened = true; },
    };
    let network = { available: true, enabled: !!networkOptions.enabled, capabilities: { managedWifi: !!networkOptions.managed, scanPermission: false, locationOn: true, writeSettings: false, hotspotOemPath: true }, wifi: { enabled: true, ssid: '', networks: [] }, hotspot: 'Off', hotspot_always: false };
    window.__nativeNetworkCommands = []; window.__nativeNetworkScanPrompts = 0;
    const networkEmit = () => { for (const cb of listeners.get('networkState') || []) cb({ ...network, at: Date.now() }); };
    const net = {
      getState: async () => ({ ...network, at: Date.now() }), addListener: nfc.addListener,
      setMode: async ({ mode }) => { window.__nativeNetworkMode = mode; },
      setEnabled: async ({ enabled }) => { network = { ...network, enabled }; networkEmit(); return { ...network }; },
      requestScanAccess: async () => { window.__nativeNetworkScanPrompts++; network.capabilities = { ...network.capabilities, scanPermission: true }; networkEmit(); return { ...network }; },
      openHotspotPermission: async () => { window.__nativeHotspotPermissionOpened = true; },
      execute: async ({ command }) => {
        window.__nativeNetworkCommands.push(command);
        let code = 'NETWORK_ERROR';
        if (command.type === 'wifi_scan') {
          code = network.capabilities.scanPermission ? 'WIFI_SCAN_COMPLETE' : 'LOCATION_PERMISSION_REQUIRED';
          if (network.capabilities.scanPermission) network.wifi = { ...network.wifi, networks: [{ ssid: 'Depot Test', bars: 4, lock: 'password' }], scanned_at: new Date().toISOString() };
        } else if (command.type === 'wifi_join') {
          code = network.capabilities.managedWifi ? 'WIFI_JOIN_CONNECTED' : 'MANAGED_WIFI_REQUIRED';
          if (network.capabilities.managedWifi) network.wifi = { ...network.wifi, ssid: command.ssid };
        }
        network.last_code = code; networkEmit(); return { id: command.id, code };
      },
    };
    window.__nativeControlCommands = []; window.__nativeWorkSafety = null;
    const control = {
      getState: async () => ({ available: true, deviceOwner: false, locked: false }),
      setWorkSafety: async value => { window.__nativeWorkSafety = value; },
      pendingReceipts: async () => ({ ids: [] }),
      execute: async value => { window.__nativeControlCommands.push(value); return { code: 'DEVICE_OWNER_REQUIRED', reported: true }; },
    };
    let reserved = false;
    window.__supportOffers = [];
    window.__supportReserve = value => { reserved = value; for(const cb of listeners.get('supportState') || []) cb({cameraReserved:reserved}); };
    const support = {
      getCapabilities: async () => ({remoteViewingReady:true,transport:"webrtc"}),
      getState: async () => ({cameraReserved:reserved}),
      addListener: async (name,cb) => nfc.addListener('supportState',cb),
      offer: async value => {window.__supportOffers.push(value);},
      stop: async () => window.__supportReserve(false),
    };
    window.__nativeKeepScreenOn = true;
    const recovery = { getState: async () => ({ available: true, screenControl: true, keepScreenOn: window.__nativeKeepScreenOn, defaultHome: false, screenRecovery: { available: true, state: 'ready', count: 0 } }),
      setKeepScreenOn: async ({enabled}) => { if(window.__failScreenChange) throw Error('Synthetic save failure'); window.__nativeKeepScreenOn = enabled; return {keepScreenOn:enabled}; },
      openHomeSettings: async () => { window.__nativeHomeSettingsOpened = true; } };
    const gps = { openAutoAcceptSettings: async () => { window.__autoAcceptSettingsOpened = true; } };
    const other = new Proxy({}, { get: (_, key) => key === 'addListener' ? async () => ({ remove: async () => {} }) : async () => ({}) });
    window.CapacitorPlatforms = { platforms: new Map(), currentPlatform: { name: 'android', getPlatform: () => 'android', isNativePlatform: () => true, isPluginAvailable: name => ['UsbNfc', 'TabletHealth', 'UsbGps', 'BoardingBluetooth', 'TabletRecovery', 'TabletNetwork', ...(networkOptions.support ? ['TabletSupport'] : []), ...(networkOptions.control ? ['TabletControl'] : [])].includes(name), registerPlugin: name => name === 'TabletSupport' ? support : name === 'TabletControl' ? control : name === 'TabletNetwork' ? net : name === 'TabletRecovery' ? recovery : name === 'BoardingBluetooth' ? ble : name === 'UsbNfc' ? nfc : name === 'TabletHealth' ? health : name === 'UsbGps' ? gps : other } };
  }, { enabled, bleEnabled, networkOptions });
}

test('integrated NFC reader correlates accepted taps and retries without duplicate boarding', async ({ page }) => {
  await installNativeHelper(page);
  const { calls, errors } = await setup(page, {
    checkIn: b => b.action === 'lookup_tag' ? { json: { staff: person, next_status: 'boarded', verification_grant: 'b'.repeat(64) } }
      : b.action === 'check_in' ? { json: { record: { staff_name: person.full_name, status: b.status }, occupancy: 5, today_count: 10 } } : null,
  });
  await page.goto('/kiosk');
  await expect.poll(() => page.evaluate(() => window.__nativeReady)).toBe(true);
  const raw = { uid: 'AABBCCDD', tapId: 'native-test-accepted-00001', at: await page.evaluate(() => Date.now()) };
  await page.evaluate(raw => window.__emitNativeCard(raw), raw);
  await expect(page.getByText(/Welcome aboard, Maria!/)).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__nativeTapResults)).toContainEqual({ tapId: raw.tapId, accepted: true });
  await page.evaluate(raw => window.__emitNativeCard(raw), raw);
  await expect.poll(() => page.evaluate(() => window.__nativeTapResults.length)).toBe(2);
  expect(calls.filter(([a]) => a === 'lookup_tag')).toHaveLength(1);
  expect(calls.filter(([a]) => a === 'check_in')).toHaveLength(1);
  expect(await page.evaluate(() => Object.values(localStorage).join(' '))).not.toContain(raw.uid);
  expect(errors).toEqual([]);
});

test('integrated NFC reader reports a rejection for that tap', async ({ page }) => {
  await installNativeHelper(page);
  await setup(page, { checkIn: b => b.action === 'lookup_tag' ? { status: 404, json: { error: 'badge_not_registered' } } : null });
  await page.goto('/kiosk');
  await expect.poll(() => page.evaluate(() => window.__nativeReady)).toBe(true);
  const tapId = 'native-test-rejected-00001';
  await page.evaluate(tapId => window.__emitNativeCard({ uid: '11223344', tapId, at: Date.now() }), tapId);
  await expect(page.getByText(/This card isn't registered yet/)).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__nativeTapResults)).toContainEqual({ tapId, accepted: false });
});

test('boarding settings expose integrated reader, USB auto-accept and tablet health behind the PIN', async ({ page }) => {
  await installNativeHelper(page, false);
  await setup(page, { checkIn: b => b.action === 'verify_settings_pin' ? { json: { ok: b.pin === '1234' } } : null });
  await page.goto('/kiosk');
  await expect(page.getByText('Slide to enter a code', { exact: true })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Use integrated USB card reader' })).toHaveCount(0);
  await page.locator('.tt-board-header').dispatchEvent('pointerdown');
  await page.waitForTimeout(3100);
  await page.locator('.tt-board-header').dispatchEvent('pointerup');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Bus PIN', { exact: true })).toBeVisible();
  for (const d of '1234') await dialog.getByRole('button', { name: d, exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Tablet settings', exact: true })).toBeVisible();
  // Card reader is the first section, open by default.
  const toggle = dialog.getByRole('switch', { name: 'Use integrated USB card reader' });
  await expect(toggle).not.toBeChecked(); await toggle.click(); await expect(toggle).toBeChecked();
  await dialog.getByRole('button', { name: 'Check the reader' }).click();
  await expect(dialog.getByText('Reconnecting', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Answer USB questions by itself', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__autoAcceptSettingsOpened)).toBe(true);
  await dialog.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Tablet health', exact: true }).click();
  await expect(dialog.getByText('Test tablet · Android 10')).toBeVisible();
  await expect(dialog.getByText('32.5°C', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Wi-Fi settings', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__wifiSettingsOpened)).toBe(true);
  await page.screenshot({ path: '/tmp/native-helper-boarding-settings.png', fullPage: true });
});

test('native Bluetooth uses existing code verification and confirms before boarding', async ({ page }) => {
  await installNativeHelper(page, true, true);
  const { calls, errors } = await setup(page, { checkIn: b =>
    b.action === 'lookup_code' ? { json: { staff: person, next_status: 'boarded', verification_grant: 'b'.repeat(64) } }
    : b.action === 'check_in' ? { json: { record: { staff_name: person.full_name, status: b.status }, occupancy: 5, today_count: 10 } } : null });
  await page.goto('/kiosk');
  await expect.poll(() => page.evaluate(() => window.__nativeBleReady)).toBe(true);
  const event = { id: 'ble-native-accepted-12345678', code: 'tt-code:QRTOKEN123456', at: await page.evaluate(() => Date.now()) };
  await page.evaluate(e => { window.__emitNativeBle(e); window.__emitNativeBle(e); }, event);
  await expect(page.getByText('Are you boarding or exiting?')).toBeVisible();
  expect(calls.filter(([a]) => a === 'lookup_code')).toHaveLength(1);
  expect(calls.filter(([a]) => a === 'check_in')).toHaveLength(0);
  await page.getByRole('button', { name: /Boarding/ }).click();
  await expect(page.getByText(/Welcome aboard, Maria!/)).toBeVisible();
  expect(calls.filter(([a]) => a === 'check_in')).toHaveLength(1);
  expect(await page.evaluate(() => Object.values(localStorage).join(' '))).not.toContain(event.code);
  expect(errors).toEqual([]);
});
test('native Bluetooth rejected and expired codes cannot board a passenger', async ({ page }) => {
  await installNativeHelper(page, true, true);
  const { calls } = await setup(page, { checkIn: b => b.action === 'lookup_code' ? { status: 403, json: { error: 'Boarding code rejected' } } : null });
  await page.goto('/kiosk');
  await expect.poll(() => page.evaluate(() => window.__nativeBleReady)).toBe(true);
  await page.evaluate(() => window.__emitNativeBle({ id: 'ble-native-expired-12345678', code: 'tt-code:QRTOKEN123456', at: Date.now() - 31000 }));
  await page.evaluate(() => window.__emitNativeBle({ id: 'ble-native-rejected-12345678', code: 'tt-code:QRTOKEN123456', at: Date.now() }));
  await expect(page.getByText("That phone's boarding code isn't recognized. Use your card, QR or code.", { exact: true })).toBeVisible();
  expect(calls.filter(([a]) => a === 'lookup_code')).toHaveLength(1);
  expect(calls.filter(([a]) => a === 'check_in')).toHaveLength(0);
});
test('native Bluetooth control remains behind the boarding settings PIN', async ({ page }) => {
  await installNativeHelper(page, true, false);
  await setup(page, { checkIn: b => b.action === 'verify_settings_pin' ? { json: { ok: true } } : null });
  await page.goto('/kiosk');
  await expect(page.getByRole('switch', { name: 'Use integrated Bluetooth boarding' })).toHaveCount(0);
  const bar = page.locator('.tt-board-header');
  await bar.dispatchEvent('pointerdown');
  await page.waitForTimeout(3100);
  await bar.dispatchEvent('pointerup');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Bus PIN', { exact: true })).toBeVisible();
  for (const n of ['1', '2', '3', '4']) await dialog.getByRole('button', { name: n, exact: true }).click();
  await dialog.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Bluetooth boarding', exact: true }).click();
  await expect(dialog.getByRole('switch', { name: 'Use integrated Bluetooth boarding' })).toBeVisible();
  await dialog.getByRole('switch', { name: 'Use integrated Bluetooth boarding' }).click();
  await expect.poll(() => page.evaluate(() => window.__nativeBleEnabled)).toBe(true);
  await dialog.getByRole('button', { name: 'Retry Bluetooth boarding', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__nativeBleRetried)).toBe(true);
  await dialog.getByRole('button', { name: 'Open Android Bluetooth settings', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__nativeBluetoothSettingsOpened)).toBe(true);
  await page.screenshot({ path: '/tmp/tt-ble-settings.png', fullPage: true });
  await dialog.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Startup', exact: true }).click();
  await dialog.getByRole('link', { name: 'Choose tablet screen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__nativeBleReady)).toBe(false);
});

test('startup recovery settings are PIN gated and never change Home automatically', async ({ page }) => {
  await installNativeHelper(page, false, false);
  await setup(page, { checkIn: b => b.action === 'verify_settings_pin' ? { json: { ok: b.pin === '1234' } } : null });
  await page.goto('/kiosk');
  await expect(page.getByRole('button', { name: 'Choose the Home app', exact: true })).toHaveCount(0);
  await page.locator('.tt-board-header').dispatchEvent('pointerdown');
  await page.waitForTimeout(3100);
  await page.locator('.tt-board-header').dispatchEvent('pointerup');
  const dialog = page.getByRole('dialog');
  for (const digit of '1234') await dialog.getByRole('button', { name: digit, exact: true }).click();
  await dialog.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Connection', exact: true }).click();
  await expect(dialog.getByText('FLOW · 0/4 signal (last reading)', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Android reports Internet access.', { exact: true })).toBeVisible();
  await dialog.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Startup', exact: true }).click();
  await expect(dialog.getByText("McSween Kiosk isn't the Home app yet.", { exact: true })).toBeVisible();
  await expect(dialog.getByText(/If the app's screen stops, it reopens by itself/)).toBeVisible();
  const screen = dialog.getByRole('switch', {name:'Keep screen on',exact:true});
  await expect(screen).toBeChecked();
  await screen.click(); await expect(screen).not.toBeChecked();
  expect(await page.evaluate(()=>window.__nativeKeepScreenOn)).toBe(false);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(screen).not.toBeChecked();
  await page.evaluate(()=>window.__failScreenChange=true);
  await screen.click(); await expect(screen).not.toBeChecked();
  await expect(dialog.getByText('Could not change the screen setting. Try again.')).toBeVisible();
  await page.evaluate(()=>window.__failScreenChange=false);
  await screen.click(); await expect(screen).toBeChecked();
  expect(await page.evaluate(() => window.__nativeHomeSettingsOpened)).toBeUndefined();
  await dialog.getByRole('button', { name: 'Choose the Home app', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__nativeHomeSettingsOpened)).toBe(true);
  await page.screenshot({ path: '/tmp/tt-recovery-settings.png', fullPage: true });
});

async function openNativeNetworkSettings(page) {
  await expect(page.getByText('Slide to enter a code', { exact: true })).toBeVisible();
  await page.locator('.tt-board-header').dispatchEvent('pointerdown');
  await page.waitForTimeout(3100);
  await page.locator('.tt-board-header').dispatchEvent('pointerup');
  const dialog = page.getByRole('dialog');
  for (const digit of '1234') await dialog.getByRole('button', { name: digit, exact: true }).click();
  await dialog.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Connection', exact: true }).click();
  return dialog;
}
test('integrated network settings are PIN gated and scan access is explicit', async ({ page }) => {
  await installNativeHelper(page, false, false);
  await setup(page, { checkIn: b => b.action === 'verify_settings_pin' ? { json: { ok: b.pin === '1234' } } : null });
  await page.goto('/kiosk');
  await expect(page.getByRole('switch', { name: 'Use integrated network controls' })).toHaveCount(0);
  const dialog = await openNativeNetworkSettings(page);
  expect(await page.evaluate(() => window.__nativeNetworkCommands.length)).toBe(0);
  await dialog.getByRole('switch', { name: 'Use integrated network controls' }).click();
  expect(await page.evaluate(() => window.__nativeNetworkScanPrompts)).toBe(0);
  await dialog.getByRole('button', { name: 'Allow Wi-Fi scan access', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__nativeNetworkScanPrompts)).toBe(1);
  await dialog.getByRole('button', { name: 'Scan nearby Wi-Fi', exact: true }).click();
  await expect(dialog.getByRole('list', { name: 'Integrated nearby Wi-Fi' })).toContainText('Depot Test');
  await expect(dialog.getByRole('button', { name: /Depot Test/ })).toBeDisabled();
  await expect(dialog.getByText(/Direct joining and Wi-Fi power changes are blocked/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Android Wi-Fi settings', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__wifiSettingsOpened)).toBe(true);
  await page.screenshot({ path: '/tmp/tt-native-network-settings.png', fullPage: true });
});
test('managed integrated Wi-Fi join keeps password off server and disk', async ({ page }) => {
  await installNativeHelper(page, false, false, { enabled: true, managed: true });
  await setup(page, { checkIn: b => b.action === 'verify_settings_pin' ? { json: { ok: true } } : null });
  await page.goto('/kiosk');
  const dialog = await openNativeNetworkSettings(page);
  await dialog.getByRole('button', { name: 'Allow Wi-Fi scan access', exact: true }).click();
  await dialog.getByRole('button', { name: 'Scan nearby Wi-Fi', exact: true }).click();
  await dialog.getByRole('button', { name: /Depot Test/ }).click();
  await dialog.getByRole('textbox', { name: 'Integrated Wi-Fi password' }).fill('PRIVATE-TEST-PASS');
  await dialog.getByRole('button', { name: 'Connect selected Wi-Fi', exact: true }).click();
  await expect(dialog.getByText('Wi-Fi: Depot Test', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.__nativeNetworkCommands.find(c => c.type === 'wifi_join'))).toMatchObject({ ssid: 'Depot Test', password: 'PRIVATE-TEST-PASS' });
  expect(await page.evaluate(() => Object.values(localStorage).join(' '))).not.toContain('PRIVATE-TEST-PASS');
  await expect(dialog.getByRole('textbox', { name: 'Integrated Wi-Fi password' })).toHaveCount(0);
});
test('integrated remote network completion is acknowledged on existing heartbeat', async ({ page }) => {
  await installNativeHelper(page, false, false, { enabled: true });
  await page.clock.install();
  let receipt = null;
  const cmd = { id: 'remote-network-12345678', type: 'wifi_join', ssid: 'Depot Test', password: 'PRIVATE-REMOTE-PASS' };
  await setup(page, { heartbeat: b => {
    if (b.network_ack === cmd.id) receipt = b;
    return { json: { ...device(), network_command: receipt ? null : cmd } };
  } });
  await page.goto('/kiosk');
  await expect.poll(() => page.evaluate(() => window.__nativeNetworkCommands.length)).toBe(1);
  await page.clock.fastForward(31000);
  await expect.poll(() => receipt?.network_result?.code).toBe('MANAGED_WIFI_REQUIRED');
  expect(receipt.network_result.id).toBe(cmd.id);
  expect(JSON.stringify(receipt)).not.toContain('PRIVATE-REMOTE-PASS');
  expect(await page.evaluate(() => Object.values(localStorage).join(' '))).not.toContain('PRIVATE-REMOTE-PASS');
});

test('privileged native handoff uses only command ID and device credential; saved work blocks reboot safety', async ({ page }) => {
  await page.clock.install();
  await installNativeHelper(page, false, false, { control: true });
  const commandId = 'c'.repeat(32);
  await setup(page, { queue: JSON.stringify([{ id: 'kept-local-work', state: 'needs_review' }]), heartbeat: () => ({ json: { ...device(), control_notice: { id: commandId, action: 'reboot', role: 'admin', url: 'http://ignored.invalid' } } }) });
  await page.goto('/kiosk');
  await expect.poll(() => page.evaluate(() => window.__nativeControlCommands.length)).toBe(1);
  expect(await page.evaluate(() => window.__nativeControlCommands[0])).toEqual({ device_id: 'tab-1', device_token: TOKEN, command_id: commandId });
  await expect.poll(() => page.evaluate(() => window.__nativeWorkSafety?.safe)).toBe(false);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tt_offline_checkins'))[0].id)).toBe('kept-local-work');
  const stored = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('tt_kiosk_device_')).map(([,v]) => v).join(''));
  expect(stored).not.toContain('control_notice');
  await page.clock.fastForward(181000);
  await page.clock.runFor(5100);
  expect(await page.evaluate(() => window.__nativeWorkSafety.safe)).toBe(false);
  await page.evaluate(() => localStorage.setItem('tt_offline_checkins', '[]'));
  await page.clock.runFor(5100);
  await expect.poll(() => page.evaluate(() => window.__nativeWorkSafety.safe)).toBe(true);
  await unlock(page);
  await page.clock.runFor(5100);
  expect(await page.evaluate(() => window.__nativeWorkSafety.safe)).toBe(false);
});

test('native support handoff forwards IDs only and releases the QR camera until viewing ends', async ({page})=>{
 await installNativeHelper(page,true,false,{support:true});
 const {errors}=await setup(page,{heartbeat:()=>({json:{...device(),support_notice:{id:'support-session',capability:'camera_back',token:'must-not-forward'}}})});
 await page.goto('/kiosk');
 await expect.poll(()=>page.evaluate(()=>window.__supportOffers.length)).toBeGreaterThan(0);
 expect(await page.evaluate(()=>window.__supportOffers[0])).toEqual({device_id:'tab-1',device_token:TOKEN,session_id:'support-session'});
 await page.getByRole('button',{name:/Scan QR code/}).click();
 await page.evaluate(()=>window.__supportReserve(true));
 await expect(page.getByText('QR camera paused while native camera capture is active.',{exact:false})).toBeVisible();
 await expect(page.getByText('Slide to enter a code',{exact:true})).toBeVisible();
 await page.evaluate(()=>window.__supportReserve(false));
 await expect(page.getByText('QR camera paused while native camera capture is active.',{exact:false})).toHaveCount(0);
 expect(errors).toEqual([]);
});

// Every boarding tablet screen a passenger meets, landscape and portrait:
// nothing spills sideways. With TT_SHOT_DIR set it also saves a picture.
for(const [orient,size] of [['landscape',{width:1280,height:800}],['portrait',{width:800,height:1280}]])test(`boarding tablet tour (${orient})`,async({page})=>{
 await page.setViewportSize(size);
 const state={mode:'known'};
 await setup(page,{checkIn:b=>b.action==='lookup_tag'?(state.mode==='known'?{json:{staff:person,next_status:'boarded',verification_grant:'b'.repeat(64)}}:{status:404,json:{error:'badge_not_registered'}})
  :b.action==='check_in'?{json:{record:{staff_name:'Maria Joseph',status:b.status},occupancy:5,today_count:10}}:null});
 const dir=process.env.TT_SHOT_DIR;
 const shot=async name=>{expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);if(dir){await page.waitForTimeout(350);await page.screenshot({path:`${dir}/kiosk-${orient}-${name}.png`});}};
 await page.goto('/kiosk');
 await expect(page.getByText('Slide to enter a code',{exact:true})).toBeVisible();
 await shot('home');
 await tap(page);
 await expect(page.getByText(/Welcome aboard, Maria!/)).toBeVisible();
 await shot('welcome');
 await expect(page.getByText('Slide to enter a code',{exact:true})).toBeVisible({timeout:6000});
 state.mode='unknown';
 await tap(page);
 await expect(page.getByText(/This card isn't registered yet/)).toBeVisible();
 await shot('unknown-card');
 await expect(page.getByText('Slide to enter a code',{exact:true})).toBeVisible({timeout:6000});
 await unlock(page);
 await page.waitForTimeout(500);
 await shot('code');
});

test('the top bar shows the tablet battery, red when it runs low', async ({ page }) => {
  // Kiosk mode hides Android's own status bar, so the kiosk shows the battery itself.
  await page.addInitScript(() => {
    const battery = { level: 0.12, charging: false, addEventListener() {}, removeEventListener() {} };
    Object.defineProperty(Navigator.prototype, 'getBattery', { value: () => Promise.resolve(battery), configurable: true });
  });
  await setup(page);
  await page.goto('/kiosk');
  const bar = page.locator('.tt-board-header');
  const level = bar.getByRole('img', { name: 'Battery 12%', exact: true });
  await expect(level).toBeVisible();
  await expect(level).toHaveAttribute('data-state', 'low');
  // Next to the connection light, inside the top bar.
  const [b, header] = await Promise.all([level.boundingBox(), bar.boundingBox()]);
  expect(b.y).toBeGreaterThanOrEqual(header.y);
  expect(b.y + b.height).toBeLessThanOrEqual(header.y + header.height);
});


test('the boarding tablet takes turns with its ads, plays a video muted, and sends how often each showed with a later check-in', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.clock.install();
  const beats = [];
  let failing = false;
  const withAds = () => {
    const d = device();
    d.context.ads = [
      { id: 'ad1', title: 'Island tours', message: 'Saturdays from Grand Anse.', image_url: 'https://files.test/poster.webp', video_url: 'https://files.test/clip.mp4', seconds: 5 },
      { id: 'ad2', title: 'Airport pickups', message: '20% off this month.', image_url: '', seconds: 5 },
    ];
    return d;
  };
  // The picture shows while the video loads; this video never does.
  const poster = fs.readFileSync(new URL('../public/images/boarding-coast.webp', import.meta.url));
  await page.context().route('https://files.test/**', (r) => r.request().url().endsWith('.webp') ? r.fulfill({ body: poster, headers: { 'content-type': 'image/webp' } }) : r.fulfill({ status: 404, body: '' }));
  await setup(page, { heartbeat: (body) => { beats.push(body); return failing ? { status: 503, json: { error: 'Busy' } } : { json: withAds() }; } });
  await page.goto('/kiosk');
  const ad = page.getByRole('region', { name: 'Announcement' });
  await expect(ad).toContainText('Island tours');
  await expect(ad.locator('video')).toHaveJSProperty('muted', true);
  await expect(ad.locator('video')).toHaveAttribute('src', 'https://files.test/clip.mp4');
  await expect(ad.locator('video')).toHaveAttribute('poster', 'https://files.test/poster.webp');
  if (process.env.TT_SHOT_DIR) await page.screenshot({ path: `${process.env.TT_SHOT_DIR}/ads-tablet.png` });
  expect(beats[0].ad_views).toBeUndefined();
  // Its 5 seconds are up: the next ad, with no video.
  await page.clock.fastForward(5000);
  await expect(ad).toContainText('Airport pickups');
  await expect(ad.locator('video')).toHaveCount(0);
  // The next check-in carries the counts. It fails, so they wait for the one after.
  failing = true;
  await page.clock.fastForward(37000);
  await expect.poll(() => beats.length).toBe(2);
  const lost = beats[1].ad_views;
  expect(lost.ad1).toBeGreaterThanOrEqual(1);
  expect(lost.ad2).toBeGreaterThanOrEqual(1);
  failing = false;
  await page.clock.fastForward(40000);
  await expect.poll(() => beats.length).toBe(3);
  for (const id of ['ad1', 'ad2']) expect(beats[2].ad_views[id]).toBeGreaterThanOrEqual(lost[id]);
});
