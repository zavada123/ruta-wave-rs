import type { Page } from '@playwright/test';

import { count, expect, historyFixture, mockApp, test, sendClosing } from './app-mock';

const signedIn = { session: { kind: 'signedIn' } } as const;
const listens = historyFixture().flatMap((day) => day.entries);

function rows(page: Page) {
  return page.locator('.history-day .track');
}

/** Where a row has no link of its own, so that the click is the row's. */
const bare = { position: { x: 300, y: 12 } } as const;

function first(page: Page) {
  return rows(page).first().locator('.play-cover');
}

function toast(page: Page) {
  return page.locator('.toast');
}

async function openHistory(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Обліковий запис' })).toBeVisible();
  await page.getByRole('button', { name: 'Бібліотека' }).click();
  await page.getByRole('button', { name: 'Історія' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Історія' })).toBeVisible();
}

test('the history shows the songs by day and plays one on a double click', async ({ page }) => {
  const called = await mockApp(page, signedIn);
  await openHistory(page);
  for (const day of historyFixture()) {
    await expect(page.getByRole('region', { name: day.title }).locator('.track')).toHaveCount(
      day.entries.length,
    );
  }
  await first(page).dblclick(bare);
  await expect.poll(() => count(called, 'player_play')).toBe(1);

  // Back goes to the library, and every visit asks again.
  await page.getByRole('button', { name: 'Назад' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Бібліотека' })).toBeVisible();
  await page.getByRole('button', { name: 'Вперед' }).click();
  await expect.poll(() => count(called, 'history')).toBe(2);
});

test('a listen is taken out when its message closes, not before', async ({ page }) => {
  await page.clock.install();
  const called = await mockApp(page, signedIn);
  await openHistory(page);
  await expect(rows(page)).toHaveCount(listens.length);

  await rows(page).first().hover();
  await rows(page).first().getByRole('button', { name: 'Прибрати з історії' }).click();
  await expect(rows(page)).toHaveCount(listens.length - 1);
  await expect(toast(page)).toContainText('Видалено з історії');
  await page.mouse.move(0, 0);
  await page.clock.runFor(5000);
  expect(count(called, 'remove_from_history')).toBe(0);
  await page.clock.runFor(1500);
  await expect(toast(page)).toBeHidden();
  await expect.poll(() => count(called, 'remove_from_history')).toBe(1);
  expect(called.find((call) => call.command === 'remove_from_history')?.args).toContain(
    listens[0]?.removal ?? 'no token',
  );
});

test('a removal that still waits is sent before the app quits', async ({ page }) => {
  const called = await mockApp(page, signedIn);
  await openHistory(page);
  await rows(page).first().hover();
  await rows(page).first().getByRole('button', { name: 'Прибрати з історії' }).click();
  await expect(toast(page)).toContainText('Видалено з історії');
  expect(count(called, 'remove_from_history')).toBe(0);
  await sendClosing(page);
  await expect.poll(() => count(called, 'closing_done')).toBe(1);
  expect(count(called, 'remove_from_history')).toBe(1);
  expect(called.findIndex((call) => call.command === 'remove_from_history')).toBeLessThan(
    called.findIndex((call) => call.command === 'closing_done'),
  );
});

test('a removal can be taken back by the button or Ctrl+Z', async ({ page }) => {
  await page.clock.install();
  const called = await mockApp(page, signedIn);
  await openHistory(page);

  await first(page).click(bare);
  await page.keyboard.press('Delete');
  await expect(rows(page)).toHaveCount(listens.length - 1);
  await toast(page).getByRole('button', { name: 'Скасувати' }).click();
  await expect(rows(page)).toHaveCount(listens.length);

  await first(page).click(bare);
  await page.keyboard.press('Delete');
  await expect(rows(page)).toHaveCount(listens.length - 1);
  await page.keyboard.press('Control+KeyZ');
  await expect(rows(page)).toHaveCount(listens.length);

  await page.clock.runFor(10_000);
  expect(count(called, 'remove_from_history')).toBe(0);
});

test('the message stays while the pointer is on it', async ({ page }) => {
  await page.clock.install();
  const called = await mockApp(page, signedIn);
  await openHistory(page);
  await first(page).click(bare);
  await page.keyboard.press('Delete');

  await toast(page).hover();
  await page.clock.runFor(10_000);
  await expect(toast(page)).toBeVisible();
  expect(count(called, 'remove_from_history')).toBe(0);
  await page.mouse.move(0, 0);
  await page.clock.runFor(6500);
  await expect(toast(page)).toBeHidden();
  await expect.poll(() => count(called, 'remove_from_history')).toBe(1);
});

test('a listen that could not be taken out comes back', async ({ page }) => {
  await page.clock.install();
  await mockApp(page, { ...signedIn, removalFailure: 'network' });
  await openHistory(page);
  await first(page).click(bare);
  await page.keyboard.press('Delete');
  await page.clock.runFor(6500);
  await expect(page.getByRole('alert')).toHaveText('Не вдалося прибрати з історії');
  await expect(rows(page)).toHaveCount(listens.length);
});

test('signing out drops a removal that has not been sent', async ({ page }) => {
  await page.clock.install();
  const called = await mockApp(page, signedIn);
  await openHistory(page);
  await first(page).click(bare);
  await page.keyboard.press('Delete');

  await page.getByRole('button', { name: 'Обліковий запис' }).click();
  await page.getByRole('button', { name: 'Вийти з облікового запису' }).click();
  await expect(toast(page)).toBeHidden();
  await page.clock.runFor(10_000);
  expect(count(called, 'remove_from_history')).toBe(0);
  // As in the original, an account that leaves takes one home from what only it has.
  await expect(
    page.getByRole('navigation', { name: 'Розділи' }).getByRole('button', { name: 'Головна' }),
  ).toHaveAttribute('aria-current', 'page');
});
