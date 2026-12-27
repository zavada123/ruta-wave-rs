import type { Locator, Page } from '@playwright/test';

import type { AddReply, CreateReply, Queue, View } from '../../src/bindings';
import {
  count,
  expect,
  mockApp,
  searchFixture,
  sendQueue,
  sendView,
  sidebarFixture,
  test,
  type Call,
} from './app-mock';

const signedIn = { kind: 'signedIn' } as const;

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

const queue: Queue = {
  offset: 0,
  entries: ['Обійми', 'Без бою'].map((title, index) => ({
    videoId: `track${String(index)}`,
    title,
    artist: 'Океан Ельзи',
    artists: [],
    selected: index === 0,
  })),
};

/** The playlists of the side list that are the account's to fill. */
function own(): { title: string; playlistId: string }[] {
  return sidebarFixture().flatMap(({ title, target }) =>
    target.kind === 'playlist' && target.playlistId !== 'LM'
      ? [{ title, playlistId: target.playlistId ?? '' }]
      : [],
  );
}

function firstSong(): { title: string; videoId: string } {
  const { results } = searchFixture('search');
  const sections = results.kind === 'grouped' ? results.sections : [];
  const item = sections.find((section) => section.kind === 'songs')?.items[0];
  if (item?.target.kind !== 'song') throw new Error('the fixture has no song');
  return { title: item.title, videoId: item.target.videoId };
}

/** Until the account's lists are there, nobody is known to be signed in. */
async function signedInApp(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('list', { name: 'Плейлисти' })).toBeVisible();
}

/** From the menu of the first song found. */
async function addFromSearch(page: Page): Promise<void> {
  await page.goto('/');
  const box = page.getByRole('searchbox', { name: 'Пошук', exact: true });
  await box.fill('radiohead');
  await box.press('Enter');
  const row = page
    .getByRole('region', { name: 'Пісні' })
    .getByRole('listitem')
    .filter({ hasText: firstSong().title })
    .first();
  await row.click({ button: 'right', position: { x: 300, y: 12 } });
  await page.getByRole('menuitem', { name: 'Додати до плейлиста…' }).click();
}

function popover(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Додати до плейлиста' });
}

function dialog(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Новий плейлист' });
}

function toast(page: Page): Locator {
  return page.locator('.toasts');
}

function sent(called: readonly Call[], command: string): unknown[] {
  return called
    .filter((call) => call.command === command)
    .map((call): unknown => JSON.parse(call.args));
}

