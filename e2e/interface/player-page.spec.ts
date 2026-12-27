import type { Page } from '@playwright/test';

import type { Queue, View } from '../../src/bindings';
import {
  count,
  detailsFixture,
  expect,
  lyricsFixture,
  mockApp,
  sendQueue,
  sendView,
  test,
  type Call,
} from './app-mock';

const playing: View = {
  paused: false,
  elapsedMs: 8000,
  volume: 100,
  muted: false,
  repeat: 'off',
  shuffle: false,
  ad: false,
  buffering: false,
  held: false,
  song: {
    videoId: 'abc',
    playlistId: 'RDAMVMabc',
    title: 'Обійми',
    artist: 'Океан Ельзи',
    artwork: 'https://lh3.googleusercontent.com/cover',
    durationMs: 240_000,
  },
};

/** A queue of `length` tracks, far enough into the page's own to have an offset. */
function queue(length: number, current: number): Queue {
  return {
    offset: 100,
    entries: Array.from({ length }, (_, index) => ({
      videoId: `track${String(index)}`,
      title: `Пісня ${String(index + 1)}`,
      artist: 'Океан Ельзи',
      artists: [{ name: 'Океан Ельзи', page: { browseId: 'UCoe', params: null } }],
      album: { name: 'Без меж', page: { browseId: 'MPREb_bezmezh', params: null } },
      artwork: 'https://lh3.googleusercontent.com/cover',
      length: '4:00',
      selected: index === current,
    })),
  };
}

/** The app with a track playing, as after choosing one. */
async function started(page: Page, tracks = queue(40, 0)): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Головна' })).toBeAttached();
  await sendView(page, playing);
  await sendQueue(page, tracks);
}

function bar(page: Page) {
  return page.getByRole('contentinfo', { name: 'Програвач' });
}

function sheet(page: Page) {
  return page.getByRole('region', { name: 'Сторінка програвача' });
}

function commands(called: readonly Call[]): string[] {
  return called.filter((call) => call.command === 'player_command').map((call) => call.args);
}

function scrolled(page: Page, selector: string): Promise<number> {
  return page.locator(selector).evaluate((element) => element.scrollTop);
}

/** Turns the wheel over an element, as a hand does. */
async function wheel(page: Page, selector: string, by: number): Promise<void> {
  await page.locator(selector).hover();
  await page.mouse.wheel(0, by);
}

