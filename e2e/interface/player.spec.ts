import type { Page } from '@playwright/test';

import type { View } from '../../src/bindings';
import {
  count,
  expect,
  mockApp,
  searchFixture,
  sendQueue,
  sendView,
  test,
  type Call,
} from './app-mock';

const idle: View = {
  paused: true,
  elapsedMs: 0,
  volume: 100,
  muted: false,
  repeat: 'off',
  shuffle: false,
  ad: false,
  buffering: false,
  held: false,
};

const playing: View = {
  ...idle,
  paused: false,
  elapsedMs: 60_000,
  song: {
    videoId: 'abc',
    title: 'Обійми',
    artist: 'Океан Ельзи',
    artwork: 'https://lh3.googleusercontent.com/cover',
    durationMs: 240_000,
  },
};

/** The first song of the search fixture, which the tests play. */
function firstSong() {
  const { results } = searchFixture('search');
  const songs = results.kind === 'grouped' ? results.sections : [];
  const item = songs.find((section) => section.kind === 'songs')?.items[0];
  if (item?.target.kind !== 'song') throw new Error('the fixture has no song');
  return { title: item.title, videoId: item.target.videoId };
}

async function searched(page: Page): Promise<void> {
  await page.goto('/');
  const box = page.getByRole('searchbox');
  await box.fill('пісня');
  await box.press('Enter');
  await expect(page.getByRole('region', { name: 'Пісні' })).toBeVisible();
}

/** The commands the player was sent, as JSON. */
function commands(called: readonly Call[]): string[] {
  return called.filter((call) => call.command === 'player_command').map((call) => call.args);
}

function bar(page: Page) {
  return page.getByRole('contentinfo', { name: 'Програвач' });
}

test('plays a song from the list and shows it in the bar at once', async ({ page }) => {
  const called = await mockApp(page);
  await searched(page);
  await expect(bar(page)).toBeHidden();

  const { title, videoId } = firstSong();
  const songs = page.getByRole('region', { name: 'Пісні' });
  await songs
    .getByRole('button', { name: `Відтворити: ${title}` })
    .first()
    .click();
  await expect(bar(page)).toContainText(title);
  await expect(bar(page).getByRole('button', { name: 'Завантаження' })).toBeVisible();
  const started = called.find((call) => call.command === 'player_play');
  expect(started?.args).toContain(`"videoId":"${videoId}"`);

  // A second click while it loads asks for nothing new.
  await songs
    .getByRole('button', { name: `Відтворити: ${title}` })
    .first()
    .click();
  expect(count(called, 'player_play')).toBe(1);

  await sendView(page, { ...idle, starting: videoId });
  await sendView(page, playing);
  await expect(bar(page)).toContainText('Обійми');
  await expect(bar(page)).toContainText('Океан Ельзи');
  await expect(bar(page).getByRole('button', { name: 'Пауза' })).toBeVisible();
  await expect(bar(page)).toContainText('1:00 / 4:00');
});

