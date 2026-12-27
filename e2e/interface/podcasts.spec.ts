import type { Locator, Page } from '@playwright/test';

import { count, expect, mockApp, test, type Call } from './app-mock';

const signedIn = { kind: 'signedIn' } as const;

async function openPodcasts(page: Page): Promise<void> {
  await page.goto('/');
  await page
    .getByRole('navigation', { name: 'Розділи' })
    .getByRole('button', { name: 'Подкасти' })
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Подкасти');
}

function part(page: Page, name: string): Locator {
  return page.getByRole('main').getByRole('region', { name });
}

function asked(called: readonly Call[], section: string): number {
  return called.filter((call) => call.command === 'podcasts' && call.args.includes(`"${section}"`))
    .length;
}

test('shows the saved shows, the episodes set aside and the channels, to the end', async ({
  page,
}) => {
  const called = await mockApp(page, { session: signedIn });
  await openPodcasts(page);
  await expect(part(page, 'Збережені шоу').getByText('DOU News')).toBeVisible();
  await expect(part(page, 'Епізоди на потім').getByText(/Вибори в США/)).toBeVisible();
  const channels = part(page, 'Канали');
  await expect(channels.getByText('fwdays')).toBeVisible();
  await channels.getByText('fwdays').scrollIntoViewIfNeeded();
  await expect(channels.getByRole('button', { name: 'Відкрити: DOU', exact: true })).toBeVisible();
  expect(count(called, 'podcasts_more')).toBe(1);
  expect(called.find((call) => call.command === 'podcasts_more')?.args).toContain(
    '"section":"channels"',
  );
});

test('an episode plays with one click, and a show and a channel open', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await openPodcasts(page);
  await part(page, 'Епізоди на потім')
    .getByRole('button', { name: /^Відтворити/ })
    .click();
  await expect.poll(() => count(called, 'player_play')).toBe(1);
  expect(called.find((call) => call.command === 'player_play')?.args).toContain('-tAON7KHPFE');

  await part(page, 'Збережені шоу').getByRole('button', { name: 'Відкрити: DOU News' }).click();
  await expect.poll(() => count(called, 'entity')).toBe(1);
  await page.getByRole('button', { name: 'Назад' }).click();
  await part(page, 'Канали').getByRole('button', { name: 'Відкрити: fwdays' }).click();
  await expect.poll(() => count(called, 'entity')).toBe(2);
  expect(called.findLast((call) => call.command === 'entity')?.args).toContain('"UC3NDb');
});

test('one part failing leaves the others, and is asked for again', async ({ page }) => {
  await mockApp(page, { session: signedIn, podcastFailures: ['episodes'] });
  await openPodcasts(page);
  const episodes = part(page, 'Епізоди на потім');
  await expect(episodes).toContainText('Не вдалося завантажити більше');
  await expect(part(page, 'Збережені шоу').getByText('DOU News')).toBeVisible();
  await episodes.getByRole('button', { name: 'Повторити' }).click();
  await expect(episodes.getByText(/Вибори в США/)).toBeVisible();
});

test('all parts failing takes the page, until they are asked for again', async ({ page }) => {
  await mockApp(page, {
    session: signedIn,
    podcastFailures: ['shows', 'episodes', 'channels'],
  });
  await openPodcasts(page);
  await expect(page.getByRole('alert')).toContainText('Не вдалося завантажити ваші подкасти');
  await page.getByRole('alert').getByRole('button', { name: 'Повторити' }).click();
  await expect(part(page, 'Збережені шоу').getByText('DOU News')).toBeVisible();
});

test('says what will appear where there is nothing yet', async ({ page }) => {
  await mockApp(page, { session: signedIn, emptyPodcasts: true });
  await openPodcasts(page);
  await expect(part(page, 'Збережені шоу')).toContainText(
    'Тут з’являться подкасти, які ви збережете',
  );
  await expect(part(page, 'Епізоди на потім')).toContainText(
    'Тут з’являться епізоди, які ви збережете на потім',
  );
  await expect(part(page, 'Канали')).toContainText('Тут з’являться канали, на які ви підписані');
});

test('a show kept or given up is looked for again', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await openPodcasts(page);
  await part(page, 'Збережені шоу').getByRole('button', { name: 'Відкрити: DOU News' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Видалити з бібліотеки' }).click();
  await expect.poll(() => asked(called, 'shows')).toBe(2);
  expect(asked(called, 'channels')).toBe(1);
});
