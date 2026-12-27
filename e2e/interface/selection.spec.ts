import type { Locator, Page } from '@playwright/test';

import type { View } from '../../src/bindings';
import { count, expect, historyFixture, mockApp, sendView, test, type Call } from './app-mock';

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

/** Where a row has no link of its own, so that the click is the row's. */
const bare = { x: 300, y: 12 } as const;

async function opened(page: Page, heading: string | RegExp): Promise<void> {
  await page.goto('/');
  await page.locator('.sidebar').getByRole('button', { name: 'Placeholder playlist 1' }).click();
  // The playlist's own page, not the one left behind it.
  await expect(page.getByRole('main').locator('.entity')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
}

function rows(page: Page): Locator {
  return page.getByRole('main').locator('.track');
}

function cover(page: Page, index: number): Locator {
  return rows(page).nth(index).locator('.play-cover');
}

function picked(page: Page): Locator {
  return page.getByRole('main').locator('.track[data-selected="true"]');
}

function bar(page: Page): Locator {
  return page.getByRole('toolbar', { name: 'Вибрані пісні' });
}

function sent(called: readonly Call[], command: string): unknown[] {
  return called
    .filter((call) => call.command === command)
    .map((call): unknown => JSON.parse(call.args));
}

test('Ctrl and Shift pick several rows and a bar says how many', async ({ page }) => {
  await mockApp(page, { session: signedIn });
  await opened(page, /./);
  await expect(rows(page).first()).toBeVisible();
  const total = await rows(page).count();

  await cover(page, 0).click({ position: bare });
  await expect(picked(page)).toHaveCount(1);
  await expect(bar(page)).toBeHidden();

  await cover(page, 2).click({ position: bare, modifiers: ['Control'] });
  await expect(picked(page)).toHaveCount(2);
  await expect(bar(page)).toContainText('Вибрано 2 пісні');

  await cover(page, 0).click({ position: bare, modifiers: ['Shift'] });
  await expect(picked(page)).toHaveCount(3);
  await expect(bar(page)).toContainText('Вибрано 3 пісні');
  expect(total).toBeGreaterThan(3);
  // Another's playlist offers no removal.
  await expect(bar(page).getByRole('button', { name: 'Видалити з плейлиста' })).toHaveCount(0);

  await bar(page).getByRole('button', { name: 'Очистити' }).click();
  await expect(picked(page)).toHaveCount(0);
  await expect(bar(page)).toBeHidden();
});

test('the arrows, Shift, Ctrl+A and Escape move the pick', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await opened(page, /./);
  await cover(page, 0).click({ position: bare });

  await page.keyboard.press('ArrowDown');
  await expect(rows(page).nth(1)).toHaveAttribute('data-selected', 'true');
  await expect(picked(page)).toHaveCount(1);
  await page.keyboard.press('Shift+ArrowDown');
  await expect(picked(page)).toHaveCount(2);
  await page.keyboard.press('Shift+ArrowUp');
  await expect(picked(page)).toHaveCount(1);
  await page.keyboard.press('Control+a');
  await expect(picked(page)).toHaveCount(await rows(page).count());
  await page.keyboard.press('Escape');
  await expect(picked(page)).toHaveCount(0);

  // Enter plays one row of the pick, not all of them.
  await cover(page, 0).click({ position: bare });
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Enter');
  await expect.poll(() => count(called, 'player_play')).toBe(1);
});

test('the bar queues the picked tracks, next or at the end', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await opened(page, /./);
  await cover(page, 0).click({ position: bare });
  await cover(page, 1).click({ position: bare, modifiers: ['Control'] });
  await expect(bar(page).getByRole('button', { name: 'Грати наступною' })).toBeDisabled();
  await sendView(page, playing);

  await bar(page).getByRole('button', { name: 'Грати наступною' }).click();
  await bar(page).getByRole('button', { name: 'Додати до черги' }).click();
  await expect.poll(() => count(called, 'player_enqueue')).toBe(2);
  expect(sent(called, 'player_enqueue')).toMatchObject([
    { request: { kind: 'tracks' }, next: true },
    { request: { kind: 'tracks' }, next: false },
  ]);
  const [next] = sent(called, 'player_enqueue');
  expect(next).toHaveProperty('request.videoIds.length', 2);

  await bar(page).getByRole('button', { name: 'Додати до плейлиста…' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('a modified double click plays nothing', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await opened(page, /./);
  await cover(page, 0).dblclick({ position: bare, modifiers: ['Control'] });
  await cover(page, 1).dblclick({ position: bare, modifiers: ['Shift'] });
  expect(count(called, 'player_play')).toBe(0);
  await cover(page, 1).dblclick({ position: bare });
  await expect.poll(() => count(called, 'player_play')).toBe(1);
});

test('several tracks leave one’s own playlist and come back in order', async ({ page }) => {
  const called = await mockApp(page, {
    session: signedIn,
    ownPlaylist: true,
    added: {
      kind: 'added',
      rows: [
        { videoId: 'eWiHX_xWa6Y', setVideoId: 'NEW0' },
        { videoId: 'OMOGaugKpzs', setVideoId: 'NEW1' },
      ],
    },
  });
  await opened(page, 'Placeholder own playlist');
  const titles = await rows(page).locator('.title').allTextContents();
  await cover(page, 0).click({ position: bare });
  await page.keyboard.press('Control+a');

  await bar(page).getByRole('button', { name: 'Видалити з плейлиста' }).click();
  await expect(rows(page)).toHaveCount(0);
  await expect.poll(() => count(called, 'playlist_remove')).toBe(1);
  expect(sent(called, 'playlist_remove')).toMatchObject([
    { rows: [{ setVideoId: '289F4A46DF0A30D2' }, { setVideoId: '56B44F6D10557CC6' }] },
  ]);

  await page.locator('.toasts').getByRole('button', { name: 'Скасувати' }).click();
  await expect(rows(page).locator('.title')).toHaveText(titles);
  // The first goes in front of the second under the second's new name.
  await expect.poll(() => count(called, 'playlist_move')).toBe(1);
  expect(sent(called, 'playlist_move')).toMatchObject([
    { moves: [{ setVideoId: 'NEW0', successor: 'NEW1' }] },
  ]);
});

test('several listens leave the history at once', async ({ page }) => {
  const listens = historyFixture().flatMap((day) => day.entries);
  await mockApp(page, { session: signedIn });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Обліковий запис' })).toBeVisible();
  await page.getByRole('button', { name: 'Бібліотека' }).click();
  await page.getByRole('button', { name: 'Історія' }).click();
  await expect(rows(page)).toHaveCount(listens.length);

  // The pick runs from one day into the next.
  await cover(page, 0).click({ position: bare });
  await cover(page, listens.length - 1).click({ position: bare, modifiers: ['Shift'] });
  await expect(picked(page)).toHaveCount(listens.length);
  await page.keyboard.press('Delete');
  await expect(rows(page)).toHaveCount(
    listens.filter(({ removal }) => (removal ?? null) === null).length,
  );
  await expect(page.locator('.toasts')).toContainText(/Видалено \d+ з історії/);
});

test('the tip about picking several is shown until closed', async ({ page }) => {
  await mockApp(page, { session: signedIn });
  await opened(page, /./);
  const tip = page.getByRole('note');
  await expect(tip).toContainText('Виберіть кілька треків');
  await tip.getByRole('button', { name: 'Закрити підказку' }).click();
  await expect(tip).toHaveCount(0);
  await page.reload();
  await opened(page, /./);
  await expect(rows(page).first()).toBeVisible();
  await expect(tip).toHaveCount(0);
});
