import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import path from 'node:path';

import { chromium, expect, test, type Browser, type Locator, type Page } from '@playwright/test';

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
 * in, the song shows up in that account's history. Answers `false` when a build machine got no
 * playback: the site need not play for the addresses such machines have.
 */
async function plays(page: Page): Promise<boolean> {
  const songs = page.getByRole('main').getByRole('region', { name: 'Пісні' });
  await songs
    .getByRole('button', { name: /^Відтворити: / })
    .first()
    .click();
  const bar = page.getByRole('contentinfo', { name: 'Програвач' });
  const slow = { timeout: 45_000 };
  const pause = bar.getByRole('button', { name: 'Пауза' });
  const play = bar.getByRole('button', { name: 'Відтворити' });

  // Sound really runs: the clock leaves zero.
  const refusal = page.getByRole('alert');
  await expect(pause.or(refusal).first()).toBeVisible(slow);
  if (await refusal.isVisible()) {
    const reason = await refusal.innerText();
    if (process.env['CI'] === undefined) throw new Error(`playback did not start: ${reason}`);
    test.info().annotations.push({ type: 'playback not checked', description: reason });
    process.stdout.write(`Playback not checked on this machine. The app said: ${reason}\n`);
    return false;
  }
  await expect(bar.getByTitle('Показати час, що залишився')).toHaveText(/^0:0[2-9]|^0:[1-5]/, slow);
  await pause.click();
  await expect(play).toBeVisible();
  await play.click();
  await expect(pause).toBeVisible();

  // The next track of the radio that followed it.
  const title = bar.locator('.now .title');
  const first = await title.innerText();
  await bar.getByRole('button', { name: 'Наступний' }).click();
  await expect(title).not.toHaveText(first, slow);
  await expect(pause).toBeVisible(slow);
  await obeys(bar);
  await opensPlayerPage(page);
  await addsToQueue(page);
  await pause.click(slow);
  return true;
}

/** The menu adds to the real queue: a song at its end, an album next. */
async function addsToQueue(page: Page): Promise<void> {
  const main = page.getByRole('main');
  const slow = { timeout: 45_000 };
  for (const [region, action, said] of [
    ['Пісні', 'Додати до черги', 'Додано до черги'],
    ['Альбоми', 'Грати наступною', 'Гратиме наступним'],
  ] as const) {
    await main
      .getByRole('region', { name: region })
      .getByRole('listitem')
      .nth(region === 'Пісні' ? 1 : 0)
      .click({ button: 'right' });
    await page.getByRole('menuitem', { name: action }).click();
    await expect(page.getByText(said)).toBeVisible(slow);
  }
}

/** The player page over the real queue: a jump in it, then what the site says about the track. */
async function opensPlayerPage(page: Page): Promise<void> {
  const slow = { timeout: 45_000 };
  const bar = page.getByRole('contentinfo', { name: 'Програвач' });
  const sheet = page.getByRole('region', { name: 'Сторінка програвача' });
  const title = bar.locator('.now .title');
  await bar.getByRole('button', { name: 'Черга', exact: true }).click();

  const rows = sheet.getByRole('list', { name: 'Черга' }).getByRole('listitem');
  await expect.poll(() => rows.count(), slow).toBeGreaterThan(3);
  await expect(sheet.locator('[aria-current="true"] .title')).toHaveText(await title.innerText());
  const third = rows.nth(3);
  const chosen = await third.locator('.title').innerText();
  await third.locator('button[aria-pressed]').dblclick();
  await expect(title).toHaveText(chosen, slow);
  await expect(sheet.locator('[aria-current="true"] .title')).toHaveText(chosen, slow);

  // The row menu reorders and shortens the real queue.
  const last = rows.last();
  const moved = await last.locator('.title').innerText();
  await last.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Грати наступною' }).click();
  await expect(sheet.locator('[aria-current="true"] + li .title')).toHaveText(moved, slow);
  const length = await rows.count();
  await rows.last().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Видалити з черги' }).click();
  await expect.poll(() => rows.count(), slow).toBe(length - 1);

  // What the site says about a track differs from one time to the next, so only that each tab
  // settles on an answer is checked, not on a failure.
  for (const tab of ['Текст', 'Схоже']) {
    const button = sheet.getByRole('tab', { name: tab });
    if (await button.isDisabled()) continue;
    await button.click();
    await expect(sheet.getByRole('status', { name: 'Завантаження' })).toBeHidden(slow);
    await expect(sheet.getByRole('tabpanel')).not.toBeEmpty();
    await expect(sheet.getByRole('alert')).toBeHidden();
    const answer = await sheet.getByRole('tabpanel').innerText();
    test.info().annotations.push({ type: tab, description: answer.slice(0, 200) });
    process.stdout.write(`${tab}: ${answer.slice(0, 200).replaceAll('\n', ' / ')}\n`);
  }
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
}

