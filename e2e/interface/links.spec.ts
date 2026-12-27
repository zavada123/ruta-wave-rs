import { expect } from '@playwright/test';

import { count, mockApp, sendLink, test } from './app-mock';

const session = { kind: 'signedIn' } as const;

test('a link opens the page it names, over the one shown', async ({ page }) => {
  const called = await mockApp(page, { session });
  await page.goto('/');
  const title = page.getByRole('heading', { level: 1 });

  await sendLink(page, { kind: 'page', browseId: 'FEmusic_charts' });
  await expect(title).toHaveText('Charts');

  await sendLink(page, { kind: 'search', query: 'daft punk' });
  await expect(page.getByRole('searchbox')).toHaveValue('daft punk');
  expect(called.findLast((call) => call.command === 'search')?.args).toContain('daft punk');

  await page.getByRole('button', { name: 'Назад' }).click();
  await expect(title).toHaveText('Charts');
});

test('a link to a section goes there, also from the player page', async ({ page }) => {
  await mockApp(page, { session });
  await page.goto('/');

  await sendLink(page, { kind: 'section', section: 'library' });
  await expect(page.getByRole('tab').first()).toBeVisible();
  await sendLink(page, { kind: 'history' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Історія');
});

test('a link to a track, an episode or a mix plays it', async ({ page }) => {
  const called = await mockApp(page);
  await page.goto('/');
  const played = () =>
    called.filter((call) => call.command === 'player_play').map((call) => call.args);

  await sendLink(page, { kind: 'track', videoId: 'abc', playlistId: 'PL1' });
  await sendLink(page, { kind: 'episode', videoId: '12345678901' });
  await sendLink(page, { kind: 'mix', playlistId: 'RDCLAK5uy' });

  await expect
    .poll(played)
    .toEqual([
      '{"request":{"kind":"track","videoId":"abc","playlistId":"PL1"}}',
      '{"request":{"kind":"episode","videoId":"12345678901"}}',
      '{"request":{"kind":"list","playlistId":"RDCLAK5uy"}}',
    ]);
});

test('a link to the history asks a guest to sign in', async ({ page }) => {
  const called = await mockApp(page, { signInGate: new Promise(() => undefined) });
  await page.goto('/');

  await sendLink(page, { kind: 'history' });
  await expect.poll(() => count(called, 'sign_in')).toBe(1);
});
