import { count, expect, mockApp, test } from './app-mock';

test('says when the network is gone, and asks again for what failed once it is back', async ({
  page,
  context,
}) => {
  const failures = { count: 1, reason: 'network' as const };
  const called = await mockApp(page, { failures });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Повторити' })).toBeVisible();

  await context.setOffline(true);
  await expect(page.getByText('Немає з’єднання')).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText('Немає з’єднання')).toBeHidden();
  await expect.poll(() => count(called, 'browse')).toBe(2);
  await expect(page.getByRole('button', { name: 'Повторити' })).toBeHidden();
  // The player is told both ways.
  expect(
    called.filter((call) => call.command === 'player_network').map((call) => call.args),
  ).toEqual(['{"online":true}', '{"online":false}', '{"online":true}']);
});
