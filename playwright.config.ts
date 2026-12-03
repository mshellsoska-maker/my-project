import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against the LOCAL stack only (SQLite API + Vite dev server). Never point this at
 * public infrastructure. The API uses a throwaway database file so runs are isolated.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:5173', ...devices['Pixel 7'], launchOptions: { args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] } },
  webServer: [
    {
      command: 'pnpm --filter @parallel/api start:node',
      url: 'http://127.0.0.1:8787/api/v1/health',
      env: { PARALLEL_DB: '.data/e2e.sqlite', PARALLEL_FRESH_DB: '1', PORT: '8787' },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @parallel/web dev --host 127.0.0.1 --port 5173 --strictPort',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
