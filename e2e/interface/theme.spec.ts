import { expect, type Page } from '@playwright/test';

import type { View } from '../../src/bindings';
import { count, mockApp, sendSettings, sendView, test } from './app-mock';

const playing: View = {
  paused: true,
  elapsedMs: 0,
  volume: 100,
  muted: false,
  repeat: 'off',
  shuffle: false,
  ad: false,
  buffering: false,
  held: false,
  song: {
    videoId: 'track0',
    title: 'Обійми',
    artist: 'Океан Ельзи',
    durationMs: 240_000,
    artwork: 'https://lh3.googleusercontent.com/cover',
  },
};

function background(page: Page): Promise<string> {
  return page.locator('html').evaluate((root) => getComputedStyle(root).backgroundColor);
}

const neutral = 'rgb(49, 49, 49)';
const tinted = 'rgb(71, 39, 39)';

test('the window takes its colour from the cover, while that is wanted', async ({ page }) => {
  const called = await mockApp(page);
  await page.goto('/');
  await expect.poll(() => background(page)).toBe(neutral);

  await sendView(page, playing);
  await expect.poll(() => background(page)).toBe(tinted);
  expect(called.find((call) => call.command === 'artwork_tint')?.args).toBe(
    '{"address":"https://lh3.googleusercontent.com/cover"}',
  );
  // The same cover is not asked about again as the track goes on.
  await sendView(page, { ...playing, elapsedMs: 5_000, paused: false });
  await sendSettings(page, { artworkColors: false });
  await expect.poll(() => background(page)).toBe(neutral);
  expect(count(called, 'artwork_tint')).toBe(1);
});
