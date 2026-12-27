import type { Page } from '@playwright/test';

import {
  count,
  expect,
  libraryFixture,
  mockApp,
  sidebarFixture,
  test,
  type Call,
} from './app-mock';

const signedIn = { session: { kind: 'signedIn' } } as const;

function side(page: Page) {
  return page.getByRole('list', { name: 'Плейлисти' });
}

function tab(page: Page, name: string) {
  return page.getByRole('tab', { name, exact: true });
}

function panel(page: Page) {
  return page.getByRole('tabpanel');
}

/** The titles of the site's cards: not of the one that makes a playlist. */
function cards(page: Page) {
  return panel(page).locator('.card-item:not(.new-card) .title');
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Обліковий запис' })).toBeVisible();
  await page.getByRole('button', { name: 'Бібліотека' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Бібліотека' })).toBeVisible();
}

function sorts(called: readonly Call[]): string[] {
  return called.filter((call) => call.command === 'library').map((call) => call.args);
}

test('the side lists the playlists with the liked songs first, and opens them', async ({
  page,
}) => {
  const called = await mockApp(page, signedIn);
  await page.goto('/');
  const rows = side(page).getByRole('button');
  await expect(rows.first()).toContainText('Вподобана музика');
  await expect(rows.first()).toContainText('Створено автоматично');
  // The site's own entry for the liked songs is not listed a second time.
  await expect(rows).toHaveCount(sidebarFixture().length);

  const home = page.getByRole('button', { name: 'Головна' });
  await expect(home).toHaveAttribute('aria-current', 'page');
  const second = rows.nth(1);
  await second.click();
  await expect(second).toHaveAttribute('aria-current', 'page');
  await expect(home).not.toHaveAttribute('aria-current');
  await expect.poll(() => count(called, 'entity')).toBe(1);
  await expect(page.getByRole('button', { name: 'Назад' })).toBeEnabled();
});

test('a side list that failed can be asked for again', async ({ page }) => {
  await mockApp(page, { ...signedIn, sidebarFailures: { count: 1 } });
  await page.goto('/');
  const alert = page.getByRole('complementary').getByRole('alert');
  await expect(alert).toContainText('Не вдалося завантажити плейлисти');
  await alert.getByRole('button', { name: 'Повторити' }).click();
  await expect(side(page).getByRole('button').first()).toContainText('Вподобана музика');
});

test('the library has its parts, and remembers the one looked at', async ({ page }) => {
  await mockApp(page, signedIn);
  await openLibrary(page);
  await expect(tab(page, 'Плейлисти')).toHaveAttribute('aria-selected', 'true');
  await expect(cards(page).first()).toHaveText('Вподобана музика');
  // Before them stands the card that makes another.
  await expect(panel(page).locator('.card-item').first()).toHaveText('Новий плейлист');

  await tab(page, 'Плейлисти').focus();
  await page.keyboard.press('ArrowRight');
  await expect(tab(page, 'Пісні')).toBeFocused();
  // The list is short, so its next part, one row, is fetched at once.
  await expect(panel(page).locator('.track')).toHaveCount(libraryFixture('songs').items.length + 1);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(tab(page, 'Підписки')).toHaveAttribute('aria-selected', 'true');
  await expect(panel(page).locator('.track')).toHaveCount(libraryFixture('artists').items.length);

  await tab(page, 'Альбоми').click();
  await expect(cards(page)).toHaveCount(libraryFixture('albums').items.length);
  await page.reload();
  await openLibrary(page);
  await expect(tab(page, 'Альбоми')).toHaveAttribute('aria-selected', 'true');
});

test('the liked songs play in order or shuffled', async ({ page }) => {
  const called = await mockApp(page, signedIn);
  await openLibrary(page);
  await tab(page, 'Пісні').click();

  await panel(page).getByRole('button', { name: 'Відтворити', exact: true }).click();
  await expect.poll(() => count(called, 'player_play')).toBe(1);
  expect(called.find((call) => call.command === 'player_play')?.args).toContain(
    '"playlistId":"LM"',
  );

  await panel(page).getByRole('button', { name: 'Перемішати' }).click();
  await expect.poll(() => count(called, 'entity')).toBe(1);
  await expect.poll(() => count(called, 'player_play')).toBe(2);

  // A double click plays the song that was pressed.
  await panel(page).locator('.track .play-cover').nth(1).dblclick();
  await expect.poll(() => count(called, 'player_play')).toBe(3);
});

test('the site’s own orders are asked for and remembered', async ({ page }) => {
  const called = await mockApp(page, signedIn);
  await openLibrary(page);
  const select = page.getByLabel('Сортувати');
  await expect(select).toHaveValue('Recently saved');
  const titles = libraryFixture('playlists').items.map((item) => item.title);
  const reversed = titles.toReversed().filter((title) => title !== 'Liked music');

  await select.selectOption('A to Z');
  await expect.poll(() => sorts(called).some((args) => !args.includes('"sort":null'))).toBe(true);
  // The liked songs stay first whatever the order.
  await expect(cards(page).first()).toHaveText('Вподобана музика');
  await expect(cards(page).nth(1)).toHaveText(reversed[0] ?? 'no playlist');

  await tab(page, 'Пісні').click();
  await tab(page, 'Плейлисти').click();
  await expect(select).toHaveValue('A to Z');
});

test('a part without the site’s orders is sorted by name here', async ({ page }) => {
  await mockApp(page, signedIn);
  await openLibrary(page);
  await tab(page, 'Альбоми').click();
  const titles = libraryFixture('albums').items.map((item) => item.title);
  await expect(cards(page)).toHaveText(titles);

  await page.getByLabel('Сортувати').selectOption('az');
  await expect(cards(page)).toHaveText(
    titles.toSorted((first, second) => first.localeCompare(second, 'uk')),
  );
  await page.getByLabel('Сортувати').selectOption('default');
  await expect(cards(page)).toHaveText(titles);
});

test('a filter narrows the part, and the list goes on to its end', async ({ page }) => {
  const called = await mockApp(page, signedIn);
  await openLibrary(page);
  await expect.poll(() => count(called, 'library_more')).toBe(1);

  const filter = page.getByRole('searchbox', { name: 'Фільтр' });
  await filter.fill('radiohead');
  await expect(cards(page)).toHaveText(['Presenting Radiohead']);
  await filter.fill('nothing like this');
  await expect(panel(page)).toContainText('Нічого не знайдено');
  await filter.press('Escape');
  await expect(filter).toHaveValue('');
  await expect(cards(page).first()).toHaveText('Вподобана музика');
});

test('a part that failed can be asked for again', async ({ page }) => {
  await mockApp(page, { ...signedIn, libraryFailures: { count: 1 } });
  await openLibrary(page);
  const alert = panel(page).getByRole('alert');
  await expect(alert).toContainText('Не вдалося завантажити бібліотеку');
  await alert.getByRole('button', { name: 'Повторити' }).click();
  await expect(cards(page).first()).toHaveText('Вподобана музика');
});

test('signing out leaves nothing of the library behind', async ({ page }) => {
  await mockApp(page, signedIn);
  await openLibrary(page);
  await expect(side(page)).toBeVisible();

  await page.getByRole('button', { name: 'Обліковий запис' }).click();
  await page.getByRole('button', { name: 'Вийти з облікового запису' }).click();

  await expect(side(page)).toBeHidden();
  await expect(page.getByRole('tab')).toHaveCount(0);
  // As in the original, an account that leaves takes one home from what only it has.
  await expect(
    page.getByRole('navigation', { name: 'Розділи' }).getByRole('button', { name: 'Головна' }),
  ).toHaveAttribute('aria-current', 'page');
});
