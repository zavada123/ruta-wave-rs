import { spawn } from 'node:child_process';
import path from 'node:path';

import { chromium, expect, test, type Browser, type Page } from '@playwright/test';

// Windows only. Build first with `pnpm tauri build`, then run `pnpm e2e:app`.
const exe = path.resolve('target/release/rutawave.exe');
const debugPort = 9333;

function pages(browser: Browser): Page[] {
  return browser.contexts().flatMap((context) => context.pages());
}

async function connect(): Promise<Browser> {
  let browser: Browser | undefined;
  await expect(async () => {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${String(debugPort)}`);
  }).toPass({ timeout: 30_000 });
  if (browser === undefined) throw new Error('WebView2 did not open its debugging port');
  return browser;
}

async function mainPage(browser: Browser): Promise<Page> {
  const isMain = (page: Page): boolean => page.url().startsWith('http://tauri.localhost');
  await expect.poll(() => pages(browser).some(isMain)).toBe(true);
  const page = pages(browser).find(isMain);
  if (page === undefined) throw new Error('the app window is gone');
  return page;
}

test('the built app opens and its sign-in button works', async () => {
  const app = spawn(exe, [], {
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${String(debugPort)}`,
    },
    stdio: 'ignore',
  });

  try {
    const browser = await connect();
    const page = await mainPage(browser);
    await expect(page.getByRole('heading', { name: 'RutaWave' })).toBeVisible();
    await expect(page.getByText(/^Версія \d/)).toBeVisible();

    const button = page.getByRole('button');
    await expect(button).toBeEnabled();
    // Signed in already: leave the session alone. Otherwise open the Google window and stop
    // there: only the person signs in.
    if ((await button.textContent()) === 'Увійти через Google') {
      await button.click();
      await expect(page.getByRole('status')).toHaveText('Увійдіть у вікні Google, що відкрилося.');
      await expect
        .poll(() =>
          pages(browser).some((open) => open.url().startsWith('https://accounts.google.com/')),
        )
        .toBe(true);
    }
  } finally {
    app.kill();
  }
});
