import type { Locator, Page } from '@playwright/test';

import { count, expect, mockApp, test, type Call } from './app-mock';

const signedIn = { kind: 'signedIn' } as const;
const album = 'OLAK5uy_nc6afxSnmK8OFML8dF9q_0D1MBMXsGnL4';

async function onSearched(page: Page, region: string, title: string): Promise<void> {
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

function toast(page: Page): Locator {
  return page.locator('.toasts');
}

function sent(called: readonly Call[]): unknown[] {
  return called
    .filter((call) => call.command === 'set_saved')
    .map((call): unknown => JSON.parse(call.args));
}

function keep(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: 'Зберегти в бібліотеку' });
}

function giveUp(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: 'Прибрати з бібліотеки' });
}

test('a guest is asked to sign in before keeping an album', async ({ page }) => {
  const called = await mockApp(page);
  await onSearched(page, 'Альбоми', 'OK Computer');
  await keep(page).click();
  await expect(
    page.getByText('Увійдіть, щоб зберігати в бібліотеку').filter({ visible: true }),
  ).toBeVisible();
  expect(count(called, 'set_saved')).toBe(0);
});

test('an album is kept and given up from its page', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await onSearched(page, 'Альбоми', 'OK Computer');
  await keep(page).click();
  await giveUp(page).click();
  await expect(keep(page)).toBeVisible();
  expect(sent(called)).toEqual([
    { playlistId: album, saved: true },
    { playlistId: album, saved: false },
  ]);
});

test('a refusal is taken back and said', async ({ page }) => {
  await mockApp(page, { session: signedIn, saveFailure: 'network' });
  await onSearched(page, 'Альбоми', 'OK Computer');
  await keep(page).click();
  await expect(toast(page)).toContainText('Не вдалося оновити бібліотеку');
  await expect(keep(page)).toBeVisible();
});

test('a show that is kept says so', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await page.goto('/');
  const box = page.getByRole('searchbox', { name: 'Пошук', exact: true });
  await box.fill('radiohead');
  await box.press('Enter');
  await page
    .getByRole('region', { name: 'Подкасти' })
    .getByRole('button', { name: /^Відкрити: / })
    .first()
    .click();
  await giveUp(page).click();
  await expect(keep(page)).toBeVisible();
  expect(count(called, 'set_saved')).toBe(1);
});

test('a card’s menu keeps a list, and that can be taken back', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await page.goto('/');
  const card = page.getByRole('main').locator('.card-item').filter({ hasText: 'Feel-Good Pop' });
  await card.first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Зберегти в бібліотеку' }).click();
  await expect(toast(page)).toContainText('Збережено в бібліотеку');
  await toast(page).getByRole('button', { name: 'Відмінити' }).click();
  await expect.poll(() => sent(called)).toMatchObject([{ saved: true }, { saved: false }]);
});

test('an album of the library is offered to be given up', async ({ page }) => {
  await mockApp(page, { session: signedIn });
  await page.goto('/');
  await page.getByRole('button', { name: 'Бібліотека', exact: true }).click();
  await page.getByRole('tab', { name: 'Альбоми' }).click();
  await page.getByRole('main').locator('.card-item').first().click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Прибрати з бібліотеки' })).toBeVisible();
  await page.keyboard.press('Escape');
  // The liked songs are neither kept nor given up.
  await page.getByRole('tab', { name: 'Плейлисти' }).click();
  await page
    .getByRole('main')
    .locator('.card-item')
    .filter({ hasText: 'Вподобана музика' })
    .click({ button: 'right' });
  await expect(page.getByRole('menu').first()).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /бібліотек/ })).toHaveCount(0);
});
