import { expect } from '@playwright/test';

import { count, mockApp, test } from './app-mock';

const signedIn = { session: { kind: 'signedIn' } } as const;

test('speaks English when the app says so', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, '__rwLanguage', { value: 'en' });
  });
  await mockApp(page, signedIn);
  await page.goto('/');

  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('button', { name: 'Library' }).first()).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search' })).toBeVisible();
  await page.getByRole('button', { name: 'Account' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  // Nothing of the interface is left in Ukrainian; what the site and the account say is theirs.
  await page.keyboard.press('Escape');
  const ours = await page.locator('.topbar, .sidebar').evaluateAll((parts) =>
    parts
      .flatMap((part) => [...part.querySelectorAll('button[aria-label], button, h2')])
      .map((each) => each.getAttribute('aria-label') ?? each.textContent)
      .filter((words) => /\p{Script=Cyrillic}/u.test(words) && !words.includes('Тестовий')),
  );
  expect(ours).toEqual([]);
});

test('a change of language waits for a restart, which it offers', async ({ page }) => {
  const called = await mockApp(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Налаштування' }).click();

  const language = page.getByRole('combobox', { name: 'Мова' });
  await expect(language).toHaveValue('system');
  await expect(page.getByRole('button', { name: 'Перезапустити' })).toHaveCount(0);
  await language.selectOption('en');
  await expect(page.getByText('Перезапустіть RutaWave, щоб застосувати мову')).toBeVisible();
  await page.getByRole('button', { name: 'Перезапустити' }).click();
  await expect.poll(() => count(called, 'restart_app')).toBe(1);
});
