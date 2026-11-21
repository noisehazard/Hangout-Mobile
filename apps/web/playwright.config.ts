import { defineConfig } from '@playwright/test';

/*
 * Runs against the local stack (Supabase with Realtime and Mailpit, see README). The web and API dev servers are
 * reused when already running and only started when absent. Browsers come from PLAYWRIGHT_BROWSERS_PATH.
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 180_000,
  expect: { timeout: 45_000 },
  workers: 1,
  reporter: 'list',
  use: { baseURL: 'http://localhost:3000', trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'npm run start:dev -w @hangout/api',
      url: 'http://localhost:4000/health',
      reuseExistingServer: true,
      timeout: 120_000,
      cwd: '../..',
    },
    {
      command: 'npm run dev -w @hangout/web',
      url: 'http://localhost:3000',
      reuseExistingServer: true,
      timeout: 120_000,
      cwd: '../..',
    },
  ],
});
