import { defineConfig, devices } from '@playwright/test';

// Default browser tests intercept every API request with mocks. Legacy live
// specs are excluded: they need migration and separately authorized test sessions.
export default defineConfig({
  testDir: './e2e',
  testMatch: ['profile-photo.spec.js','ads.spec.js','tablet-recordings.spec.js','driver-landscape.spec.js','company-workspace.spec.js','operations-changes.spec.js','direct-tablet-viewer.spec.js','tablet-management.spec.js','kiosk-launch.spec.js','tablet-switch-screen.spec.js','admin-bootstrap.spec.js','admin-load-recovery.spec.js','admin-fast-open.spec.js','driver-portrait.spec.js','passenger-experience.spec.js','company-isolation.spec.js','kiosk-boarding.spec.js','map-location.spec.js','qr-login.spec.js','offline-update.spec.js','tablet-context.spec.js','saved-work.spec.js','message-notifications.spec.js','server-codes.spec.js','driver-phone.spec.js','driver-phone-runs.spec.js','dashboard-customise.spec.js','app-themes.spec.js','driver-account-admin.spec.js','driver-phone-shift.spec.js','driver-phone-step3.spec.js','notifications.spec.js','app-errors.spec.js','new-account.spec.js','update-reload.spec.js','route-road.spec.js','plan-pickups.spec.js','staff-schedule.spec.js','driver-road-stops.spec.js','saved-work-notice.spec.js','server-busy.spec.js','bluetooth-boarding.spec.js','phone-signin.spec.js','jobs.spec.js','driver-own-phone.spec.js','first-open.spec.js','website.spec.js','company-portal.spec.js','route-smoke.spec.js','passenger-rides.spec.js','card-states.spec.js','passenger-journey.spec.js','driver-manifest.spec.js','reader-settings.spec.js','fleet-workspace.spec.js','signup-day.spec.js','office-display.spec.js','office-displays-admin.spec.js','wall-remote.spec.js','button-sweep.spec.js','journey-share.spec.js','account-emails.spec.js','admin-hubs.spec.js','admin-alerts.spec.js','admin-connected.spec.js','driver-switch-bus.spec.js','parts-catalogue.spec.js','workshop.spec.js','workshop-models.spec.js','workshop-catalogue-edits.spec.js','workshop-stock-library.spec.js','workshop-search-scan-reorder.spec.js','workshop-scan-typed.spec.js','workshop-jobs.spec.js','admin-report-fault.spec.js','workshop-service.spec.js','sign-in-code.spec.js','email-confirmation.spec.js','screen-sizes.spec.js','signup-kiosk.spec.js','passenger-backup.spec.js','jobs-timeline.spec.js','new-job.spec.js','admin-tidy.spec.js','messaging-page.spec.js','master-report.spec.js','workshop-maintenance.spec.js','desktop-app.spec.js','fonts.spec.js','main-admin.spec.js','touch-behaviors.spec.js','operators.spec.js','documents.spec.js','ride-ratings.spec.js','text-size.spec.js','two-step.spec.js'],
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'npm run build:e2e && npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
});
