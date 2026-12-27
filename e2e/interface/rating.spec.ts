import type { Page } from '@playwright/test';

import type { View } from '../../src/bindings';
import { count, detailsFixture, expect, mockApp, sendView, test, type Call } from './app-mock';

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
  song: { videoId: 'abc', title: 'Обійми', artist: 'Океан Ельзи', durationMs: 240_000 },
};

const signedIn = { session: { kind: 'signedIn' } } as const;

function like(page: Page) {
  return page.getByRole('contentinfo').getByRole('button', { name: 'Подобається', exact: true });
}

function dislike(page: Page) {
  return page.getByRole('contentinfo').getByRole('button', { name: 'Не подобається' });
}

function ratings(called: readonly Call[]): string[] {
  return called.filter((call) => call.command === 'rate').map((call) => call.args);
}

async function play(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Головна' })).toBeAttached();
  await sendView(page, playing);
  await expect(like(page)).toBeEnabled();
}

test('a track is liked, disliked and left alone again', async ({ page }) => {
  const called = await mockApp(page, signedIn);
  await play(page);
  await expect(page.getByRole('button', { name: 'Обліковий запис' })).toBeVisible();
  await expect(like(page)).toHaveAttribute('aria-pressed', 'false');

  await like(page).click();
  await expect(like(page)).toHaveAttribute('aria-pressed', 'true');
  await dislike(page).click();
  await expect(dislike(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(like(page)).toHaveAttribute('aria-pressed', 'false');
  await dislike(page).click();
  await expect(dislike(page)).toHaveAttribute('aria-pressed', 'false');

  expect(ratings(called)).toEqual([
    '{"videoId":"abc","rating":"like"}',
    '{"videoId":"abc","rating":"dislike"}',
    '{"videoId":"abc","rating":"indifferent"}',
  ]);
});

test('the rating the site knows is shown, and the keys change it', async ({ page }) => {
  const called = await mockApp(page, {
    ...signedIn,
    details: { ...detailsFixture(), rating: 'like' },
  });
  await play(page);
  await expect(like(page)).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Control+Alt+KeyL');
  await expect(like(page)).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+Alt+KeyD');
  await expect(dislike(page)).toHaveAttribute('aria-pressed', 'true');
  expect(ratings(called)).toEqual([
    '{"videoId":"abc","rating":"indifferent"}',
    '{"videoId":"abc","rating":"dislike"}',
  ]);
});

test('a rating the site did not take is rolled back', async ({ page }) => {
  await mockApp(page, { ...signedIn, rateFailure: 'network' });
  await play(page);
  await like(page).click();
  await expect(page.getByRole('alert')).toHaveText('Не вдалося оновити оцінку');
  await expect(like(page)).toHaveAttribute('aria-pressed', 'false');
});

test('a guest is asked to sign in, and an advertisement is not rated', async ({ page }) => {
  const called = await mockApp(page);
  await play(page);
  await like(page).click();
  const prompt = page.getByText('Увійдіть, щоб вподобати пісні');
  await expect(prompt).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(prompt).toBeHidden();
  await dislike(page).click();
  const other = page.getByText('Увійдіть, щоб позначати пісні як небажані');
  await expect(other).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(other).toBeHidden();
  await page.keyboard.press('Control+Alt+KeyL');
  await expect(page.getByRole('alert')).toHaveText('Увійдіть, щоб вподобати пісні');

  await sendView(page, { ...playing, ad: true });
  await expect(like(page)).toBeDisabled();
  await expect(dislike(page)).toBeDisabled();
  expect(count(called, 'rate')).toBe(0);
});

test('a newly liked song brings the list of liked songs up to date', async ({ page }) => {
  const called = await mockApp(page, signedIn);
  await play(page);
  await page.locator('.sidebar').getByRole('button', { name: 'Вподобана музика' }).click();
  await expect(page.getByRole('main').locator('.entity')).toBeVisible();
  expect(count(called, 'entity')).toBe(1);

  await like(page).click();
  await expect.poll(() => count(called, 'entity')).toBe(2);
});
