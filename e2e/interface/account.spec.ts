import { expect, type Page } from '@playwright/test';

import type { AccountMenu } from '../../src/bindings';
import { count, mockApp, signedInUser, test } from './app-mock';

const session = { kind: 'signedIn' } as const;

const withChannel: AccountMenu = {
  ...signedInUser,
  identities: [...signedInUser.identities, { name: 'Мій гурт', pageId: '123456' }],
};

function menu(page: Page) {
  return page.locator('#account-menu');
}

async function openMenu(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Обліковий запис' }).click();
}

test('the account menu says who is signed in', async ({ page }) => {
  await mockApp(page, { session });
  await page.goto('/');

  const avatar = page.getByRole('button', { name: 'Обліковий запис' }).locator('img');
  await expect(avatar).toHaveAttribute('src', 'https://yt3.ggpht.com/tester');
  await openMenu(page);
  await expect(menu(page).getByRole('heading')).toHaveText('Тестовий користувач');
  await expect(menu(page)).toContainText('@tester');
  // One profile is nothing to choose between.
  await expect(menu(page).getByRole('group', { name: 'Профілі' })).toHaveCount(0);
  await expect(menu(page).getByRole('button')).toHaveText([
    'Історія',
    'Налаштування…',
    'Вийти з облікового запису',
  ]);
});

test('choosing a channel starts the interface over as it', async ({ page }) => {
  const called = await mockApp(page, { session, account: [withChannel] });
  await page.goto('/');
  await page.getByRole('button', { name: 'Бібліотека' }).first().click();
  await openMenu(page);

  const profiles = menu(page).getByRole('group', { name: 'Профілі' }).getByRole('button');
  await expect(profiles).toHaveText(['Тестовий користувач', 'Мій гурт']);
  await expect(profiles.first()).toHaveAttribute('aria-pressed', 'true');
  // The one in use is not switched to again.
  await profiles.first().click();
  expect(count(called, 'account_switch')).toBe(0);

  await openMenu(page);
  await profiles.nth(1).click();
  await expect.poll(() => count(called, 'account_switch')).toBe(1);
  expect(called.find((call) => call.command === 'account_switch')?.args).toBe(
    '{"channel":{"pageId":"123456","name":"Мій гурт"}}',
  );
  // Read again from the start, on the page the app opens with.
  await expect.poll(() => count(called, 'account_menu')).toBe(2);
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Бібліотека');
  await expect(page.getByRole('button', { name: 'Назад' })).toBeDisabled();
});

test('a channel in use can be left when the list of profiles fails', async ({ page }) => {
  const called = await mockApp(page, {
    session,
    account: [{ account: { name: 'Мій гурт' }, identities: [], active: '123456' }],
  });
  await page.goto('/');
  await openMenu(page);

  const personal = menu(page).getByRole('button', { name: 'Особистий профіль' });
  await expect(personal).toHaveAttribute('aria-pressed', 'false');
  await personal.click();
  await expect.poll(() => count(called, 'account_switch')).toBe(1);
  expect(called.find((call) => call.command === 'account_switch')?.args).toBe('{"channel":null}');
});

test('an account that cannot be read can be asked for again', async ({ page }) => {
  await mockApp(page, {
    session,
    account: [{ identities: [], failure: 'network' }, signedInUser],
  });
  await page.goto('/');
  await openMenu(page);

  await expect(menu(page)).toContainText('Не вдалося завантажити ваш обліковий запис');
  await menu(page).getByRole('button', { name: 'Повторити' }).click();
  await expect(menu(page).getByRole('heading')).toHaveText('Тестовий користувач');
});

test('a channel that is gone is told of before anything else', async ({ page }) => {
  const called = await mockApp(page, {
    session,
    account: [{ ...signedInUser, lost: 'Мій гурт' }, signedInUser],
  });
  await page.goto('/');

  const dialog = page.getByRole('dialog', { name: 'Канал недоступний' });
  await expect(dialog).toContainText('«Мій гурт» більше не входить до вашого облікового запису.');
  await dialog.getByRole('button', { name: 'Гаразд' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => count(called, 'account_menu')).toBe(2);
});

test('the settings say who is signed in, and sign out', async ({ page }) => {
  const called = await mockApp(page, { session });
  await page.goto('/');
  await page.getByRole('button', { name: 'Обліковий запис' }).click();
  await page.getByRole('button', { name: 'Налаштування…' }).click();
  await page.getByRole('tab', { name: 'Акаунт' }).click();

  const panel = page.getByRole('tabpanel');
  await expect(panel).toContainText('Тестовий користувач');
  await expect(panel).toContainText('@tester');
  await panel.getByRole('button', { name: 'Вийти' }).click();
  await expect(panel).toContainText('Ви не ввійшли.');
  expect(count(called, 'sign_out')).toBe(1);
});
