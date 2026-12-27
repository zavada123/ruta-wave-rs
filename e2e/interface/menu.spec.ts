import type { Locator, Page } from '@playwright/test';

import type { Queue, View } from '../../src/bindings';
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
    videoId: 'track0',
    title: 'Обійми',
    artist: 'Океан Ельзи',
    durationMs: 240_000,
  },
};

const artist = (name: string, id: string) => ({ name, page: { browseId: id, params: null } });

const queue: Queue = {
  offset: 0,
  entries: ['Обійми', 'Без бою', 'Квітка'].map((title, index) => ({
    videoId: `track${String(index)}`,
    title,
    artist: 'Океан Ельзи',
    artists:
      index === 0
        ? [artist('Океан Ельзи', 'UCoe'), artist('Вакарчук', 'UCsv')]
        : [artist('Океан Ельзи', 'UCoe')],
    album: { name: 'Без меж', page: { browseId: 'MPREb_bezmezh', params: null } },
    selected: index === 0,
  })),
};

// Edge on Windows can share and Chrome elsewhere cannot. The lists here are of a web view that
// cannot; the test of sharing gives it the means.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(Navigator.prototype, 'share');
  });
});

/** The first song of the search fixture. */
function firstSong(): { title: string; videoId: string } {
  const { results } = searchFixture('search');
  const sections = results.kind === 'grouped' ? results.sections : [];
  const item = sections.find((section) => section.kind === 'songs')?.items[0];
  if (item?.target.kind !== 'song') throw new Error('the fixture has no song');
  return { title: item.title, videoId: item.target.videoId };
}

async function searched(page: Page): Promise<void> {
  await page.goto('/');
  const box = page.getByRole('searchbox');
  await box.fill('radiohead');
  await box.press('Enter');
  await expect(page.getByRole('region', { name: 'Пісні' })).toBeVisible();
}

async function started(page: Page, view: View = playing): Promise<void> {
  await sendView(page, view);
  await sendQueue(page, queue);
}

function songRow(page: Page): Locator {
  return page
    .getByRole('region', { name: 'Пісні' })
    .getByRole('listitem')
    .filter({ hasText: firstSong().title })
    .first();
}

function menu(page: Page): Locator {
  return page.getByRole('menu').first();
}

function item(page: Page, name: string): Locator {
  return page.getByRole('menuitem', { name, exact: true });
}

function sent(called: readonly Call[], command: string): string[] {
  return called.filter((call) => call.command === command).map((call) => call.args);
}

test('the right button on a song opens its menu, with the queue locked until something plays', async ({
  page,
}) => {
  await mockApp(page);
  await searched(page);
  await songRow(page).click({ button: 'right', position: { x: 300, y: 12 } });
  await expect(menu(page).getByRole('menuitem')).toHaveText([
    'Відтворити',
    'Запустити радіо',
    'Грати наступною',
    'Додати до черги',
    'Додати до плейлиста…',
    'Перейти до виконавця',
    'Скопіювати посилання',
    'Не грати цю пісню',
    'Не грати виконавця «Radiohead»',
  ]);
  await expect(item(page, 'Грати наступною')).toBeDisabled();
  await expect(item(page, 'Додати до черги')).toBeDisabled();

  // A press elsewhere closes it.
  await page.getByRole('banner').click({ position: { x: 5, y: 5 } });
  await expect(menu(page)).toBeHidden();
});

test('radio starts the mix of the song', async ({ page }) => {
  const called = await mockApp(page);
  await searched(page);
  await songRow(page).click({ button: 'right', position: { x: 300, y: 12 } });
  await item(page, 'Запустити радіо').click();
  await expect(menu(page)).toBeHidden();
  const { videoId } = firstSong();
  await expect
    .poll(() => sent(called, 'player_play'))
    .toEqual([
      JSON.stringify({ request: { kind: 'track', videoId, playlistId: `RDAMVM${videoId}` } }),
    ]);
});

test('adds a song next and at the end, and says how it went', async ({ page }) => {
  const called = await mockApp(page);
  await searched(page);
  await started(page);
  const row = songRow(page);
  await row.hover();
  await row.getByRole('button', { name: 'Більше дій' }).click();
  await item(page, 'Грати наступною').click();
  await row.hover();
  await row.getByRole('button', { name: 'Більше дій' }).click();
  await item(page, 'Додати до черги').click();
  const { videoId } = firstSong();
  const tracks = { kind: 'tracks', videoIds: [videoId] };
  await expect
    .poll(() => sent(called, 'player_enqueue'))
    .toEqual([
      JSON.stringify({ request: tracks, next: true }),
      JSON.stringify({ request: tracks, next: false }),
    ]);

  await sendView(page, {
    ...playing,
    queueChange: { number: 1, event: { kind: 'added', next: true, added: 1, total: 1 } },
  });
  await expect(page.getByText('Гратиме наступним')).toBeVisible();
  await sendView(page, {
    ...playing,
    queueChange: { number: 2, event: { kind: 'addFailed' } },
  });
  await expect(page.getByText('Не вдалося додати до черги')).toBeVisible();
});

