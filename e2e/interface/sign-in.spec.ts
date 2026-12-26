import { expect, mockApp, test } from './app-mock';

test('waits for the Google window, signs in and signs out', async ({ page }) => {
  const gate = Promise.withResolvers<undefined>();
  const called = await mockApp(page, { signInGate: gate.promise });
  await page.goto('/');

  await page.getByRole('button', { name: 'Увійти через Google' }).click();
  await expect(page.getByRole('status')).toHaveText('Увійдіть у вікні Google, що відкрилося.');
  await expect(page.getByRole('button')).toBeDisabled();

  gate.resolve(undefined);
  await expect(page.getByRole('status')).toHaveText('Ви увійшли.');

  await page.getByRole('button', { name: 'Вийти' }).click();
  await expect(page.getByRole('status')).toHaveText('Ви не увійшли.');
  expect(called).toEqual(expect.arrayContaining(['sign_in', 'sign_out']));
});

test('shows why Google refused and lets the person try again', async ({ page }) => {
  await mockApp(page, { signIn: { kind: 'rejected' } });
  await page.goto('/');

  await page.getByRole('button', { name: 'Увійти через Google' }).click();

  await expect(page.getByRole('alert')).toContainText('Google відхилив вхід');
  await expect(page.getByRole('button', { name: 'Увійти через Google' })).toBeEnabled();
});

test('the button works from the keyboard', async ({ page }) => {
  const called = await mockApp(page);
  await page.goto('/');
  await expect(page.getByRole('button')).toBeEnabled();

  await page.keyboard.press('Tab');
  await expect(page.getByRole('button')).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('status')).toHaveText('Ви увійшли.');
  expect(called).toContain('sign_in');
});

test('fits the smallest window without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 480 });
  await mockApp(page, { signIn: { kind: 'failed', message: 'Довге повідомлення. '.repeat(8) } });
  await page.goto('/');

  await page.getByRole('button', { name: 'Увійти через Google' }).click();
  await expect(page.getByRole('alert')).toBeVisible();

  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return {
      x: root.scrollWidth - root.clientWidth,
      y: root.scrollHeight - root.clientHeight,
    };
  });
  expect(overflow).toEqual({ x: 0, y: 0 });
  await expect(page.getByRole('button')).toBeInViewport({ ratio: 1 });
});
