import { count, expect, mockApp, sendExpiry, test, topSignIn } from './app-mock';

test('waits for the Google window, signs in and signs out', async ({ page }) => {
  const gate = Promise.withResolvers<undefined>();
  const called = await mockApp(page, { signInGate: gate.promise });
  await page.goto('/');

  await topSignIn(page).click();
  await expect(page.getByRole('status')).toHaveText('Увійдіть у вікні Google, що відкрилося.');
  await expect(topSignIn(page)).toBeDisabled();

  gate.resolve(undefined);
  await page.getByRole('button', { name: 'Обліковий запис' }).click();
  await page.getByRole('button', { name: 'Вийти з облікового запису' }).click();

  await expect(topSignIn(page)).toBeEnabled();
  expect(called.map((call) => call.command)).toEqual(
    expect.arrayContaining(['sign_in', 'sign_out']),
  );
});

test('shows why Google refused and lets the person try again', async ({ page }) => {
  await mockApp(page, { signIn: { kind: 'rejected' } });
  await page.goto('/');

  await topSignIn(page).click();

  await expect(page.getByRole('alert')).toContainText('Google відхилив вхід');
  await page.getByRole('button', { name: 'Закрити', exact: true }).click();
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(topSignIn(page)).toBeEnabled();
});

test('the account menu closes with Escape', async ({ page }) => {
  await mockApp(page, { session: { kind: 'signedIn' } });
  await page.goto('/');
  const signOut = page.getByRole('button', { name: 'Вийти з облікового запису' });
  await expect(signOut).toBeHidden();

  await page.getByRole('button', { name: 'Обліковий запис' }).click();
  await expect(signOut).toBeVisible();
  await page.keyboard.press('Escape');

  await expect(signOut).toBeHidden();
});

test('a session found at start gets its home page, and signing out gets the guest one', async ({
  page,
}) => {
  const called = await mockApp(page, { session: { kind: 'signedIn' } });
  await page.goto('/');
  // What was asked for while the session was still being checked is asked for again.
  await expect(page.getByRole('main').getByRole('region').first()).toBeVisible();

  const before = count(called, 'browse');
  await page.getByRole('button', { name: 'Обліковий запис' }).click();
  await page.getByRole('button', { name: 'Вийти з облікового запису' }).click();
  await expect.poll(() => count(called, 'browse')).toBeGreaterThan(before);
  await expect(page.getByRole('main').getByRole('region').first()).toBeVisible();
});

test('a sign-in the site refuses is cleared and asked for anew', async ({ page }) => {
  const called = await mockApp(page, {
    session: { kind: 'signedIn' },
    signIn: { kind: 'cancelled' },
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Обліковий запис' })).toBeVisible();

  await sendExpiry(page);
  await sendExpiry(page);

  await expect(page.getByRole('alert')).toContainText('Ваш сеанс завершився. Увійдіть знову.');
  await expect(topSignIn(page)).toBeEnabled();
  const asked = called.map((call) => call.command).filter((command) => command.startsWith('sign_'));
  expect(asked).toEqual(['sign_out', 'sign_in']);
});
