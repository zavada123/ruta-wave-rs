import type { Page } from '@playwright/test';

import { count, expect, mockApp, suggestionsFixture, test, type Call } from './app-mock';

const signedIn = { session: { kind: 'signedIn' } } as const;

function box(page: Page) {
  return page.getByRole('searchbox', { name: 'Пошук' });
}

function list(page: Page) {
  return page.getByRole('listbox', { name: 'Підказки' });
}

function inputs(called: readonly Call[]): string[] {
  return called.filter((call) => call.command === 'suggestions').map((call) => call.args);
}

async function open(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Головна' })).toBeAttached();
}

test('typing offers words and ready results, asking once the typing rests', async ({ page }) => {
  const called = await mockApp(page);
  await open(page);
  await box(page).click();
  // A guest has no past searches, and nothing is asked for.
  await expect(list(page)).toBeHidden();
  expect(inputs(called)).toEqual([]);

  await box(page).pressSequentially('radi', { delay: 20 });
  await expect(list(page).getByRole('option')).toHaveCount(6);
  expect(inputs(called)).toEqual(['{"input":"radi"}']);
  // The typed start stands out from what the offer adds.
  await expect(list(page).locator('.rest').first()).toHaveText('ohead');
  await expect(list(page)).toContainText('207M monthly audience');
});

test('arrows pick an offer and Enter searches for it', async ({ page }) => {
  const called = await mockApp(page);
  await open(page);
  await box(page).fill('radi');
  await expect(list(page)).toBeVisible();
  const options = list(page).getByRole('option');

  await box(page).press('ArrowUp');
  await expect(options.last()).toHaveAttribute('aria-selected', 'true');
  await box(page).press('ArrowDown');
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');
  await box(page).press('ArrowDown');
  await box(page).press('Enter');

  await expect(list(page)).toBeHidden();
  await expect(box(page)).toHaveValue('radioactive');
  await expect(box(page)).not.toBeFocused();
  await expect(page.getByRole('region', { name: 'Пісні' })).toBeVisible();
  expect(called.find((call) => call.command === 'search')?.args).toContain('radioactive');
});

test('Esc closes the list, then clears the text, then lets the field go', async ({ page }) => {
  await mockApp(page);
  await open(page);
  await box(page).click();
  await box(page).fill('radi');
  await expect(list(page)).toBeVisible();

  await box(page).press('Escape');
  await expect(list(page)).toBeHidden();
  await expect(box(page)).toHaveValue('radi');
  await box(page).press('Escape');
  await expect(box(page)).toHaveValue('');
  await expect(box(page)).toBeFocused();
  await box(page).press('Escape');
  await expect(box(page)).not.toBeFocused();
});

test('a ready result opens its page or plays its song', async ({ page }) => {
  const called = await mockApp(page);
  await open(page);
  await box(page).fill('radi');
  await list(page)
    .getByRole('option', { name: /^Radioactive/ })
    .click();
  await expect.poll(() => count(called, 'player_play')).toBe(1);
  // A song picked here brings its radio.
  expect(called.find((call) => call.command === 'player_play')?.args).toContain('"kind":"track"');
  await expect(list(page)).toBeHidden();

  await box(page).click();
  await list(page)
    .getByRole('option', { name: /^Radiohead 207M/ })
    .click();
  await expect.poll(() => count(called, 'entity')).toBe(1);
  await expect(page.getByRole('button', { name: 'Назад' })).toBeEnabled();
  await expect(box(page)).toHaveValue('');
});

test('the list closes when one looks elsewhere and opens by shortcut, not by Tab', async ({
  page,
}) => {
  await mockApp(page);
  await open(page);
  await box(page).fill('radi');
  await expect(list(page)).toBeVisible();
  await page.locator('main').click({ position: { x: 5, y: 5 } });
  await expect(list(page)).toBeHidden();

  // Coming back by Tab offers nothing until something is done with the field.
  await box(page).focus();
  await expect(list(page)).toBeHidden();
  await page.keyboard.press('Control+KeyL');
  await expect(list(page)).toBeVisible();

  await page.getByRole('button', { name: 'Очистити пошук' }).click();
  await expect(box(page)).toHaveValue('');
  await expect(box(page)).toBeFocused();
  await expect(list(page)).toBeHidden();
});

test('past searches show in the empty field and can be forgotten', async ({ page }) => {
  const called = await mockApp(page, signedIn);
  await open(page);
  await expect(page.getByRole('button', { name: 'Обліковий запис' })).toBeVisible();
  await box(page).click();
  const past = suggestionsFixture('suggestions-history').history;
  await expect(list(page).getByRole('option')).toHaveCount(past.length);

  await list(page).getByRole('button', { name: 'Видалити з нещодавніх пошуків' }).first().click();
  await expect(list(page).getByRole('option')).toHaveCount(past.length - 1);
  await expect(box(page)).toBeFocused();
  await expect.poll(() => count(called, 'forget_search')).toBe(1);
  expect(called.find((call) => call.command === 'forget_search')?.args).toContain(
    past[0]?.token ?? 'no token',
  );

  await list(page)
    .getByRole('option', { name: past[1]?.query ?? 'no query' })
    .click();
  await expect(box(page)).toHaveValue(past[1]?.query ?? 'no query');
  await expect.poll(() => count(called, 'search')).toBe(1);
});

test('a search that could not be forgotten comes back', async ({ page }) => {
  await mockApp(page, { ...signedIn, forgetFailure: 'network' });
  await open(page);
  await expect(page.getByRole('button', { name: 'Обліковий запис' })).toBeVisible();
  await box(page).click();
  const options = list(page).getByRole('option');
  await expect(options).toHaveCount(2);
  await list(page).getByRole('button', { name: 'Видалити з нещодавніх пошуків' }).first().click();
  await expect(page.getByRole('alert')).toHaveText('Не вдалося видалити запит');
  await expect(options).toHaveCount(2);
});