test('the bar opens the player page and every way out closes it', async ({ page }) => {
  await mockApp(page);
  await started(page);
  await expect(sheet(page)).toBeHidden();

  const openers = [
    bar(page).getByRole('button', { name: 'Черга', exact: true }),
    bar(page).getByRole('button', { name: 'Відкрити сторінку програвача' }).first(),
    bar(page).getByRole('button', { name: 'Обійми', exact: true }),
    bar(page).getByRole('button', { name: 'Відкрити сторінку програвача' }).last(),
  ];
  const closers = [
    () => sheet(page).getByRole('button', { name: 'Закрити сторінку програвача' }).click(),
    () => page.keyboard.press('Escape'),
    () => page.getByRole('button', { name: 'Назад' }).click(),
    () => page.keyboard.press('Alt+ArrowLeft'),
  ];
  for (const [index, open] of openers.entries()) {
    await open.click();
    await expect(sheet(page)).toBeVisible();
    await closers[index]?.();
    await expect(sheet(page)).toBeHidden();
  }

  // The same button closes what it opened, and going elsewhere closes it too.
  const upNext = bar(page).getByRole('button', { name: 'Черга', exact: true });
  await upNext.click();
  await expect(upNext).toHaveAttribute('aria-pressed', 'true');
  await upNext.click();
  await expect(sheet(page)).toBeHidden();
  await upNext.click();
  await page.getByRole('navigation').getByRole('button', { name: 'Огляд' }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Огляд' })).toBeAttached();
});

test('the queue shows where it plays from and keeps the current track in sight', async ({
  page,
}) => {
  const called = await mockApp(page);
  await started(page, queue(60, 40));
  await bar(page).getByRole('button', { name: 'Черга', exact: true }).click();

  await expect(sheet(page).getByRole('tab', { name: 'Черга' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(sheet(page)).toContainText('Грає з');
  await expect(sheet(page)).toContainText('Airbag Mix');
  expect(called.find((call) => call.command === 'track_details')?.args).toBe(
    '{"videoId":"abc","playlistId":"RDAMVMabc"}',
  );

  const current = sheet(page).locator('[aria-current="true"]');
  await expect(current).toContainText('Пісня 41');
  await expect(current).toBeInViewport();
  await expect(sheet(page).getByText('Пісня 1', { exact: true })).not.toBeInViewport();

  // The wheel moves the list, and the next track brings it back.
  await wheel(page, '.queue-scroll', -5000);
  await expect.poll(() => scrolled(page, '.queue-scroll')).toBe(0);
  await expect(sheet(page).getByText('Пісня 1', { exact: true })).toBeInViewport();
  await sendQueue(page, queue(60, 50));
  await expect(sheet(page).locator('[aria-current="true"]')).toBeInViewport();
});

test('a row is picked with one click and played with two', async ({ page }) => {
  const called = await mockApp(page);
  await started(page);
  await bar(page).getByRole('button', { name: 'Черга', exact: true }).click();
  const row = sheet(page).getByRole('button', { name: 'Пісня 3', exact: true });

  await row.click();
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  expect(commands(called)).toHaveLength(0);
  await page.keyboard.press('Enter');
  await expect.poll(() => commands(called)).toHaveLength(1);
  expect(commands(called)[0]).toBe('{"command":{"kind":"jump","index":102,"videoId":"track2"}}');
  await row.dblclick();
  await expect.poll(() => commands(called)).toHaveLength(2);

  // Esc lets go of the row first, and only then closes the page.
  await page.keyboard.press('Escape');
  await expect(row).toHaveAttribute('aria-pressed', 'false');
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toBeHidden();
});

test('Delete takes the picked row out of the queue, but not the playing one', async ({ page }) => {
  const called = await mockApp(page);
  await started(page);
  await bar(page).getByRole('button', { name: 'Черга', exact: true }).click();
  const current = sheet(page).getByRole('button', { name: 'Пісня 1', exact: true });
  await current.click();
  await page.keyboard.press('Delete');

  await sheet(page).getByRole('button', { name: 'Пісня 3', exact: true }).click();
  await page.keyboard.press('Delete');
  await expect.poll(() => commands(called)).toHaveLength(1);
  expect(commands(called)).toEqual([
    '{"command":{"kind":"remove","index":102,"videoId":"track2"}}',
  ]);
});

test('the buttons over a row play it, and over the current one pause', async ({ page }) => {
  const called = await mockApp(page);
  await started(page);
  await bar(page).getByRole('button', { name: 'Черга', exact: true }).click();

  await sheet(page).getByRole('button', { name: 'Відтворити: Пісня 2', exact: true }).click();
  await sheet(page).getByRole('button', { name: 'Пауза: Пісня 1', exact: true }).click();
  await sheet(page).getByRole('button', { name: 'Пауза', exact: true }).click();
  await expect
    .poll(() => commands(called))
    .toEqual([
      '{"command":{"kind":"jump","index":101,"videoId":"track1"}}',
      '{"command":{"kind":"toggle"}}',
      '{"command":{"kind":"toggle"}}',
    ]);
});

test('a selection starts the track again with another queue', async ({ page }) => {
  const called = await mockApp(page);
  await started(page);
  await bar(page).getByRole('button', { name: 'Черга', exact: true }).click();
  const chips = sheet(page).getByRole('group', { name: 'Фільтри' });
  await expect(chips.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');

  const chip = detailsFixture().chips[1];
  if (chip === undefined) throw new Error('the fixture has one selection only');
  await chips.getByRole('button', { name: chip.title, exact: true }).click();
  await expect.poll(() => count(called, 'player_play')).toBe(1);
  expect(called.find((call) => call.command === 'player_play')?.args).toContain(
    `"videoId":"abc","playlistId":"${chip.playlistId}"`,
  );
});

test('the source of a queue opens its page', async ({ page }) => {
  await mockApp(page, {
    details: { ...detailsFixture(), playingFrom: 'OK Computer', source: { browseId: 'VLOLAK1' } },
  });
  await started(page);
  await bar(page).getByRole('button', { name: 'Черга', exact: true }).click();
  await sheet(page).getByRole('button', { name: 'OK Computer' }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Назад' })).toBeEnabled();
});

test('with karaoke on, the words of the line fill as they are sung', async ({ page }) => {
  const called = await mockApp(page, { settings: { karaoke: true } });
  await started(page);
  await bar(page).getByRole('button', { name: 'Текст', exact: true }).click();
  await expect(sheet(page).getByText('Орієнтовний таймінг')).toBeVisible();

  const line = lyricsFixture().timed?.lines[1];
  const words = sheet(page).locator('.lyric-line[aria-current="true"] .lyric-word');
  await expect(words).toHaveText((line?.text ?? '').split(' '));
  // Paused at the end of the line, all of it has been sung.
  await sendView(page, { ...playing, paused: true, elapsedMs: (line?.endMs ?? 0) - 1 });
  await expect(words.first()).toHaveAttribute('style', /--sung: 100%/);
  await sendView(page, { ...playing, paused: true, elapsedMs: line?.startMs ?? 0 });
  await expect(words.first()).toHaveAttribute('style', /--sung: 0%/);
  // Playing, it runs on between what the player reports.
  await sendView(page, { ...playing, paused: false, elapsedMs: line?.startMs ?? 0 });
  await expect(words.first()).not.toHaveAttribute('style', /--sung: 0%/);

  await words.last().click();
  await expect
    .poll(() => commands(called).filter((command) => command.includes('seekTo')).length)
    .toBe(1);
});

test('words follow the track and choosing a line moves to it', async ({ page }) => {
  const called = await mockApp(page);
  await started(page);
  await bar(page).getByRole('button', { name: 'Текст', exact: true }).click();

  const lines = lyricsFixture().timed?.lines ?? [];
  const current = sheet(page).locator('.lyric-line[aria-current="true"]');
  await expect(current).toHaveText('Placeholder line 2');
  await sendView(page, { ...playing, elapsedMs: lines.at(-1)?.startMs ?? 0 });
  await expect(current).toHaveText(lines.at(-1)?.text ?? '');
  await expect(current).toBeInViewport();

  await sheet(page).getByRole('button', { name: 'Placeholder line 3', exact: true }).click();
  await expect
    .poll(() => commands(called))
    .toContain(`{"command":{"kind":"seekTo","ms":${String(lines[2]?.startMs)}}}`);
});

test('words without times are one text that scrolls', async ({ page }) => {
  const text = Array.from({ length: 80 }, (_, index) => `Рядок ${String(index + 1)}`).join('\n');
  await mockApp(page, { lyrics: { plain: { text, source: 'Source: LyricFind' }, timed: null } });
  await started(page);
  await bar(page).getByRole('button', { name: 'Текст', exact: true }).click();
  await expect(sheet(page)).toContainText('Рядок 80');
  await expect(sheet(page).getByText('Source: LyricFind')).not.toBeInViewport();
  await wheel(page, '.lyrics', 5000);
  await expect(sheet(page).getByText('Source: LyricFind')).toBeInViewport();
});

test('a track without words says so and offers no words tab', async ({ page }) => {
  await mockApp(page, { details: { ...detailsFixture(), lyrics: null } });
  await started(page);
  await expect(bar(page).getByRole('button', { name: 'Текст', exact: true })).toBeDisabled();
  await bar(page).getByRole('button', { name: 'Черга', exact: true }).click();
  await expect(sheet(page).getByRole('tab', { name: 'Текст' })).toBeDisabled();
  // The arrows pass over the tab there is nothing behind.
  await sheet(page).getByRole('tab', { name: 'Черга' }).press('ArrowRight');
  await expect(sheet(page).getByRole('tab', { name: 'Схоже' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

for (const [command, tab, title] of [
  ['track_details', 'Текст', 'Не вдалося завантажити текст'],
  ['lyrics', 'Текст', 'Не вдалося завантажити текст'],
  ['related', 'Схоже', 'Не вдалося завантажити схоже'],
] as const) {
  test(`what failed to load can be asked for again: ${command}`, async ({ page }) => {
    await mockApp(page, { tabFailures: { count: 1, command } });
    await started(page);
    await bar(page).getByRole('button', { name: 'Черга', exact: true }).click();
    await sheet(page).getByRole('tab', { name: tab }).click();
    await expect(sheet(page).getByRole('alert')).toContainText(title);
    await sheet(page).getByRole('button', { name: 'Повторити' }).click();
    await expect(sheet(page).getByRole('alert')).toBeHidden();
    await expect(sheet(page).getByRole('tabpanel')).not.toBeEmpty();
  });
}

test('related music comes in shelves that scroll and open pages', async ({ page }) => {
  await mockApp(page);
  await started(page);
  await bar(page).getByRole('button', { name: 'Черга', exact: true }).click();
  await sheet(page).getByRole('tab', { name: 'Схоже' }).click();
  await expect(sheet(page).getByRole('region').first()).toBeVisible();

  const about = sheet(page).getByText('Radiohead are', { exact: false });
  await expect(about).not.toBeInViewport();
  await wheel(page, '.related', 5000);
  await expect(about).toBeInViewport();
});

test('nothing related can be asked for again', async ({ page }) => {
  const called = await mockApp(page, { related: { shelves: [], about: null } });
  await started(page);
  await bar(page).getByRole('button', { name: 'Черга', exact: true }).click();
  await sheet(page).getByRole('tab', { name: 'Схоже' }).click();
  await expect(sheet(page)).toContainText('Для цього треку немає схожого');
  await sheet(page).getByRole('button', { name: 'Повторити' }).click();
  await expect.poll(() => count(called, 'related')).toBe(2);
});

test('a narrow page keeps the tabs and drops the large cover', async ({ page }) => {
  await mockApp(page);
  // The sidebar folds away in a window this narrow, which leaves room for the cover.
  await page.setViewportSize({ width: 800, height: 600 });
  await started(page);
  await bar(page).getByRole('button', { name: 'Черга', exact: true }).click();
  const cover = sheet(page).locator('.page-cover');
  await expect(cover).toBeVisible();
  // Brought back, it does not.
  await page.getByRole('button', { name: 'Показати або сховати бічну панель' }).click();
  await expect(cover).toBeHidden();
  await expect(sheet(page).getByRole('tab', { name: 'Черга' })).toBeVisible();
  await expect(sheet(page).locator('[aria-current="true"]')).toBeInViewport();
});

test('nothing scrolls to the closed page waiting below a small window', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 600 });
  await mockApp(page);
  await started(page);

  const scrolled = await page.evaluate(() => {
    window.scrollTo(0, 500);
    const shell = document.querySelector('.shell');
    if (shell !== null) shell.scrollTop = 500;
    return [window.scrollY, shell?.scrollTop];
  });
  expect(scrolled).toEqual([0, 0]);
});