/** Elapsed and total time as the bar shows them, in seconds. */
async function times(bar: Locator): Promise<{ elapsed: number; total: number }> {
  const text = await bar.getByTitle('Показати час, що залишився').innerText();
  const seconds = (clock: string): number =>
    clock.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
  const [elapsed = '', total = ''] = text.split(' / ');
  return { elapsed: seconds(elapsed), total: seconds(total) };
}

/** Every control of the bar, against what the real page then reports. */
async function obeys(bar: Locator): Promise<void> {
  const slow = { timeout: 20_000 };
  await expect.poll(async () => (await times(bar)).total, slow).toBeGreaterThan(30);

  // A click in the middle of the line moves there; "previous" then starts the track over.
  await bar.getByRole('slider', { name: 'Позиція відтворення' }).click();
  await expect
    .poll(async () => {
      const { elapsed, total } = await times(bar);
      return Math.abs(elapsed / total - 0.5) < 0.1;
    }, slow)
    .toBe(true);
  await bar.getByRole('button', { name: 'Попередній' }).click();
  await expect.poll(async () => (await times(bar)).elapsed, slow).toBeLessThan(20);

  const volume = bar.getByRole('slider', { name: 'Гучність' });
  const before = await volume.inputValue();
  await volume.fill('35');
  await expect(volume).toHaveValue('35', slow);
  await bar.getByRole('button', { name: 'Вимкнути звук' }).click();
  await expect(volume).toHaveValue('0', slow);
  await bar.getByRole('button', { name: 'Увімкнути звук' }).click();
  await expect(volume).toHaveValue('35', slow);
  await volume.fill(before);

  for (const [from, to] of [
    ['Повтор: вимкнено', 'Повтор: усі'],
    ['Повтор: усі', 'Повтор: один'],
    ['Повтор: один', 'Повтор: вимкнено'],
  ] as const) {
    await bar.getByRole('button', { name: from }).click();
    await expect(bar.getByRole('button', { name: to })).toBeVisible(slow);
  }

  const shuffle = bar.getByRole('button', { name: 'Перемішати' });
  for (const pressed of ['true', 'false']) {
    await shuffle.click();
    await expect(shuffle).toHaveAttribute('aria-pressed', pressed, slow);
  }
}

/** The pages of an album, its artist and a playlist, from the search results and back. */
async function opensPages(page: Page, sound: boolean): Promise<void> {
  const main = page.getByRole('main');
  const back = page.getByRole('banner').getByRole('button', { name: 'Назад' });
  const rows = main.locator('.entity .rows > li');
  const bar = page.getByRole('contentinfo', { name: 'Програвач' });
  const slow = { timeout: 45_000 };
  const open = async (region: string): Promise<void> => {
    await main
      .getByRole('region', { name: region })
      .getByRole('button', { name: /^Відкрити: / })
      .first()
      .click();
    await expect(rows.first()).toBeVisible(slow);
  };

  // A track of an album plays on a double click.
  await open('Альбоми');
  if (sound) {
    await rows.first().locator('button[aria-pressed]').dblclick();
    await expect(bar.getByRole('button', { name: 'Пауза' })).toBeVisible(slow);
    await bar.getByRole('button', { name: 'Пауза' }).click();
  }

  await main.locator('.entity-owners button').first().click();
  await expect(main.locator('.hero h1')).toBeVisible(slow);
  await expect(main.getByRole('region').first()).toBeVisible(slow);
  await back.click();
  await back.click();

  await open('Плейлисти');
  await back.click();
}

