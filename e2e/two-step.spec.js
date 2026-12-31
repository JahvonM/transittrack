import { test, expect } from '@playwright/test';

// Two-step sign-in: when the server wants the authenticator code for this
// session, the app asks for it instead of sending the person back to log in.
test('an account with two-step sign-in is asked for its code, not sent to log in', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token: 'mock-authenticated-session', refresh_token: 'test-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: 'test-user' } }));
  });
  await page.route('https://api.mapbox.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/functions/v1/entityAccess')) return route.fulfill({ status: 401, json: { error: 'Enter the code from your authenticator app' } });
    if (url.includes('/functions/')) return route.fulfill({ json: {} });
    return route.fulfill({ json: { id: 'test-app', public_settings: { authentication_required: false } } });
  });
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  await expect(page).not.toHaveURL(/\/login/);
  await page.getByLabel('6-digit code').fill('12');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('alert')).toContainText('Type the 6 numbers');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
});
