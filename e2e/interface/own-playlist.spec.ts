import type { Locator, Page } from '@playwright/test';

import { count, expect, mockApp, test, type Call } from './app-mock';

const signedIn = { kind: 'signedIn' } as const;
const first = { videoId: 'eWiHX_xWa6Y', setVideoId: '289F4A46DF0A30D2' };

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

/** A list of the side by its title. */
function listed(page: Page, title: string): Locator {
  return page.locator('.sidebar').getByRole('button', { name: title });
}

function confirmation(page: Page): Locator {
  return page.getByRole('dialog');
}

test('one’s own playlist is deleted after asking', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn, ownPlaylist: true });
  await opened(page);
  await listed(page, 'Placeholder playlist 1').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Видалити плейлист…' }).click();
  await expect(confirmation(page)).toContainText('Видалити цей плейлист?');
  await expect(confirmation(page)).toContainText(
    '«Placeholder playlist 1» буде видалено назавжди.',
  );

  await confirmation(page).getByRole('button', { name: 'Скасувати' }).click();
  await expect(confirmation(page)).toBeHidden();
  expect(count(called, 'playlist_delete')).toBe(0);

  await listed(page, 'Placeholder playlist 1').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Видалити плейлист…' }).click();
  await confirmation(page).getByRole('button', { name: 'Видалити' }).click();
  await expect(listed(page, 'Placeholder playlist 1')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Цей плейлист недоступний' })).toBeVisible();
  expect(sent(called, 'playlist_delete')).toMatchObject([{ playlistId: expect.any(String) }]);
});

test('another’s playlist is given up without asking', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await page.goto('/');
  await listed(page, 'Placeholder playlist 2').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Видалити з бібліотеки' }).click();
  await expect(confirmation(page)).toHaveCount(0);
  await expect(listed(page, 'Placeholder playlist 2')).toHaveCount(0);
  expect(sent(called, 'set_saved')).toMatchObject([{ saved: false }]);
  expect(count(called, 'playlist_delete')).toBe(0);
});

test('the Delete key asks before giving a list up', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await page.goto('/');
  await listed(page, 'Placeholder playlist 2').click();
  await page.keyboard.press('Delete');
  await expect(confirmation(page)).toContainText('Прибрати цей плейлист із бібліотеки?');
  await confirmation(page).getByRole('button', { name: 'Прибрати' }).click();
  await expect(listed(page, 'Placeholder playlist 2')).toHaveCount(0);
  expect(count(called, 'set_saved')).toBe(1);
});

test('the Delete key is left to a picked track', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn, ownPlaylist: true });
  await opened(page);
  await pickFirst(page);
  await page.keyboard.press('Delete');
  await expect.poll(() => count(called, 'playlist_remove')).toBe(1);
  await expect(confirmation(page)).toHaveCount(0);
});

test('a playlist that could not be deleted comes back', async ({ page }) => {
  await mockApp(page, { session: signedIn, ownPlaylist: true, deletionFailure: 'network' });
  await opened(page);
  await listed(page, 'Placeholder playlist 1').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Видалити плейлист…' }).click();
  await confirmation(page).getByRole('button', { name: 'Видалити' }).click();
  await expect(toast(page)).toContainText('Не вдалося оновити бібліотеку');
  await expect(listed(page, 'Placeholder playlist 1')).toBeVisible();
});

test('the liked songs can be neither deleted nor given up', async ({ page }) => {
  await mockApp(page, { session: signedIn });
  await page.goto('/');
  await listed(page, 'Вподобана музика').click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Грати наступною' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /бібліотеки|плейлист…/ })).toHaveCount(0);
});

async function openEdit(page: Page): Promise<Locator> {
  await page.getByRole('main').getByRole('button', { name: 'Більше дій' }).first().click();
  await page.getByRole('menuitem', { name: 'Редагувати плейлист…' }).click();
  return page.getByRole('dialog');
}

test('one’s own playlist is renamed, and that can be taken back', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn, ownPlaylist: true });
  await opened(page);
  const form = await openEdit(page);
  await expect(form.getByLabel('Назва')).toHaveValue('Placeholder own playlist');
  await expect(form.getByLabel('Доступ')).toHaveValue('unlisted');

  await form.getByLabel('Назва').fill('Дорога');
  await form.getByRole('button', { name: 'Зберегти' }).click();
  await expect(form).toBeHidden();
  await expect(toast(page)).toContainText('Плейлист оновлено');
  // Only what changed is sent.
  expect(sent(called, 'playlist_edit')).toMatchObject([
    { changes: { title: 'Дорога', description: null, privacy: null } },
  ]);

  await toast(page).getByRole('button', { name: 'Скасувати' }).click();
  await expect.poll(() => count(called, 'playlist_edit')).toBe(2);
  expect(sent(called, 'playlist_edit').at(-1)).toMatchObject({
    changes: { title: 'Placeholder own playlist' },
  });
});

test('nothing changed is nothing sent', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn, ownPlaylist: true });
  await opened(page);
  const form = await openEdit(page);
  await form.getByRole('button', { name: 'Зберегти' }).click();
  await expect(form).toBeHidden();
  expect(count(called, 'playlist_edit')).toBe(0);
});

test('a change the site refuses leaves the form open', async ({ page }) => {
  await mockApp(page, { session: signedIn, ownPlaylist: true, editFailure: 'network' });
  await opened(page);
  const form = await openEdit(page);
  await form.getByLabel('Опис').fill('Для поїздок');
  await form.getByRole('button', { name: 'Зберегти' }).click();
  await expect(toast(page)).toContainText('Не вдалося оновити плейлист');
  await expect(form.getByLabel('Опис')).toHaveValue('Для поїздок');
});

test('another’s playlist cannot be edited', async ({ page }) => {
  await mockApp(page, { session: signedIn });
  await page.goto('/');
  await listed(page, 'Placeholder playlist 1').click();
  await page.getByRole('main').getByRole('button', { name: 'Більше дій' }).first().click();
  await expect(page.getByRole('menuitem', { name: 'Додати до черги' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Редагувати плейлист…' })).toHaveCount(0);
});
