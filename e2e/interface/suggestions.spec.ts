import type { Page } from '@playwright/test';

import type { Item } from '../../src/bindings';
import { count, expect, mockApp, test } from './app-mock';

const signedIn = { kind: 'signedIn' } as const;

const suggested: Item = {
  target: { kind: 'song', videoId: 'suggested01', playlistId: null, video: false },
  title: 'Suggested Song',
  artists: [],
  explicit: false,
  available: true,
};

const moreShelves = [{ title: 'Suggestions', layout: 'list' as const, items: [suggested] }];

async function opened(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('.sidebar').getByRole('button', { name: 'Placeholder playlist 1' }).click();
}

test('a suggested song is added to one’s own playlist and leaves the suggestions', async ({
  page,
}) => {
  const called = await mockApp(page, {
    session: signedIn,
    ownPlaylist: true,
    moreShelves,
    added: { kind: 'added', rows: [{ videoId: 'suggested01', setVideoId: 'NEWPLACE' }] },
  });
  await opened(page);
  const suggestions = page.getByRole('region', { name: 'Пропозиції' });
  await expect(suggestions.locator('.track')).toHaveCount(1);
  const tracks = page.getByRole('main').locator('.entity > .track-list .track');
  const before = await tracks.count();

  await suggestions.getByRole('button', { name: 'Додати: Suggested Song' }).click();
  await expect.poll(() => count(called, 'playlist_add')).toBe(1);
  await expect(tracks).toHaveCount(before + 1);
  await expect(suggestions).toHaveCount(0);
  await expect(page.locator('.toasts')).toContainText('Додано до плейлиста');
});

test('another’s playlist offers nothing to add', async ({ page }) => {
  await mockApp(page, { session: signedIn, moreShelves });
  await opened(page);
  await expect(page.getByRole('main').getByText('Suggested Song')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Пропозиції' })).toHaveCount(0);
});