/** Whether Windows has the entry that starts the app at sign-in. */
function startsAtSignIn(): boolean {
  const key = String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`;
  return spawnSync('reg', ['query', key, '/v', 'RutaWave']).status === 0;
}

/** The real settings, with the app's permissions: what they set is kept and told on. */
async function opensSettings(page: Page): Promise<void> {
  await page.keyboard.press('Control+Comma');
  const settings = page.getByRole('dialog', { name: 'Налаштування' });
  await expect(settings).toBeVisible();
  // The icon by the clock, there from the start, is taken away and made again.
  const tray = settings.getByRole('switch', { name: 'Значок у треї' });
  await expect(tray).toBeChecked();
  await tray.uncheck();
  await expect(settings.getByRole('alert')).toHaveCount(0);
  await tray.check();
  const click = settings.getByRole('switch', { name: 'Клік по значку ставить паузу' });
  await click.check();
  await click.uncheck();
  await expect(settings.getByRole('alert')).toHaveCount(0);
  // Windows itself holds this one: the entry appears there and goes again.
  const login = settings.getByRole('switch', { name: 'Відкривати під час входу в систему' });
  const had = await login.isChecked();
  await login.setChecked(!had);
  await expect.poll(startsAtSignIn).toBe(!had);
  await login.setChecked(had);
  await expect.poll(startsAtSignIn).toBe(had);
  await expect(settings.getByRole('alert')).toHaveCount(0);
  await settings.getByRole('tab', { name: 'Відтворення' }).click();
  const dislike = settings.getByRole('switch', { name: 'Показувати кнопку дизлайка' });
  await expect(dislike).toBeChecked();
  await dislike.uncheck();
  await expect(settings.getByRole('alert')).toHaveCount(0);
  await dislike.check();
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
}

/** The mini player in its own window: it hears the player, and closes itself. */
async function opensMiniPlayer(browser: Browser, page: Page): Promise<void> {
  const before = new Set(pages(browser));
  await page.keyboard.press('Control+Shift+M');
  await expect.poll(() => pages(browser).some((open) => !before.has(open))).toBe(true);
  const mini = pages(browser).find((open) => !before.has(open));
  if (mini === undefined) throw new Error('the mini player is gone');
  await expect(mini.getByText('Нічого не грає')).toBeVisible();
  await mini.getByRole('button', { name: 'Закрити міні-плеєр' }).click();
  await expect.poll(() => mini.isClosed()).toBe(true);
}

/** A second start with a link hands it to the app already running, and ends. */
async function followsLinks(page: Page): Promise<void> {
  const second = spawn(exe, ['rutawave://charts'], { stdio: 'ignore' });
  await expect.poll(() => second.exitCode, { timeout: 30_000 }).toBe(0);
  await expect(page.getByRole('main').getByRole('combobox', { name: 'Країна' })).toBeVisible({
    timeout: 30_000,
  });
  await page.keyboard.press('Control+Digit1');
  await page.keyboard.press('Control+Digit1');
}

/** Closing the window leaves the app by the clock, and a second start brings the window back. */
async function staysByTheClock(app: ChildProcess, page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Закрити вікно' }).click();
  // Long enough for a quit, which first sends what waits.
  await page.waitForTimeout(3000);
  expect(app.exitCode).toBeNull();
  const second = spawn(exe, [], { stdio: 'ignore' });
  await expect.poll(() => second.exitCode, { timeout: 30_000 }).toBe(0);
  await expect.poll(() => page.evaluate(() => document.visibilityState)).toBe('visible');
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

  const box = page.getByRole('searchbox', { name: 'Пошук' });
  await box.fill('Океан Ельзи');
  await box.press('Enter');
  await expect(main.getByRole('region', { name: 'Найкращий результат' })).toBeVisible(slow);
  await opensPages(page, await plays(page));
  await main.getByRole('group', { name: 'Фільтри' }).getByRole('button').nth(1).click();
  await expect(main.getByRole('listitem').first()).toBeVisible(slow);
  await page.keyboard.press('Control+Digit1');
  await page.keyboard.press('Control+Digit1');
}

test('the built app opens, shows music and its sign-in button works', async () => {
  const app = spawn(exe, [], {
    env: {
      ...process.env,
      // The test reads the Ukrainian words, on a machine that may speak English.
      RUTAWAVE_LANGUAGE: 'uk',
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${String(debugPort)}`,
    },
    stdio: 'ignore',
  });

  try {
    const browser = await connect();
    // Playwright would answer these by itself; a person would see them over the app.
    const asked: string[] = [];
    for (const context of browser.contexts()) {
      context.on('dialog', (dialog) => {
        asked.push(`${dialog.type()}: ${dialog.message()}`);
        void dialog.accept();
      });
    }
    const page = await mainPage(browser);
    const backdrop = await page.evaluate(() => document.documentElement.dataset['backdrop']);
    process.stdout.write(`Backdrop behind the window: ${backdrop ?? 'none'}\n`);
    // Not the sidebar: it folds away on a small screen, such as a build machine's.
    await expect(page.getByRole('searchbox', { name: 'Пошук' })).toBeVisible();
    // "Share" is offered only where the web view can open the system's window.
    const shares = await page.evaluate(() => 'share' in navigator);
    process.stdout.write(`Web Share in this WebView2: ${String(shares)}\n`);
    await opensSettings(page);
    await opensMiniPlayer(browser, page);
    await page.bringToFront();
    try {
      await showsMusic(page);
    } catch (error) {
      // Nobody can watch a build machine: keep what was on the screen.
      process.stdout.write(`${await page.locator('body').ariaSnapshot()}\n`);
      await page.screenshot({ path: test.info().outputPath('failure.png') });
      throw error;
    }
    await followsLinks(page);
    await staysByTheClock(app, page);
    // Above all, the player page must not ask to be kept when the app changes the track.
    expect(asked).toEqual([]);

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
