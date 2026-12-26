import { defineConfig, devices } from '@playwright/test';

// Edge ships with Windows and shares its engine with WebView2, so it needs no download there.
// Elsewhere Playwright's own Chromium is used, unless E2E_CHANNEL names an installed browser.
const channel = process.env['E2E_CHANNEL'] ?? (process.platform === 'win32' ? 'msedge' : undefined);
const browser = channel === undefined ? {} : { channel };

export default defineConfig({
  forbidOnly: process.env['CI'] !== undefined,
  reporter: 'list',
  projects: [
    {
      // The built interface in a browser, with the Rust side played by the test.
      name: 'interface',
      testDir: 'e2e/interface',
      use: { ...devices['Desktop Chrome'], ...browser, baseURL: 'http://localhost:4173' },
    },
    {
      // The real app on Windows, driven through WebView2. Build it first; run by hand.
      name: 'app',
      testDir: 'e2e/app',
      timeout: 240_000,
    },
  ],
  webServer: {
    command: 'pnpm vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
  },
});
