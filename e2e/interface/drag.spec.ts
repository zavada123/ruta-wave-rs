import type { Locator, Page } from '@playwright/test';

import type { Queue, View } from '../../src/bindings';
import { count, expect, mockApp, sendQueue, sendView, test, type Call } from './app-mock';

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

const queue: Queue = {
  offset: 0,
  entries: ['Обійми', 'Без бою', 'Квітка'].map((title, index) => ({
    videoId: `track${String(index)}`,
    title,
    artist: 'Океан Ельзи',
    artists: [],
    selected: index === 0,
  })),
};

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

function playlist(page: Page, name: string): Locator {
  return page.locator('.sidebar').getByRole('button', { name });
}

function sent(called: readonly Call[], command: string): unknown[] {
  return called
    .filter((call) => call.command === command)
    .map((call): unknown => JSON.parse(call.args));
}

/** A row is taken by its middle, where nothing of its own is. */
const grip = { x: 300, y: 12 } as const;

test('a row dropped on a list of the side joins it; on the liked songs it is liked', async ({
  page,
}) => {
  const called = await mockApp(page, { session: signedIn });
  await opened(page, /./);

  await rows(page)
    .first()
    .dragTo(playlist(page, 'Placeholder playlist 2'), { sourcePosition: grip });
  await expect.poll(() => count(called, 'playlist_add')).toBe(1);
  await expect(page.locator('.toasts')).toContainText('Додано до «Placeholder playlist 2»');

  await rows(page).first().dragTo(playlist(page, 'Вподобана музика'), { sourcePosition: grip });
  await expect.poll(() => count(called, 'rate')).toBe(1);
  expect(sent(called, 'rate')).toMatchObject([{ rating: 'like' }]);
});

test('a picked row takes the whole pick with it', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await opened(page, /./);
  const covers = rows(page).locator('.play-cover');
  await covers.nth(0).click({ position: grip });
  await covers.nth(1).click({ position: grip, modifiers: ['Control'] });
  await rows(page)
    .nth(1)
    .dragTo(playlist(page, 'Placeholder playlist 2'), { sourcePosition: grip });
  await expect.poll(() => count(called, 'playlist_add')).toBe(1);
  expect(sent(called, 'playlist_add')[0]).toHaveProperty('videoIds.length', 2);
});

test('rows of one’s own playlist change places, and that can be taken back', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn, ownPlaylist: true });
  await opened(page, 'Placeholder own playlist');
  const titles = await rows(page).locator('.title').allTextContents();

  // The second row to the top half of the first.
  await rows(page)
    .nth(1)
    .dragTo(rows(page).nth(0), { sourcePosition: grip, targetPosition: { x: 300, y: 4 } });
  await expect(rows(page).locator('.title')).toHaveText(titles.toReversed());
  await expect(page.locator('.toasts')).toContainText('Переміщено в плейлисті');
  expect(sent(called, 'playlist_move')).toMatchObject([
    { moves: [{ setVideoId: '56B44F6D10557CC6', successor: '289F4A46DF0A30D2' }] },
  ]);

  await page.locator('.toasts').getByRole('button', { name: 'Скасувати' }).click();
  await expect(rows(page).locator('.title')).toHaveText(titles);
  await expect.poll(() => count(called, 'playlist_move')).toBe(2);
  expect(sent(called, 'playlist_move')[1]).toMatchObject({
    moves: [{ setVideoId: '56B44F6D10557CC6', successor: null }],
  });
});

test('another’s playlist keeps its order', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await opened(page, /./);
  await rows(page)
    .nth(1)
    .dragTo(rows(page).nth(0), { sourcePosition: grip, targetPosition: { x: 300, y: 4 } });
  expect(count(called, 'playlist_move')).toBe(0);
});

test('a row dropped on the bar plays next', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await opened(page, /./);
  await sendView(page, playing);
  const bar = page.getByRole('contentinfo', { name: 'Програвач' });
  await rows(page)
    .first()
    .dragTo(bar, { sourcePosition: grip, targetPosition: { x: 200, y: 30 } });
  await expect.poll(() => count(called, 'player_enqueue')).toBe(1);
  expect(sent(called, 'player_enqueue')).toMatchObject([
    { request: { kind: 'tracks' }, next: true },
  ]);
});

test('rows of the queue change places', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await page.goto('/');
  await sendView(page, playing);
  await sendQueue(page, queue);
  await page.getByRole('button', { name: 'Черга' }).click();
  const queued = page.getByRole('list', { name: 'Черга' }).locator('.track');
  await expect(queued).toHaveCount(3);

  await queued
    .nth(2)
    .dragTo(queued.nth(1), { sourcePosition: grip, targetPosition: { x: 100, y: 4 } });
  await expect.poll(() => count(called, 'player_command')).toBe(1);
  expect(sent(called, 'player_command')).toEqual([
    { command: { kind: 'move', index: 2, videoId: 'track2', to: 1 } },
  ]);

  // The page says it was done, and that can be taken back.
  await sendView(page, { ...playing, queueChange: { number: 1, event: { kind: 'moved' } } });
  await page.locator('.toasts').getByRole('button', { name: 'Скасувати' }).click();
  await expect.poll(() => count(called, 'player_command')).toBe(2);
  expect(sent(called, 'player_command')[1]).toEqual({
    command: { kind: 'move', index: 1, videoId: 'track2', to: 2 },
  });
});

test('a file dropped on the window is not opened', async ({ page }) => {
  await mockApp(page, { session: signedIn });
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Розділи' })).toBeVisible();
  const refused = await page.evaluate(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['x'], 'x.txt'));
    const over = new DragEvent('dragover', {
      dataTransfer: transfer,
      cancelable: true,
      bubbles: true,
    });
    document.body.dispatchEvent(over);
    return over.defaultPrevented;
  });
  expect(refused).toBe(true);
});
