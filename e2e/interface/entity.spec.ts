import type { Page } from '@playwright/test';

import type { View } from '../../src/bindings';
import { count, expect, mockApp, sendView, test, type Call } from './app-mock';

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
  song: {
    videoId: 'jNY_wLukVW0',
    playlistId: 'OLAK5uy_nc6afxSnmK8OFML8dF9q_0D1MBMXsGnL4',
    title: 'Airbag',
    artist: 'Radiohead',
    durationMs: 288_000,
  },
};

/** The argument of each call of one command. */
function sent(called: readonly Call[], command: string): string[] {
  return called.filter((call) => call.command === command).map((call) => call.args);
}

async function searched(page: Page): Promise<void> {
  await page.goto('/');
  const box = page.getByRole('searchbox', { name: /Пошук|Шукати/ });
  await box.fill('radiohead');
  await box.press('Enter');
  await expect(page.getByRole('region', { name: 'Альбоми' })).toBeVisible();
}

async function onAlbum(page: Page): Promise<void> {
  await searched(page);
  await page
    .getByRole('region', { name: 'Альбоми' })
    .getByRole('button', { name: 'Відкрити: OK Computer' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'OK Computer' })).toBeVisible();
}

test('an album page plays, shuffles, filters and copies its link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const called = await mockApp(page);
  await onAlbum(page);
  const main = page.getByRole('main');
  await expect(main).toContainText('12 songs • 53 minutes');
  await expect(main.getByRole('listitem').filter({ hasText: 'Airbag' })).toContainText('4:48');

  // One click only picks a row; two play it, as part of the album.
  const track = main.getByRole('button', { name: 'Paranoid Android', exact: true });
  await track.click();
  await expect(track).toHaveAttribute('aria-pressed', 'true');
  expect(count(called, 'player_play')).toBe(0);
  await track.dblclick();
  await expect.poll(() => count(called, 'player_play')).toBe(1);
  expect(sent(called, 'player_play')[0]).toContain('"playlistId":"OLAK5uy_');

  await main.getByRole('button', { name: 'Відтворити', exact: true }).click();
  await main.getByRole('button', { name: 'Перемішати' }).click();
  await expect.poll(() => count(called, 'player_play')).toBe(3);
  expect(sent(called, 'player_play')[1]).toMatch(/"kind":"list".*"params":null/);
  expect(sent(called, 'player_play')[2]).toMatch(/"kind":"list".*"params":"/);

  // While the album plays, its buttons act on the player.
  await sendView(page, playing);
  await main.getByRole('button', { name: 'Пауза' }).click();
  await main.getByRole('button', { name: 'Перемішати' }).click();
  await expect.poll(() => count(called, 'player_command')).toBe(2);
  expect(sent(called, 'player_command')).toEqual([
    JSON.stringify({ command: { kind: 'toggle' } }),
    JSON.stringify({ command: { kind: 'toggleShuffle' } }),
  ]);

  const filter = main.getByRole('searchbox', { name: 'Фільтр' });
  await filter.fill('paranoid');
  await expect(main.getByRole('button', { name: 'Airbag', exact: true })).toBeHidden();
  await expect(track).toBeVisible();
  await filter.press('Escape');
  await expect(main.getByRole('button', { name: 'Airbag', exact: true })).toBeVisible();

  await main.getByRole('button', { name: 'Скопіювати посилання' }).click();
  await expect(page.getByText('Посилання скопійовано')).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(
    'https://music.youtube.com/playlist?list=OLAK5uy_nc6afxSnmK8OFML8dF9q_0D1MBMXsGnL4',
  );
});