test('a start that a call holds waits, and can be told not to follow it', async ({ page }) => {
  const called = await mockApp(page);
  await searched(page);
  const { title, videoId } = firstSong();
  await page
    .getByRole('region', { name: 'Пісні' })
    .getByRole('button', { name: `Відтворити: ${title}` })
    .first()
    .click();
  await sendView(page, { ...idle, starting: videoId, held: true });

  // Not loading: the button plays it in spite of the call.
  await bar(page).getByRole('button', { name: 'Відтворити', exact: true }).click();
  await expect.poll(() => commands(called).at(-1)).toContain('"toggle"');
  await bar(page).getByRole('button', { name: 'Більше дій' }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveText(['Не вмикати після дзвінка']);
  await menu.getByRole('menuitem', { name: 'Не вмикати після дзвінка' }).click();
  await expect.poll(() => commands(called).at(-1)).toContain('"pause"');
});

test('every button and key of the bar asks the player for the right thing', async ({ page }) => {
  const called = await mockApp(page);
  await searched(page);
  await sendView(page, playing);
  const player = bar(page);

  await player.getByRole('button', { name: 'Попередній' }).click();
  await player.getByRole('button', { name: 'Пауза' }).click();
  await player.getByRole('button', { name: 'Наступний' }).click();
  await player.getByRole('button', { name: 'Повтор: вимкнено' }).click();
  await player.getByRole('button', { name: 'Перемішати' }).click();
  await player.getByRole('button', { name: 'Вимкнути звук' }).click();
  await player.getByRole('slider', { name: 'Гучність' }).fill('40');
  await player.getByRole('button', { name: 'Вимкнути звук' }).hover();
  await page.mouse.wheel(0, 100);

  // The middle of the progress line is the middle of the track.
  const line = player.getByRole('slider', { name: 'Позиція відтворення' });
  await line.click();
  await line.press('ArrowRight');

  await page.locator('main').click({ position: { x: 4, y: 4 } });
  await page.keyboard.press('Space');
  await page.keyboard.press('Control+ArrowRight');
  await page.keyboard.press('Control+Shift+ArrowLeft');
  await page.keyboard.press('Control+ArrowDown');
  await page.keyboard.press('Control+Alt+ArrowDown');
  await page.keyboard.press('Control+KeyR');
  await page.keyboard.press('Control+KeyS');

  await expect.poll(() => commands(called).length).toBe(17);
  const sent = commands(called);
  expect(sent.slice(0, 8)).toEqual(
    [
      { kind: 'previous' },
      { kind: 'toggle' },
      { kind: 'next' },
      { kind: 'cycleRepeat' },
      { kind: 'toggleShuffle' },
      { kind: 'toggleMute' },
      { kind: 'setVolume', level: 40 },
      { kind: 'setVolume', level: 95 },
    ].map((command) => JSON.stringify({ command })),
  );
  expect(sent[8]).toMatch(/"seekTo","ms":1(19|20)\d{3}\}/);
  expect(sent.slice(9)).toEqual(
    [
      { kind: 'seekBy', ms: 10_000 },
      { kind: 'toggle' },
      { kind: 'next' },
      { kind: 'seekBy', ms: -10_000 },
      { kind: 'setVolume', level: 95 },
      { kind: 'toggleMute' },
      { kind: 'cycleRepeat' },
      { kind: 'toggleShuffle' },
    ].map((command) => JSON.stringify({ command })),
  );
});

