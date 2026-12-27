import type { Page } from '@playwright/test';

import { expect, mockApp, test, type Call } from './app-mock';

function saved(called: readonly Call[]): unknown {
  const last = called.filter((call) => call.command === 'settings_set').at(-1);
  if (last === undefined) return null;
  const sent: unknown = JSON.parse(last.args);
  return sent;
}

async function searched(page: Page): Promise<void> {
  await page.goto('/');
  const box = page.getByRole('searchbox');
  await box.fill('radiohead');
  await box.press('Enter');
  await expect(page.getByRole('region', { name: 'Пісні' })).toBeVisible();
}

test('a song is blocked from its menu and let back from the settings', async ({ page }) => {
  const called = await mockApp(page);
  await searched(page);
  const row = page.getByRole('region', { name: 'Пісні' }).getByRole('listitem').first();
  await row.click({ button: 'right', position: { x: 300, y: 12 } });
  await page.getByRole('menuitem', { name: 'Не грати цю пісню' }).click();

  await expect(row).toHaveAttribute('data-blocked', 'true');
  await expect(row.getByRole('img', { name: 'У чорному списку' })).toBeVisible();
  await expect(page.getByText(/^Більше не гратиме:/)).toBeVisible();
  await expect
    .poll(() => saved(called))
    .toMatchObject({ settings: { blocked: [{ kind: 'song' }] } });

  await page.keyboard.press('Control+,');
  await page.getByRole('tab', { name: 'Відтворення' }).click();
  const list = page.getByRole('region', { name: 'Чорний список' });
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await list.getByRole('button', { name: /^Прибрати / }).click();
  await expect(list.getByRole('listitem')).toHaveCount(0);
  await expect.poll(() => saved(called)).toMatchObject({ settings: { blocked: [] } });
  await page.keyboard.press('Escape');
  await expect(row).not.toHaveAttribute('data-blocked');
});

test('an artist blocked from a song marks all their songs, and can be taken back', async ({
  page,
}) => {
  const called = await mockApp(page);
  await searched(page);
  const rows = page.getByRole('region', { name: 'Пісні' }).getByRole('listitem');
  await rows.first().click({ button: 'right', position: { x: 300, y: 12 } });
  await page
    .getByRole('menuitem', { name: /^Не грати виконавця «/ })
    .first()
    .click();
  await expect(rows.first()).toHaveAttribute('data-blocked', 'true');
  await expect
    .poll(() => saved(called))
    .toMatchObject({ settings: { blocked: [{ kind: 'artist' }] } });

  await page.keyboard.press('Control+z');
  await expect(rows.first()).not.toHaveAttribute('data-blocked');
  await expect.poll(() => saved(called)).toMatchObject({ settings: { blocked: [] } });
});
