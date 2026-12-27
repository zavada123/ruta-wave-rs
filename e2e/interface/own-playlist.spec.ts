import type { Locator, Page } from '@playwright/test';

import { count, expect, mockApp, test, type Call } from './app-mock';

const signedIn = { kind: 'signedIn' } as const;
const first = { videoId: 'jRhQRmYfYs4', setVideoId: '289F4A46DF0A30D2' };

/** Opens a playlist the account made, from the list at the side. */
async function opened(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('.sidebar').getByRole('button', { name: 'Placeholder playlist 1' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Placeholder own playlist');
}

function rows(page: Page): Locator {
  return page.getByRole('main').locator('.track');
}

/** Picks a row by a part of it that leads nowhere else. */
async function pickFirst(page: Page): Promise<void> {
  await rows(page)
    .first()
    .locator('.play-cover')
    .click({ position: { x: 300, y: 12 } });
}

function toast(page: Page): Locator {
  return page.locator('.toasts');
}

function sent(called: readonly Call[], command: string): unknown[] {
  return called
    .filter((call) => call.command === command)
    .map((call): unknown => JSON.parse(call.args));
}

async function takeOutFirst(page: Page): Promise<void> {
  await rows(page).first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Видалити з плейлиста' }).click();
}

test('a track leaves at once and comes back to its place', async ({ page }) => {
  const called = await mockApp(page, {
    session: signedIn,
    ownPlaylist: true,
    added: { kind: 'added', rows: [{ videoId: first.videoId, setVideoId: 'NEWPLACE' }] },
  });
  await opened(page);
  const titles = await rows(page).locator('.title').allTextContents();

  await takeOutFirst(page);
  await expect(rows(page)).toHaveCount(titles.length - 1);
  await expect(toast(page)).toContainText('Видалено з плейлиста');
  expect(sent(called, 'playlist_remove')).toMatchObject([
    { rows: [{ setVideoId: first.setVideoId }] },
  ]);

  await toast(page).getByRole('button', { name: 'Скасувати' }).click();
  await expect(rows(page).locator('.title')).toHaveText(titles);
  // Added at the end, then moved in front of the track that followed it.
  await expect.poll(() => count(called, 'playlist_move')).toBe(1);
  expect(sent(called, 'playlist_move')).toMatchObject([
    { moves: [{ setVideoId: 'NEWPLACE', successor: '56B44F6D10557CC6' }] },
  ]);
});

test('the Delete key takes the picked track out', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn, ownPlaylist: true });
  await opened(page);
  const before = await rows(page).count();
  await pickFirst(page);
  await page.keyboard.press('Delete');
  await expect(rows(page)).toHaveCount(before - 1);
  expect(count(called, 'playlist_remove')).toBe(1);
});

test('a track that could not be taken out is put back and said', async ({ page }) => {
  await mockApp(page, { session: signedIn, ownPlaylist: true, trackRemovalFailure: 'network' });
  await opened(page);
  const titles = await rows(page).locator('.title').allTextContents();
  await takeOutFirst(page);
  await expect(toast(page)).toContainText('Не вдалося оновити плейлист');
  await expect(rows(page).locator('.title')).toHaveText(titles);
});

test('another’s playlist keeps its tracks', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await page.goto('/');
  await page.locator('.sidebar').getByRole('button', { name: 'Placeholder playlist 1' }).click();
  await rows(page).first().click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Грати наступною' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Видалити з плейлиста' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await pickFirst(page);
  await page.keyboard.press('Delete');
  expect(count(called, 'playlist_remove')).toBe(0);
});
