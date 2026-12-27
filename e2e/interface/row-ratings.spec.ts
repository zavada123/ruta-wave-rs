import type { Locator, Page } from '@playwright/test';

import { count, expect, mockApp, test, type Call } from './app-mock';

const signedIn = { kind: 'signedIn' } as const;

async function found(page: Page, region: string, title: string): Promise<void> {
  await page.goto('/');
  const box = page.getByRole('searchbox', { name: 'Пошук', exact: true });
  await box.fill('radiohead');
  await box.press('Enter');
  await page
    .getByRole('region', { name: region })
    .getByRole('button', { name: `Відкрити: ${title}` })
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

/** The playlist whose list goes on: three rows, then three more. */
async function onPlaylist(page: Page): Promise<void> {
  await page.goto('/');
  await page
    .getByRole('list', { name: 'Плейлисти' })
    .getByRole('button', { name: /^Placeholder playlist 1/ })
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

function row(page: Page, title: string): Locator {
  return page.getByRole('main').getByRole('listitem').filter({ hasText: title });
}

function rated(called: readonly Call[]): unknown[] {
  return called
    .filter((call) => call.command === 'rate')
    .map((call): unknown => JSON.parse(call.args));
}

async function pageMenu(page: Page, item: string): Promise<void> {
  await page
    .getByRole('main')
    .locator('.entity-actions')
    .getByRole('button', { name: 'Більше дій' })
    .click();
  await page.getByRole('menuitem', { name: item }).click();
}

test('a row is liked and disliked, and shows that it is liked', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await found(page, 'Альбоми', 'OK Computer');
  const airbag = row(page, 'Airbag');
  const like = airbag.getByRole('button', { name: 'Подобається: Airbag', exact: true });
  await airbag.hover();
  await like.click();
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  // The mark is seen without pointing at the row.
  await page.getByRole('heading', { level: 1 }).hover();
  await expect(airbag.locator('.liked-mark svg')).toBeVisible();
  await expect(airbag.locator('.row-actions')).toHaveCSS('opacity', '0');

  await airbag.hover();
  await airbag.getByRole('button', { name: 'Не подобається: Airbag' }).click();
  await expect(like).toHaveAttribute('aria-pressed', 'false');
  await expect(airbag.locator('.liked-mark svg')).toHaveCount(0);
  expect(rated(called)).toEqual([
    { videoId: 'jNY_wLukVW0', rating: 'like' },
    { videoId: 'jNY_wLukVW0', rating: 'dislike' },
  ]);
  // Rating neither picks the row nor plays it.
  expect(count(called, 'player_play')).toBe(0);
});

test('a guest is asked to sign in before rating a row', async ({ page }) => {
  const called = await mockApp(page);
  await found(page, 'Альбоми', 'OK Computer');
  const airbag = row(page, 'Airbag');
  await airbag.hover();
  await airbag.getByRole('button', { name: 'Подобається: Airbag', exact: true }).click();
  await expect(
    page.getByText('Увійдіть, щоб вподобати пісні').filter({ visible: true }),
  ).toBeVisible();
  expect(count(called, 'rate')).toBe(0);
});

test('a whole list is liked, through to its end', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await onPlaylist(page);
  await pageMenu(page, 'Вподобати все');
  await expect(page.locator('.toasts')).toContainText('Вподобано 6 пісень');
  expect(rated(called)).toHaveLength(6);
  expect(rated(called)).toContainEqual({ videoId: 'Ug1qRiLUwac', rating: 'like' });
  await expect(
    row(page, 'Thunderstruck').getByRole('button', { name: /^Подобається/ }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('disliking a whole list is asked about first', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await found(page, 'Альбоми', 'OK Computer');
  await pageMenu(page, 'Не подобається все');
  const dialog = page.getByRole('dialog', { name: 'Поставити «Не подобається» всім пісням?' });
  await dialog.getByRole('button', { name: 'Скасувати' }).click();
  await expect(dialog).toBeHidden();
  expect(count(called, 'rate')).toBe(0);

  await pageMenu(page, 'Не подобається все');
  await dialog.getByRole('button', { name: 'Не подобається все' }).click();
  await expect(page.locator('.toasts')).toContainText('Не сподобалися 3 пісні');
  expect(rated(called)[0]).toEqual({ videoId: 'jNY_wLukVW0', rating: 'dislike' });
});

test('says so when the site asks to slow down', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn, rateFailure: 'rateLimited' });
  await found(page, 'Альбоми', 'OK Computer');
  await pageMenu(page, 'Вподобати все');
  await expect(page.locator('.toasts')).toContainText(
    'Вподобано 0 з 3 пісень. YouTube Music обмежує запити, спробуйте пізніше',
  );
  // It stops asking.
  expect(count(called, 'rate')).toBe(1);
});

test('a filtered list and a guest get no mass rating', async ({ page }) => {
  const called = await mockApp(page);
  await found(page, 'Альбоми', 'OK Computer');
  await pageMenu(page, 'Вподобати все');
  await expect(
    page.getByText('Увійдіть, щоб вподобати пісні').filter({ visible: true }),
  ).toBeVisible();
  expect(count(called, 'rate')).toBe(0);
  await page.keyboard.press('Escape');

  await page.getByRole('main').getByRole('searchbox').fill('air');
  await page
    .getByRole('main')
    .locator('.entity-actions')
    .getByRole('button', { name: 'Більше дій' })
    .click();
  await expect(page.getByRole('menuitem', { name: 'Грати наступною' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Вподобати все' })).toHaveCount(0);
});

test('a song no longer liked leaves the liked ones, and can be brought back', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await page.goto('/');
  await page
    .getByRole('list', { name: 'Плейлисти' })
    .getByRole('button', { name: /^Вподобана музика/ })
    .click();
  await expect(page.getByRole('main')).toContainText('2 songs • 8 minutes');
  // Every account's own: it is neither kept nor given up.
  await expect(
    page.getByRole('main').getByRole('button', { name: 'Зберегти в бібліотеку' }),
  ).toHaveCount(0);
  const dream = row(page, 'Dream On');
  await dream.hover();
  await dream.getByRole('button', { name: 'Подобається: Dream On', exact: true }).click();
  await expect(dream).toHaveCount(0);
  await expect(page.getByRole('main')).toContainText('1 пісня • 8 minutes');
  const toast = page.locator('.toasts');
  await expect(toast).toContainText('Видалено з вподобаної музики');
  await toast.getByRole('button', { name: 'Скасувати' }).click();
  await expect(dream).toBeVisible();
  await expect(page.getByRole('main')).toContainText('2 songs • 8 minutes');
  expect(rated(called)).toEqual([
    { videoId: 'eWiHX_xWa6Y', rating: 'indifferent' },
    { videoId: 'eWiHX_xWa6Y', rating: 'like' },
  ]);
});
