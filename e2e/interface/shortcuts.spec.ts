import type { Page } from '@playwright/test';

import type { View } from '../../src/bindings';
import { count, expect, mockApp, sendView, test, type Call } from './app-mock';

const signedIn = { kind: 'signedIn' } as const;

const playing: View = {
  paused: false,
  elapsedMs: 1000,
  volume: 100,
  muted: false,
  repeat: 'off',
  shuffle: false,
  ad: false,
  buffering: false,
  held: false,
  song: { videoId: 'track0', title: 'Обійми', artist: 'Океан Ельзи', durationMs: 240_000 },
};

async function opened(page: Page, heading: string | RegExp): Promise<void> {
  await page.goto('/');
  await page.locator('.sidebar').getByRole('button', { name: 'Placeholder playlist 1' }).click();
  // The playlist's own page, not the one left behind it.
  await expect(page.getByRole('main').locator('.entity')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
}

function playerPage(page: Page) {
  return page.getByRole('region', { name: 'Сторінка програвача' });
}

function sent(called: readonly Call[], command: string): unknown[] {
  return called
    .filter((call) => call.command === command)
    .map((call): unknown => JSON.parse(call.args));
}

test('Ctrl+F goes to the filter of the page, and to search where there is none', async ({
  page,
}) => {
  await mockApp(page, { session: signedIn });
  await opened(page, /./);
  await page.keyboard.press('Control+f');
  await expect(page.getByRole('searchbox', { name: 'Фільтр' })).toBeFocused();

  await page.locator('.sidebar').getByRole('button', { name: 'Головна' }).click();
  await page.keyboard.press('Control+f');
  await expect(page.getByRole('searchbox', { name: 'Пошук' })).toBeFocused();
});

test('Ctrl+N asks for a new playlist', async ({ page }) => {
  await mockApp(page, { session: signedIn });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Обліковий запис' })).toBeVisible();
  await page.keyboard.press('Control+n');
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('Ctrl+P opens the player page and Ctrl+Shift+F fills the screen', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await page.goto('/');
  // Without a track there is no player page to open.
  await page.keyboard.press('Control+p');
  await sendView(page, playing);
  await expect(page.getByRole('contentinfo', { name: 'Програвач' })).toBeVisible();
  await expect(playerPage(page)).toBeHidden();

  await page.keyboard.press('Control+p');
  await expect(playerPage(page)).toBeVisible();
  await page.keyboard.press('Control+p');
  await expect(playerPage(page)).toBeHidden();

  await page.keyboard.press('Control+Shift+F');
  await expect(playerPage(page)).toBeVisible();
  await expect
    .poll(() => sent(called, 'plugin:window|set_fullscreen'))
    .toEqual([{ label: 'main', value: true }]);
  await page.keyboard.press('Escape');
  await expect(playerPage(page)).toBeHidden();
  await expect.poll(() => count(called, 'plugin:window|set_fullscreen')).toBe(2);
});

test('Ctrl+Alt+U opens the queue where the layout makes AltGr of Ctrl+Alt', async ({ page }) => {
  await mockApp(page, { session: signedIn });
  await page.goto('/');
  await sendView(page, playing);
  await expect(page.getByRole('contentinfo', { name: 'Програвач' })).toBeVisible();

  // What Windows tells the page for Ctrl+Alt+U with a Ukrainian layout: AltGr and no more.
  const pressAltGrU = (selector: string) =>
    page.locator(selector).evaluate((target) => {
      const press = new KeyboardEvent('keydown', {
        key: 'ґ',
        code: 'KeyU',
        modifierAltGraph: true,
        bubbles: true,
        cancelable: true,
      });
      return target.dispatchEvent(press);
    });
  expect(await pressAltGrU('body')).toBe(false);
  await expect(playerPage(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(playerPage(page)).toBeHidden();

  // While something is being written it stays a letter.
  await page.keyboard.press('Control+l');
  await expect(page.getByRole('searchbox', { name: 'Пошук' })).toBeFocused();
  expect(await pressAltGrU('input[type="search"]')).toBe(true);
  await expect(playerPage(page)).toBeHidden();
});

test('Ctrl+Alt with an arrow moves the picked rows of one’s own playlist', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn, ownPlaylist: true });
  await opened(page, 'Placeholder own playlist');
  await sendView(page, playing);
  const rows = page.getByRole('main').locator('.track');
  const titles = await rows.locator('.title').allTextContents();
  await rows
    .first()
    .locator('.play-cover')
    .click({ position: { x: 300, y: 12 } });

  await page.keyboard.press('Control+Alt+ArrowDown');
  await expect(rows.locator('.title')).toHaveText(titles.toReversed());
  await expect.poll(() => count(called, 'playlist_move')).toBe(1);
  // The key moved the row and did not mute.
  expect(count(called, 'player_command')).toBe(0);

  await page.keyboard.press('Control+Alt+ArrowUp');
  await expect(rows.locator('.title')).toHaveText(titles);
});

test('Ctrl+Z takes a removal back and Ctrl+Shift+Z makes it again', async ({ page }) => {
  const called = await mockApp(page, {
    session: signedIn,
    ownPlaylist: true,
    added: { kind: 'added', rows: [{ videoId: 'eWiHX_xWa6Y', setVideoId: 'NEWPLACE' }] },
  });
  await opened(page, 'Placeholder own playlist');
  const rows = page.getByRole('main').locator('.track');
  const titles = await rows.locator('.title').allTextContents();
  await rows
    .first()
    .locator('.play-cover')
    .click({ position: { x: 300, y: 12 } });
  await page.keyboard.press('Delete');
  await expect(rows).toHaveCount(1);
  await expect(page.locator('.toasts')).toContainText('Видалено з плейлиста');

  await page.keyboard.press('Control+z');
  await expect(rows.locator('.title')).toHaveText(titles);
  await expect.poll(() => count(called, 'playlist_move')).toBe(1);

  await page.keyboard.press('Control+Shift+Z');
  await expect(rows).toHaveCount(1);
  await expect.poll(() => count(called, 'playlist_remove')).toBe(2);
  // By the place the row got when it was put back.
  expect(sent(called, 'playlist_remove')[1]).toMatchObject({ rows: [{ setVideoId: 'NEWPLACE' }] });

  await page.keyboard.press('Control+z');
  await expect(rows.locator('.title')).toHaveText(titles);
});

test('a two-finger swipe goes back and forward, but not over what scrolls', async ({ page }) => {
  await mockApp(page, { session: signedIn });
  await page.goto('/');
  const sidebar = page.locator('.sidebar');
  await sidebar.getByRole('button', { name: 'Огляд' }).click();
  await sidebar.getByRole('button', { name: 'Бібліотека' }).click();
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText('Бібліотека');

  // Each sweep has to rest before the next one counts.
  async function sweep(across: number, down = 0): Promise<void> {
    await page.waitForTimeout(300);
    await page.mouse.wheel(across, down);
  }

  await page.mouse.move(700, 300);
  await sweep(-300);
  await expect(heading).toHaveText('Огляд');
  await sweep(300);
  await expect(heading).toHaveText('Бібліотека');
  // A scroll down that drifts sideways is not a sweep.
  await sweep(-300, 600);
  await expect(heading).toHaveText('Бібліотека');
  // Behind a dialog nothing moves.
  await page.keyboard.press('Control+n');
  await expect(page.getByRole('dialog')).toBeVisible();
  await sweep(-300);
  await page.keyboard.press('Escape');
  await expect(heading).toHaveText('Бібліотека');
});
