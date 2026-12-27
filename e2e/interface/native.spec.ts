import type { Page } from '@playwright/test';

import type { View } from '../../src/bindings';
import { count, expect, mockApp, sendView, test, type Call } from './app-mock';

const playing: View = {
  paused: false,
  elapsedMs: 60_000,
  volume: 100,
  muted: false,
  repeat: 'off',
  shuffle: false,
  ad: false,
  buffering: false,
  held: false,
  song: { videoId: 'abc', title: 'Обійми', artist: 'Океан Ельзи', durationMs: 240_000 },
};

function commands(called: readonly Call[]): string[] {
  return called.filter((call) => call.command === 'player_command').map((call) => call.args);
}

function command(kind: string): string {
  return JSON.stringify({ command: { kind } });
}

/** Where the keys go: the name of the focused element, `body` for nowhere in particular. */
function focused(page: Page): Promise<string> {
  return page.evaluate(() => document.activeElement?.tagName.toLowerCase() ?? 'body');
}

/** Whether the browser's own menu would be kept from opening over `selector`. */
function menuKept(page: Page, selector: string): Promise<boolean> {
  return page
    .locator(selector)
    .first()
    .evaluate(
      (element) =>
        !element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
    );
}

test('a clicked button keeps no focus, so a key draws no ring and space plays', async ({
  page,
}) => {
  const called = await mockApp(page);
  await page.goto('/');
  await sendView(page, playing);
  const player = page.getByRole('contentinfo', { name: 'Програвач' });

  await player.getByRole('button', { name: 'Наступний' }).click();
  expect(await focused(page)).toBe('body');
  await page.keyboard.press('Space');
  await expect.poll(() => commands(called)).toEqual([command('next'), command('toggle')]);

  // The sliders let go of the focus too, and still work with the mouse.
  await player.getByRole('slider', { name: 'Позиція відтворення' }).click();
  expect(await focused(page)).toBe('body');
  await player.getByRole('button', { name: 'Вимкнути звук' }).hover();
  await player.getByRole('slider', { name: 'Гучність' }).click();
  await expect.poll(() => focused(page)).toBe('body');
  await expect.poll(() => commands(called).join()).toContain('"setVolume"');

  // Moving with Tab does focus, and shows where it is.
  await page.keyboard.press('Tab');
  expect(await focused(page)).not.toBe('body');
  await expect(page.locator(':focus')).toHaveCSS('outline-style', 'solid');
  // A click elsewhere ends that.
  await player.getByRole('button', { name: 'Наступний' }).click();
  expect(await focused(page)).toBe('body');
});

test('keeps the browser out: its menu and its helpers in text fields', async ({ page }) => {
  await mockApp(page);
  await page.goto('/');

  expect(await menuKept(page, 'main')).toBe(true);
  expect(await menuKept(page, 'header button')).toBe(true);
  expect(await menuKept(page, 'input[type="search"]')).toBe(false);
  const box = page.getByRole('searchbox');
  await expect(box).toHaveAttribute('autocomplete', 'off');
  await expect(box).toHaveAttribute('spellcheck', 'false');
});

test('Enter plays the row that a click picked', async ({ page }) => {
  const called = await mockApp(page);
  await page.goto('/');
  const box = page.getByRole('searchbox');
  await box.fill('radiohead');
  await box.press('Enter');
  await page
    .getByRole('region', { name: 'Альбоми' })
    .getByRole('button', { name: 'Відкрити: OK Computer' })
    .click();

  const track = page.getByRole('main').getByRole('button', { name: 'Airbag', exact: true });
  await track.click();
  await expect(track).toHaveAttribute('aria-pressed', 'true');
  expect(await focused(page)).toBe('body');
  expect(count(called, 'player_play')).toBe(0);
  await page.keyboard.press('Enter');
  await expect.poll(() => count(called, 'player_play')).toBe(1);
});
