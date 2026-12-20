import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import QRCode from 'qrcode';
import { test as base, expect } from '@playwright/test';
import { signInProviders } from './helpers/supabaseAuth.js';

// The phone camera is a fake video of a real company join QR, so the scan
// itself runs end to end through the same scanner library as on a phone.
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
const camera = cameraOf('https://transittrack.example/join#code=ABCD2345EFGH');

const test = base.extend({
  launchOptions: [async ({ launchOptions }, use) => {
    await use({ ...launchOptions, args: [...(launchOptions.args || []), '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${camera}`] });
  }, { scope: 'worker' }],
});

async function mockApi(page, { signedIn = false } = {}) {
  const verifies = [];
  await page.addInitScript((signedIn) => { if (signedIn) localStorage.setItem('sb-localhost-auth-token',JSON.stringify({access_token:'mock-authenticated-session',refresh_token:'test-refresh-token',token_type:'bearer',expires_in:3600,expires_at:4102444800,user:{id:'test-user'}})); }, signedIn);
  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/functions/v1/companyAccess')) {
      const b = route.request().postDataJSON();
      if (b.action === 'verify') { verifies.push(b.code); return route.fulfill({ json: { company: { id: 'a', name: 'Company A' }, grant: 'b'.repeat(64) } }); }
      return route.fulfill({ status: 401, json: { error: 'Company code required' } });
    }
    if (url.includes('/functions/v1/entityAccess')) {
      const b = route.request().postDataJSON();
      if (!signedIn) return route.fulfill({ status: 401, json: { error: 'Not signed in' } });
      return route.fulfill({ json: { result: b.entity === 'User' ? { id: 'p', email: 'p@test.local', full_name: 'Pat Passenger', role: 'staff' } : [] } });
    }
    return route.fulfill({ json: { id: 'test-app', public_settings: { authentication_required: false } } });
  });
  await signInProviders(page);
  return verifies;
}

test('login screen scans a company QR and joins the passenger after they sign in', async ({ page }) => {
  await mockApi(page);
  await page.goto('/login');
  await page.getByRole('button', { name: 'Scan company QR code' }).click();
  await expect(page.getByRole('dialog', { name: 'Scan your company QR' })).toBeVisible();
  // The pop-up closes by itself on the scan.
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15000 });
  await expect(page.getByText('Company QR scanned.')).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('tt_pending_company_code'))).toBe('ABCD2345EFGH');
  await expect(page.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/register?returnTo=%2Fjoin');
});

test('company code screen scans the QR in a pop-up and lets the passenger in', async ({ page }) => {
  const verifies = await mockApi(page, { signedIn: true });
  await page.goto('/staff');
  await expect(page.getByText('Enter your company code')).toBeVisible();
  await page.getByRole('button', { name: 'Scan company QR code' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15000 });
  await expect.poll(() => verifies).toEqual(['ABCD2345EFGH']);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('tt_company_access_grant'))).toBe('b'.repeat(64));
});

for(const size of [{width:390,height:844},{width:1440,height:1000}]) {
 test('public welcome and sign-in fit '+size.width+' and keep access options',async({page})=>{
  await page.setViewportSize(size);await mockApi(page);
  await page.route('https://api.mapbox.com/**',r=>r.fulfill({status:404,body:''}));
  await page.route('**/api.open-meteo.com/**',r=>r.fulfill({json:{current:{temperature_2m:29,weather_code:0}}}));
  await page.goto('/');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading',{name:'Your bus, live from pickup to drop-off'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Create an account',exact:true})).toHaveAttribute('href','/register');
  await expect(page.locator('.tt-welcome-art')).toHaveJSProperty('complete',true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:'/tmp/tt-welcome-'+size.width+'.png',fullPage:true});
  await page.getByText('For drivers, office staff and bus tablets',{exact:true}).click();
  await expect(page.getByRole('link',{name:/Admin The office/})).toHaveAttribute('href','/login?returnTo=%2Fadmin');
  await page.goto('/login');
  await expect(page.getByRole('heading',{name:'Your journey starts here'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Continue with Google'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Scan company QR code'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Forgot password?'})).toHaveAttribute('href','/forgot-password');
  await page.getByLabel('Password',{exact:true}).fill('example-password');
  await page.getByRole('button',{name:'Show password'}).click();
  await expect(page.getByLabel('Password',{exact:true})).toHaveAttribute('type','text');
  await page.getByRole('button',{name:'Hide password'}).click();
  await expect(page.getByLabel('Password',{exact:true})).toHaveAttribute('type','password');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:'/tmp/tt-sign-in-'+size.width+'.png',fullPage:true});
 });
}
test('redesigned email sign-in keeps credentials and reports rejection',async({page})=>{
 await mockApi(page);
 let submitted;
 // Supabase Auth's password sign-in, turning the password down.
 await page.route('**/auth/v1/token?grant_type=password',r=>{submitted=r.request().postDataJSON();return r.fulfill({status:400,json:{code:'invalid_credentials',error_code:'invalid_credentials',msg:'Invalid login credentials'}})});
 await page.goto('/login?returnTo=%2Fstaff');
 await page.getByLabel('Email address or username',{exact:true}).fill('person@test.local');
 await page.getByLabel('Password',{exact:true}).fill('wrong-test-password');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page.getByRole('alert')).toBeVisible();
 expect(submitted).toMatchObject({email:'person@test.local',password:'wrong-test-password'});
 await expect(page.getByRole('button',{name:'Sign in',exact:true})).toBeEnabled();
});

test('company code screen takes a code typed with dashes and says plainly what went wrong', async ({ page }) => {
  await mockApi(page, { signedIn: true });
  const sent = [];
  let reply = { status: 403, json: { error: 'Invalid company code' } };
  // Registered last, so it answers the code checks.
  await page.route('**/functions/v1/companyAccess', (route) => {
    const b = route.request().postDataJSON();
    if (b.action !== 'verify') return route.fulfill({ status: 401, json: { error: 'Company code required' } });
    sent.push(b.code);
    return reply === 'offline' ? route.abort() : route.fulfill(reply);
  });
  await page.goto('/staff');
  const box = page.getByRole('textbox', { name: 'Company code' });
  const go = page.getByRole('button', { name: 'View live fleet' });
  // Too short: caught here, without using up a try.
  await box.fill('ABCD 2345');
  await go.click();
  await expect(page.getByRole('alert')).toHaveText('Company codes are 12 letters and numbers. This one has 8.');
  expect(sent).toEqual([]);
  // Dashes and spaces are dropped; a wrong code says so.
  await box.fill('abcd-2345-efgx');
  await go.click();
  await expect(page.getByRole('alert')).toHaveText("That code isn't right. Check it with your company: it's 12 letters and numbers.");
  expect(sent).toEqual(['ABCD2345EFGX']);
  reply = 'offline';
  await go.click();
  await expect(page.getByRole('alert')).toHaveText('No connection. Check your internet, then try again.');
  reply = { status: 401, json: { error: 'Sign in to continue' } };
  await go.click();
  await expect(page.getByRole('alert')).toHaveText("You're signed out. Sign in again, then enter the code.");
  reply = { json: { company: { id: 'a', name: 'Company A' }, grant: 'b'.repeat(64) } };
  await box.fill('ABCD 2345 EFGH');
  await go.click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('tt_company_access_grant'))).toBe('b'.repeat(64));
  expect(sent.at(-1)).toBe('ABCD2345EFGH');
});
