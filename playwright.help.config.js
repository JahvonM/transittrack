import { defineConfig } from '@playwright/test';

// Screens for the how-to videos, with every server call answered by made-up
// data (e2e/help, e2e/helpers). Not part of the regression tests: run by
// .github/workflows/help-screens.yml. Some shots load real map tiles.
export default defineConfig({
  testDir: './e2e/help',
  fullyParallel: true,
  workers: 2,
  retries: 0,
  timeout: 120000,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4173', deviceScaleFactor: 2 },
  webServer: {
    command: 'npm run build:e2e && npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180000,
  },
});