test('an artist page plays its buttons and leads to more', async ({ page }) => {
  const called = await mockApp(page);
  await onAlbum(page);
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Radiohead' }).first().click();
  await expect(main.getByRole('heading', { level: 1, name: 'Radiohead' })).toBeVisible();
  await expect(main).toContainText('5.47M subscribers');
  await expect(main.getByRole('region', { name: 'Про виконавця' })).toContainText(
    '5,409,889,352 views',
  );
  await main.getByRole('button', { name: 'Більше', exact: true }).click();
  await expect(main.getByRole('button', { name: 'Менше' })).toBeVisible();

  await main.getByRole('button', { name: 'Перемішати' }).click();
  await main.getByRole('button', { name: 'Радіо' }).click();
  await expect.poll(() => count(called, 'player_play')).toBe(2);

  await main
    .getByRole('region', { name: 'Top songs' })
    .getByRole('button', { name: 'Показати всі' })
    .click();
  await expect.poll(() => count(called, 'entity')).toBe(3);

  // Back returns to the artist without asking again.
  await page.getByRole('button', { name: 'Назад' }).click();
  await expect(main.getByRole('heading', { level: 1, name: 'Radiohead' })).toBeVisible();
  expect(count(called, 'entity')).toBe(3);
});

test('a playlist page loads its next tracks and then what is related', async ({ page }) => {
  const called = await mockApp(page);
  await page.goto('/');
  const main = page.getByRole('main');
  await main
    .getByRole('button', { name: /^Відкрити: / })
    .first()
    .click();
  await expect(
    main.getByRole('heading', { level: 1, name: "Classic Rock's Greatest Hits" }),
  ).toBeVisible();
  await expect(main.getByRole('button', { name: 'Hot Blooded', exact: true })).toBeVisible();
  expect(count(called, 'list_more')).toBe(1);
  // The home page asks for its own next part, so the playlist's is told apart by its token.
  await expect
    .poll(() => sent(called, 'browse_more').filter((args) => args.includes('CONTINUATION_2')))
    .toHaveLength(1);
});

test('a show page plays the latest episode and tells what was heard', async ({ page }) => {
  const called = await mockApp(page);
  await searched(page);
  const main = page.getByRole('main');
  await main
    .getByRole('region', { name: 'Подкасти' })
    .getByRole('button', { name: /^Відкрити: / })
    .click();
  await expect(main.getByRole('heading', { level: 1, name: 'DOU Podcast' })).toBeVisible();
  await expect(main).toContainText('Прослухано');
  await expect(main.getByRole('progressbar', { name: 'Прослухано 30%' })).toBeVisible();
  await main.getByRole('button', { name: 'Слухати останній' }).click();
  await main.getByRole('button', { name: /^Відтворити: Освіта/ }).click();
  await expect.poll(() => count(called, 'player_play')).toBe(1);
});

test('a page that is gone says so and leads back', async ({ page }) => {
  await mockApp(page, { entityFailure: 'unavailable' });
  await searched(page);
  await page
    .getByRole('region', { name: 'Альбоми' })
    .getByRole('button', { name: 'Відкрити: OK Computer' })
    .click();
  await expect(page.getByRole('alert')).toContainText('Цей альбом недоступний');
  await page.getByRole('alert').getByRole('button', { name: 'Назад' }).click();
  await expect(page.getByRole('region', { name: 'Альбоми' })).toBeVisible();
});

test('a page that was not there is asked for again on coming back to it', async ({ page }) => {
  const called = await mockApp(page, { entityLate: { count: 1 } });
  await searched(page);
  const album = page
    .getByRole('region', { name: 'Альбоми' })
    .getByRole('button', { name: 'Відкрити: OK Computer' });
  await album.click();
  await expect(page.getByRole('alert')).toContainText('Цей альбом недоступний');
  await page.getByRole('alert').getByRole('button', { name: 'Назад' }).click();
  await album.click();
  await expect(page.getByRole('main').locator('.entity')).toBeVisible();
  expect(count(called, 'entity')).toBe(2);
});

test('the pages fit the smallest window', async ({ page }) => {
  await mockApp(page);
  await page.setViewportSize({ width: 720, height: 600 });
  await onAlbum(page);
  await sendView(page, playing);
  for (const step of ['album', 'artist']) {
    const overflow = await page.evaluate(() => {
      const main = document.querySelector('main');
      return main === null ? -1 : main.scrollWidth - main.clientWidth;
    });
    expect(overflow, step).toBe(0);
    if (step === 'album') {
      await page.getByRole('main').getByRole('button', { name: 'Radiohead' }).first().click();
      await expect(page.getByRole('heading', { level: 1, name: 'Radiohead' })).toBeVisible();
    }
  }
});