test('says when the list to add could not be had', async ({ page }) => {
  await mockApp(page, { enqueueFailure: 'network' });
  await searched(page);
  await started(page);
  await songRow(page).click({ button: 'right', position: { x: 300, y: 12 } });
  await item(page, 'Додати до черги').click();
  await expect(page.getByText('Не вдалося додати до черги')).toBeVisible();
});

test('an album card adds its list, asking its page which that is', async ({ page }) => {
  const called = await mockApp(page);
  await searched(page);
  await started(page);
  const albums = page.getByRole('region', { name: 'Альбоми' });
  await albums.getByRole('listitem').first().click({ button: 'right' });
  await expect(menu(page).getByRole('menuitem')).toHaveText([
    'Відкрити',
    'Відтворити',
    'Запустити радіо',
    'Грати наступною',
    'Додати до черги',
  ]);
  await item(page, 'Додати до черги').click();
  await expect.poll(() => count(called, 'player_enqueue')).toBe(1);
  expect(count(called, 'entity')).toBe(1);
  expect(sent(called, 'player_enqueue')[0]).toMatch(
    /^\{"request":\{"kind":"list","playlistId":"OLAK5uy_[\w-]+"\},"next":false\}$/,
  );
});

test('an artist can be shuffled from the menu of their row', async ({ page }) => {
  const called = await mockApp(page);
  await searched(page);
  await page
    .getByRole('region', { name: 'Виконавці' })
    .getByRole('listitem')
    .first()
    .click({ button: 'right' });
  await expect(item(page, 'Відкрити')).toBeVisible();
  await item(page, 'Перемішати').click();
  await expect.poll(() => count(called, 'player_play')).toBe(1);
});