test('shows the time left, the repeat mode, an advertisement and a problem', async ({ page }) => {
  await mockApp(page);
  await searched(page);
  await sendView(page, { ...playing, repeat: 'one', shuffle: true });
  const player = bar(page);
  await player.getByTitle('Показати час, що залишився').click();
  await expect(player).toContainText('1:00 / -3:00');
  await expect(player.getByRole('button', { name: 'Повтор: один' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(player.getByRole('button', { name: 'Перемішати' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await sendView(page, { ...playing, ad: true });
  await expect(player).toContainText('Реклама');
  await expect(player.getByRole('button', { name: 'Наступний' })).toBeDisabled();
  await expect(player.getByRole('slider', { name: 'Позиція відтворення' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );

  await sendView(page, { ...playing, problem: { number: 1, kind: 'unavailable' } });
  await expect(page.getByRole('alert')).toHaveText('Цей трек недоступний');
});

test('leaves every row reachable above the bar, down to the smallest window', async ({ page }) => {
  await mockApp(page);
  for (const size of [
    { width: 1280, height: 800 },
    { width: 720, height: 600 },
  ]) {
    await page.setViewportSize(size);
    await searched(page);
    await sendView(page, playing);
    await expect(bar(page)).toBeVisible();
    // The bar floats 8px in from the sides and the foot of the window.
    const box = await bar(page).boundingBox();
    expect(box?.width).toBe(size.width - 16);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBe(size.height - 8);

    // The list ends above the bar when scrolled to the end.
    const main = page.locator('main');
    await main.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    const last = await main
      .getByRole('button', { name: /^Відтворити:/ })
      .last()
      .boundingBox();
    expect((last?.y ?? 0) + (last?.height ?? 0)).toBeLessThanOrEqual(box?.y ?? 0);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  }
});

test('a narrow window keeps the repeat and the shuffle in the menu of the track', async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 700 });
  const called = await mockApp(page);
  await page.goto('/');
  await sendView(page, { ...playing, repeat: 'all' });
  await expect(bar(page).getByRole('button', { name: 'Перемішати' })).toBeHidden();

  await bar(page).getByRole('button', { name: 'Більше дій' }).click();
  await page.getByRole('menuitem', { name: 'Повтор: усі' }).click();
  await expect.poll(() => commands(called)).toContain('{"command":{"kind":"cycleRepeat"}}');

  await bar(page).getByRole('button', { name: 'Більше дій' }).click();
  await page.getByRole('menuitem', { name: 'Перемішати' }).click();
  await expect.poll(() => commands(called)).toContain('{"command":{"kind":"toggleShuffle"}}');
});

test('names the artists and the album of the track as links to their pages', async ({ page }) => {
  await mockApp(page);
  await page.goto('/');
  await sendView(page, playing);
  await sendQueue(page, {
    offset: 0,
    entries: [
      {
        videoId: 'abc',
        title: 'Обійми',
        artist: 'Океан Ельзи',
        artists: [{ name: 'Океан Ельзи', page: { browseId: 'UCoe', params: null } }],
        album: { name: 'Без меж', page: { browseId: 'MPREb_bezmezh', params: null } },
        artwork: null,
        length: '4:00',
        selected: true,
      },
    ],
  });
  await expect(bar(page).locator('.track-byline')).toHaveText('Океан Ельзи • Без меж');

  // The page of what plays gives way to the page that was asked for.
  await bar(page).getByRole('button', { name: 'Черга' }).click();
  const sheet = page.getByRole('region', { name: 'Сторінка програвача' });
  await expect(sheet).toBeVisible();
  await bar(page).getByRole('button', { name: 'Без меж' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: 'Назад' })).toBeEnabled();
});

test('opens and closes the page of what plays by a press on the bar itself', async ({ page }) => {
  await mockApp(page);
  await page.goto('/');
  await sendView(page, playing);
  const sheet = page.getByRole('region', { name: 'Сторінка програвача' });
  // What is on the bar keeps its own presses.
  await bar(page).getByRole('button', { name: 'Пауза' }).click();
  await bar(page).getByRole('slider', { name: 'Позиція відтворення' }).click();
  await bar(page).getByRole('slider', { name: 'Гучність' }).click();
  await expect(sheet).toBeHidden();

  const bare = { position: { x: 4, y: 32 } };
  await bar(page).locator('.now').click(bare);
  await expect(sheet).toBeVisible();
  await bar(page).locator('.now').click(bare);
  await expect(sheet).toBeHidden();
});

test("shows a video's picture wide, in the bar and on the page of what plays", async ({ page }) => {
  await mockApp(page);
  await page.route('https://lh3.googleusercontent.com/video', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"/>',
    }),
  );
  await page.goto('/');
  await sendView(page, {
    ...playing,
    song: {
      videoId: 'abc',
      title: 'Обійми',
      artist: 'Океан Ельзи',
      artwork: 'https://lh3.googleusercontent.com/video',
      durationMs: 240_000,
    },
  });
  const small = bar(page).locator('.now-cover > .artwork');
  await expect.poll(async () => (await small.boundingBox())?.width).toBe(71);

  await bar(page).getByRole('button', { name: 'Черга' }).click();
  const large = page.locator('.page-cover');
  await expect
    .poll(async () => {
      const box = await large.boundingBox();
      return box === null ? 0 : Math.round((box.width / box.height) * 100);
    })
    .toBe(178);
});
