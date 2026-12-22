import { defineConfig } from '@playwright/test';

const deployed = process.env.BASE_URL;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: true,
  workers: 3,
  use: {
    baseURL: deployed ?? 'http://localhost:4173/',
    viewport: { width: 1400, height: 1000 },
    // CHROMIUM_PATH picks an installed browser instead of Playwright's own download.
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  // Set BASE_URL to run the same tests against the deployed site.
  webServer: deployed ? undefined : { command: 'npm run preview', url: 'http://localhost:4173/', reuseExistingServer: true },
});