test('the menu is worked with the keyboard', async ({ page }) => {
  await mockApp(page);
  await searched(page);
  await started(page);
  const more = songRow(page).getByRole('button', { name: 'Більше дій' });
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(item(page, 'Відтворити')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(item(page, 'Запустити радіо')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(item(page, 'Не грати виконавця «Radiohead»')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(item(page, 'Відтворити')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu(page)).toBeHidden();
  await expect(more).toBeFocused();
});

test('the button of a menu closes it again', async ({ page }) => {
  await mockApp(page);
  await searched(page);
  const row = songRow(page);
  await row.hover();
  const more = row.getByRole('button', { name: 'Більше дій' });
  await more.click();
  await expect(menu(page)).toBeVisible();
  await more.click();
  await expect(menu(page)).toBeHidden();
});

test('copies the address of a song', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await mockApp(page);
  await searched(page);
  await songRow(page).click({ button: 'right', position: { x: 300, y: 12 } });
  await item(page, 'Скопіювати посилання').click();
  await expect(page.getByText('Посилання скопійовано')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    `https://music.youtube.com/watch?v=${firstSong().videoId}`,
  );
});

test('shares where the system can, and says when that fails', async ({ page }) => {
  await page.addInitScript(() => {
    const shared: unknown[] = [];
    Object.assign(window, { shared });
    Object.defineProperty(Navigator.prototype, 'share', {
      value: (data: unknown) => {
        shared.push(data);
        return shared.length === 1
          ? Promise.resolve()
          : Promise.reject(new DOMException('no', 'NotAllowedError'));
      },
    });
  });
  await mockApp(page);
  await searched(page);
  const { title, videoId } = firstSong();
  const share = async (): Promise<void> => {
    await songRow(page).click({ button: 'right', position: { x: 300, y: 12 } });
    await item(page, 'Поділитися').click();
  };
  await share();
  await share();
  expect(await page.evaluate('window.shared[0]')).toEqual({
    title,
    url: `https://music.youtube.com/watch?v=${videoId}`,
  });
  await expect(page.getByText('Не вдалося поділитися')).toBeVisible();
});

test('a queue row can be moved up or taken out, the playing one cannot', async ({ page }) => {
  const called = await mockApp(page);
  await page.goto('/');
  await started(page);
  const bar = page.getByRole('contentinfo', { name: 'Програвач' });
  await bar.getByRole('button', { name: 'Черга' }).click();
  const rows = page.getByRole('list', { name: 'Черга' }).getByRole('listitem');

  await rows.nth(0).click({ button: 'right' });
  await expect(menu(page).getByRole('menuitem')).toHaveText([
    'Додати до плейлиста…',
    'Перейти до альбому',
    'Перейти до виконавця',
    'Подобається',
    'Скопіювати посилання',
    'Не грати цю пісню',
    'Не грати виконавця «Океан Ельзи»',
    'Не грати виконавця «Вакарчук»',
  ]);
  await page.keyboard.press('Escape');
  // Escape closed the menu and left the player page open.
  await expect(rows.nth(0)).toBeVisible();

  await rows.nth(2).click({ button: 'right' });
  await item(page, 'Грати наступною').click();
  await rows.nth(1).click({ button: 'right' });
  await item(page, 'Видалити з черги').click();
  await expect
    .poll(() => sent(called, 'player_command'))
    .toEqual([
      JSON.stringify({ command: { kind: 'playNext', index: 2, videoId: 'track2' } }),
      JSON.stringify({ command: { kind: 'remove', index: 1, videoId: 'track1' } }),
    ]);
  await sendView(page, { ...playing, queueChange: { number: 1, event: { kind: 'removed' } } });
  await expect(page.getByText('Видалено з черги')).toBeVisible();
});

test('asks a guest who likes from the queue to sign in', async ({ page }) => {
  const called = await mockApp(page);
  await page.goto('/');
  await started(page);
  await page
    .getByRole('contentinfo', { name: 'Програвач' })
    .getByRole('button', { name: 'Черга' })
    .click();
  await page
    .getByRole('list', { name: 'Черга' })
    .getByRole('listitem')
    .nth(1)
    .click({ button: 'right' });
  await item(page, 'Подобається').click();
  await expect(
    page.getByText('Увійдіть, щоб вподобати пісні').filter({ visible: true }),
  ).toBeVisible();
  expect(count(called, 'rate')).toBe(0);
});

test('the bar has a menu for the playing song, with its pages', async ({ page }) => {
  await mockApp(page);
  await page.goto('/');
  await started(page);
  const bar = page.getByRole('contentinfo', { name: 'Програвач' });
  await bar.getByRole('button', { name: 'Більше дій' }).click();
  await expect(menu(page).getByRole('menuitem')).toHaveText([
    'Запустити радіо',
    'Додати до плейлиста…',
    'Перейти до альбому',
    'Перейти до виконавця',
    'Скопіювати посилання',
    'Відкрити сторінку програвача',
    'Не грати цю пісню',
    'Не грати виконавця «Океан Ельзи»',
    'Не грати виконавця «Вакарчук»',
  ]);
  // It opens upwards from the bar, and stays inside the window.
  const box = await menu(page).boundingBox();
  const size = page.viewportSize();
  expect(box !== null && size !== null && box.y >= 0 && box.y + box.height <= size.height).toBe(
    true,
  );

  await item(page, 'Відкрити сторінку програвача').click();
  await expect(page.getByRole('tab', { name: 'Черга' })).toBeVisible();

  await bar.locator('.now').click({ button: 'right', position: { x: 80, y: 10 } });
  await item(page, 'Перейти до виконавця').click();
  await item(page, 'Вакарчук').click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Черга' })).toBeHidden();
});

test('a submenu opens and closes with the arrows', async ({ page }) => {
  await mockApp(page);
  await page.goto('/');
  await started(page);
  await page
    .getByRole('contentinfo', { name: 'Програвач' })
    .getByRole('button', { name: 'Більше дій' })
    .focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(item(page, 'Перейти до виконавця')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(item(page, 'Океан Ельзи')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(item(page, 'Вакарчук')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(item(page, 'Перейти до виконавця')).toBeFocused();
  await expect(item(page, 'Вакарчук')).toBeHidden();
});

test('a listen is taken out of the history from its menu', async ({ page }) => {
  await mockApp(page, { session: { kind: 'signedIn' } });
  await page.goto('/');
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Бібліотека', exact: true })
    .click();
  await page.getByRole('button', { name: 'Історія' }).click();
  const first = page.getByRole('main').getByRole('listitem').first();
  await first.click({ button: 'right', position: { x: 300, y: 12 } });
  await item(page, 'Прибрати з історії').click();
  await expect(page.getByRole('button', { name: 'Скасувати' })).toBeVisible();
});

test('a playlist at the side has a menu', async ({ page }) => {
  const called = await mockApp(page, { session: { kind: 'signedIn' } });
  await page.goto('/');
  await page
    .getByRole('list', { name: 'Плейлисти' })
    .getByRole('button', { name: /Placeholder playlist 1/ })
    .click({ button: 'right' });
  await expect(menu(page).getByRole('menuitem')).toHaveText([
    'Відтворити',
    'Перемішати',
    'Грати наступною',
    'Додати до черги',
    'Скопіювати посилання',
    'Видалити з бібліотеки',
  ]);
  await item(page, 'Відтворити').click();
  await expect.poll(() => count(called, 'player_play')).toBe(1);
});