test('a guest is asked to sign in, for a song and for a new playlist', async ({ page }) => {
  const called = await mockApp(page);
  await addFromSearch(page);
  await expect(
    page.getByText('Увійдіть, щоб додавати пісні до плейлистів').filter({ visible: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(
    page.getByText('Увійдіть, щоб додавати пісні до плейлистів').filter({ visible: true }),
  ).toHaveCount(0);
  await page.keyboard.press('Control+KeyN');
  await expect(
    page.getByText('Увійдіть, щоб створювати плейлисти').filter({ visible: true }),
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(count(called, 'playlist_add')).toBe(0);
});

test('a song goes into a playlist that is found by name, and can be taken back', async ({
  page,
}) => {
  const called = await mockApp(page, { session: signedIn });
  await addFromSearch(page);
  const [first, second] = own();
  if (first === undefined || second === undefined) throw new Error('two playlists are needed');
  const lines = popover(page).locator('.add-to-list button');
  // Not the liked songs: they are filled by liking.
  await expect(lines).toHaveText([first.title, second.title]);
  const search = popover(page).getByRole('searchbox');
  await expect(search).toBeFocused();
  await search.fill('nothing like it');
  await expect(popover(page).getByText('Нічого не знайдено')).toBeVisible();
  await search.fill(second.title.slice(-3).toUpperCase());
  await expect(lines).toHaveText([second.title]);
  // A space typed here is a space, not play or pause.
  await search.press('Space');
  await search.press('Backspace');
  await lines.first().click();
  await expect(popover(page)).toHaveCount(0);
  await expect(toast(page)).toContainText(`Додано до «${second.title}»`);
  expect(sent(called, 'playlist_add')).toEqual([
    { playlistId: second.playlistId, videoIds: [firstSong().videoId] },
  ]);
  expect(count(called, 'player_command')).toBe(0);

  await toast(page).getByRole('button', { name: 'Скасувати' }).click();
  await expect
    .poll(() => sent(called, 'playlist_remove'))
    .toEqual([
      {
        playlistId: second.playlistId,
        rows: [{ videoId: 'added', setVideoId: '56B44F6D10557CC6' }],
      },
    ]);
});

const unchanged: readonly {
  readonly name: string;
  readonly added: AddReply;
  readonly said: string;
}[] = [
  { name: 'was there', added: { kind: 'added', rows: [] }, said: 'Вже в' },
  {
    name: 'was refused',
    added: { kind: 'failed', reason: 'network' },
    said: 'Не вдалося додати до',
  },
];

for (const { name, added, said } of unchanged) {
  test(`a song that ${name} is told apart`, async ({ page }) => {
    await mockApp(page, { session: signedIn, added });
    await addFromSearch(page);
    const title = own()[0]?.title ?? '';
    await popover(page).getByRole('button', { name: title }).click();
    await expect(toast(page)).toContainText(`${said} «${title}»`);
    await expect(toast(page).getByRole('button', { name: 'Скасувати' })).toHaveCount(0);
  });
}

test('the offer of playlists goes away with Esc or a press elsewhere', async ({ page }) => {
  await mockApp(page, { session: signedIn });
  await addFromSearch(page);
  await expect(popover(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popover(page)).toHaveCount(0);
  await addFromSearch(page);
  await page.getByRole('main').click({ position: { x: 5, y: 5 } });
  await expect(popover(page)).toHaveCount(0);
});

test('a new playlist is asked for, listed at once and opened', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await page.goto('/');
  await page.locator('.sidebar').getByRole('button', { name: 'Новий плейлист' }).click();
  const title = dialog(page).getByRole('textbox', { name: 'Назва' });
  const create = dialog(page).getByRole('button', { name: 'Створити' });
  await expect(title).toBeFocused();
  await expect(create).toBeDisabled();
  await title.fill('   ');
  await expect(create).toBeDisabled();
  await title.fill('є'.repeat(151));
  await expect(dialog(page).getByText('151/150')).toBeVisible();
  await expect(dialog(page).getByText('Назва може містити до 150 символів.')).toBeVisible();
  await expect(create).toBeDisabled();
  await title.fill('  Дорога  ');
  await expect(dialog(page).getByText('/150')).toHaveCount(0);
  await expect(dialog(page).getByRole('combobox', { name: 'Доступ' })).toHaveValue('private');
  await dialog(page).getByRole('textbox', { name: 'Опис' }).fill('для поїздок');
  await dialog(page).getByRole('combobox', { name: 'Доступ' }).selectOption('За посиланням');
  await title.press('Enter');
  await expect(dialog(page)).toHaveCount(0);
  expect(sent(called, 'playlist_create')).toEqual([
    {
      draft: {
        title: '  Дорога  ',
        description: 'для поїздок',
        privacy: 'unlisted',
        videoIds: [],
      },
    },
  ]);
  // The site's list does not have it yet.
  const listed = page.locator('.sidebar').getByRole('button', { name: 'Дорога' });
  await expect(listed).toHaveAttribute('aria-current', 'page');
  await expect
    .poll(() => sent(called, 'entity'))
    .toEqual([{ target: { browseId: 'VLPLnew', params: null } }]);
});

test('a playlist just made is waited for until the site has it', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn, entityLate: { count: 2 } });
  await page.goto('/');
  await page.locator('.sidebar').getByRole('button', { name: 'Новий плейлист' }).click();
  await dialog(page).getByRole('textbox', { name: 'Назва' }).fill('Дорога');
  await dialog(page).getByRole('button', { name: 'Створити' }).click();
  await expect(page.getByRole('main').locator('.entity')).toBeVisible();
  expect(count(called, 'entity')).toBe(3);
});

const unmade: readonly {
  readonly name: string;
  readonly created: CreateReply;
  readonly stays: boolean;
  readonly said: string;
}[] = [
  {
    name: 'was not made',
    created: { kind: 'failed', reason: 'unexpected', mayExist: false },
    stays: true,
    said: 'Не вдалося створити плейлист',
  },
  {
    name: 'may have been made',
    created: { kind: 'failed', reason: 'network', mayExist: true },
    stays: false,
    said: 'Плейлист, імовірно, створено',
  },
];

for (const { name, created, stays, said } of unmade) {
  test(`a playlist that ${name} is not asked for twice`, async ({ page }) => {
    const called = await mockApp(page, { session: signedIn, created });
    await signedInApp(page);
    await page.keyboard.press('Control+KeyN');
    await dialog(page).getByRole('textbox', { name: 'Назва' }).fill('Дорога');
    await dialog(page).getByRole('button', { name: 'Створити' }).click();
    await expect(toast(page)).toContainText(said);
    await expect(dialog(page)).toHaveCount(stays ? 1 : 0);
    expect(count(called, 'playlist_create')).toBe(1);
  });
}

test('the queue is kept in a new playlist or in one there is', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await page.goto('/');
  await sendView(page, playing);
  await sendQueue(page, queue);
  const bar = page.getByRole('contentinfo', { name: 'Програвач' });
  await bar.getByRole('button', { name: 'Черга', exact: true }).click();
  const save = page.getByRole('button', { name: 'Зберегти чергу як плейлист' });
  await save.click();
  await page.getByRole('menuitem', { name: 'Новий плейлист…' }).click();
  await dialog(page).getByRole('button', { name: 'Скасувати' }).click();
  await expect(dialog(page)).toHaveCount(0);

  await save.click();
  await page.getByRole('menuitem', { name: 'Додати до плейлиста…' }).click();
  const title = own()[0]?.title ?? '';
  await popover(page).getByRole('button', { name: title }).click();
  expect(sent(called, 'playlist_add')).toEqual([
    { playlistId: own()[0]?.playlistId, videoIds: ['track0', 'track1'] },
  ]);
});

test('a new playlist made from the offer starts with the song', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await addFromSearch(page);
  await popover(page).getByRole('button', { name: 'Новий плейлист…' }).click();
  await expect(popover(page)).toHaveCount(0);
  await dialog(page).getByRole('textbox', { name: 'Назва' }).fill('Дорога');
  await dialog(page).getByRole('button', { name: 'Створити' }).click();
  await expect
    .poll(() => sent(called, 'playlist_create'))
    .toEqual([
      {
        draft: {
          title: 'Дорога',
          description: '',
          privacy: 'private',
          videoIds: [firstSong().videoId],
        },
      },
    ]);
});

test('the library offers a new playlist among its playlists', async ({ page }) => {
  await mockApp(page, { session: signedIn });
  await signedInApp(page);
  await page.getByRole('button', { name: 'Бібліотека' }).click();
  await page.locator('.new-card button').click();
  await expect(dialog(page)).toBeVisible();
  // Esc closes it and nothing else.
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Бібліотека' })).toBeVisible();
});
