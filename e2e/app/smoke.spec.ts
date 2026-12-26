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

/**
 * Plays a song for a few seconds through the hidden window and drives it from the bar. Signed
 * in, the song shows up in that account's history.
 */
async function plays(page: Page): Promise<void> {
  const songs = page.getByRole('main').getByRole('region', { name: 'Пісні' });
  await songs
    .getByRole('button', { name: /^Відтворити: / })
    .first()
    .click();
  const bar = page.getByRole('contentinfo', { name: 'Плеєр' });
  const slow = { timeout: 45_000 };
  const pause = bar.getByRole('button', { name: 'Пауза' });
  const play = bar.getByRole('button', { name: 'Відтворити' });

  // Sound really runs: the clock leaves zero.
  await expect(pause).toBeVisible(slow);
  await expect(bar.getByTitle('Показати, скільки залишилось')).toHaveText(
    /^0:0[2-9]|^0:[1-5]/,
    slow,
  );
  await pause.click();
  await expect(play).toBeVisible();
  await play.click();
  await expect(pause).toBeVisible();

  // The next track of the radio that followed it.
  const title = bar.locator('.now .title');
  const first = await title.innerText();
  await bar.getByRole('button', { name: 'Наступний' }).click();
  await expect(title).not.toHaveText(first, slow);
  await pause.click(slow);
}

/** Reads the real site, as a guest or as whoever is signed in. It changes nothing there. */
async function showsMusic(page: Page): Promise<void> {
  const main = page.getByRole('main');
  const shelves = main.getByRole('region');
  const slow = { timeout: 30_000 };

  await expect(shelves.first()).toBeVisible(slow);
  // A cover that arrived: the content policy lets the site's picture hosts through.
  await expect
    .poll(
      () =>
        main
          .locator('img')
          .first()
          .evaluate((img) => img instanceof HTMLImageElement && img.naturalWidth > 0),
      slow,
    )
    .toBe(true);

  await page.keyboard.press('Control+Digit2');
  // A tile or a plain button, depending on what the site offers beside the charts in this region.
  await main.getByRole('button', { name: /^(Хіт-паради|Charts)$/ }).click(slow);
  await expect(main.getByRole('combobox', { name: 'Країна' })).toBeVisible(slow);
  await expect(shelves.first()).toBeVisible(slow);

  const box = page.getByRole('searchbox');
  await box.fill('Океан Ельзи');
  await box.press('Enter');
  await expect(main.getByRole('region', { name: 'Найкращий результат' })).toBeVisible(slow);
  await plays(page);
  await main.getByRole('group', { name: 'Фільтри' }).getByRole('button').nth(1).click();
  await expect(main.getByRole('listitem').first()).toBeVisible(slow);
  await page.keyboard.press('Control+Digit1');
  await page.keyboard.press('Control+Digit1');
}

test('the built app opens, shows music and its sign-in button works', async () => {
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
    // Not the sidebar: it folds away on a small screen, such as a build machine's.
    await expect(page.getByRole('searchbox')).toBeVisible();
    try {
      await showsMusic(page);
    } catch (error) {
      // Nobody can watch a build machine: keep what was on the screen.
      process.stdout.write(`${await page.locator('body').ariaSnapshot()}\n`);
      await page.screenshot({ path: test.info().outputPath('failure.png') });
      throw error;
    }

    const bar = page.getByRole('banner');
    const signIn = bar.getByRole('button', { name: 'Увійти' });
    await expect(signIn.or(bar.getByRole('button', { name: 'Обліковий запис' }))).toBeEnabled();
    // Signed in already: leave the session alone. Otherwise open the Google window and stop
    // there: only the person signs in.
    if (await signIn.isVisible()) {
      await signIn.click();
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
