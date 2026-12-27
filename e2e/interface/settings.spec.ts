import type { Page } from '@playwright/test';

import { count, expect, mockApp, test, type Call } from './app-mock';

const signedIn = { kind: 'signedIn' } as const;

async function opened(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Розділи' })).toBeVisible();
}

function sent(called: readonly Call[], command: string): unknown[] {
  return called
    .filter((call) => call.command === command)
    .map((call): unknown => JSON.parse(call.args));
}

test('the settings window sets what the app keeps', async ({ page }) => {
  const called = await mockApp(page, { window: 'settings' });
  await page.goto('/');
  await expect(page.getByRole('tab', { name: 'Загальні' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('combobox', { name: 'Відкривати на' }).selectOption('library');
  await page.getByRole('switch', { name: 'Відкривати під час входу в систему' }).check();
  // What hangs on the icon waits for the icon.
  const click = page.getByRole('switch', { name: 'Клік по значку ставить паузу' });
  await expect(click).toBeDisabled();
  await page.getByRole('switch', { name: 'Значок у треї' }).check();
  await click.check();
  await page.getByRole('switch', { name: 'Тримати вікно поверх інших' }).check();
  await page.getByRole('tab', { name: 'Додатково' }).click();
  await page.getByRole('switch', { name: 'Сповіщати про зміну треку' }).uncheck();
  await page.getByRole('switch', { name: 'Караоке-тексти' }).check();
  await expect(page.getByRole('status')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Відтворення' }).click();
  await page.getByRole('switch', { name: 'Показувати кнопку дизлайка' }).uncheck();
  await expect.poll(() => count(called, 'settings_set')).toBe(8);
  expect(sent(called, 'settings_set').at(-1)).toEqual({
    settings: {
      language: 'system',
      openingPage: 'library',
      alwaysOnTop: true,
      resumeOnStart: true,
      showDislikeButton: false,
      podcastHostAsArtist: false,
      tray: true,
      trayClickToggles: true,
      hideFromTaskbar: false,
      openAtLogin: true,
      notify: false,
      artworkColors: true,
      karaoke: true,
      checkUpdates: true,
      notifyUpdates: true,
      betaUpdates: false,
      pauseDuringCalls: true,
      resumeAfterCall: true,
      callExceptions: [],
    },
  });
  // The arrows move between the tabs.
  await page.getByRole('tab', { name: 'Відтворення' }).press('ArrowRight');
  await expect(page.getByRole('switch', { name: 'Караоке-тексти' })).toBeChecked();
  await page.getByRole('tab', { name: 'Додатково' }).press('ArrowRight');
  await expect(page.getByRole('button', { name: 'Перевірити зараз' })).toBeVisible();
  await page.getByRole('tab', { name: 'Оновлення' }).press('ArrowRight');
  await expect(page.getByRole('table', { name: 'Клавіші' })).toContainText('Ctrl+Shift+F');
});

test('notes that Windows keeps back are said to be, with a way to allow them', async ({ page }) => {
  const called = await mockApp(page, { window: 'settings', notificationsBlocked: true });
  await page.goto('/');
  await page.getByRole('tab', { name: 'Додатково' }).click();
  await expect(page.getByRole('status')).toContainText('Сповіщення вимкнено в параметрах Windows');
  await page.getByRole('button', { name: 'Відкрити параметри' }).click();
  await expect.poll(() => count(called, 'open_notification_settings')).toBe(1);
  // With the notes not wanted there is nothing to warn of.
  await page.getByRole('switch', { name: 'Сповіщати про зміну треку' }).uncheck();
  await expect(page.getByRole('status')).toHaveCount(0);
});

test('updates are looked for on request, and a new release is offered', async ({ page }) => {
  const newer = { version: '0.2.0', page: 'https://github.com/zavada123/ruta-wave-rs/releases/' };
  const called = await mockApp(page, {
    window: 'settings',
    updates: { version: '0.1.0', checkedAt: 1_800_000_000, newer },
  });
  await page.goto('/');
  await page.getByRole('tab', { name: 'Оновлення' }).click();
  await expect(page.getByText('Версія 0.1.0')).toBeVisible();
  await expect(page.getByText('Ще не перевірялося')).toBeVisible();
  await page.getByRole('button', { name: 'Перевірити зараз' }).click();
  await expect(page.getByRole('status')).toContainText('Доступна RutaWave 0.2.0');
  await expect(page.getByText(/^Остання перевірка: .*2027/)).toBeVisible();
  await page.getByRole('button', { name: 'Завантажити' }).click();
  await expect.poll(() => count(called, 'open_update')).toBe(1);

  await page.getByRole('combobox', { name: 'Канал' }).selectOption('beta');
  await expect.poll(() => sent(called, 'check_updates').at(-1)).toEqual({ betas: true });
  // Without the looks there is nothing to notify of.
  await page.getByRole('switch', { name: 'Перевіряти автоматично' }).uncheck();
  await expect(page.getByRole('switch', { name: 'Сповіщати про нові версії' })).toBeDisabled();
});

test('the menu by the clock opens the settings on a look for updates', async ({ page }) => {
  const called = await mockApp(page, { window: 'settings', updates: null });
  await page.goto('/');
  await expect(page.getByRole('tab', { name: 'Загальні' })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('rw-check-updates')));
  await expect(page.getByRole('tab', { name: 'Оновлення' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('status')).toContainText('Не вдалося перевірити оновлення');
  await expect.poll(() => count(called, 'check_updates')).toBe(1);
});

test('apps can be left out of what counts as a call', async ({ page }) => {
  const called = await mockApp(page, { window: 'settings' });
  await page.goto('/');
  await page.getByRole('tab', { name: 'Відтворення' }).click();
  const add = page.getByRole('combobox', { name: 'Додати застосунок' });
  await add.selectOption('Discord.exe');
  const listed = page.getByRole('region', { name: 'Не ставити на паузу для цих застосунків' });
  await expect(listed.getByRole('listitem')).toHaveText('Discord');
  await expect(add.getByRole('option')).toHaveText(['Вибрати…', 'zoom']);
  await listed.getByRole('button', { name: 'Прибрати Discord' }).click();
  await expect(listed.getByRole('listitem')).toHaveCount(0);
  expect(sent(called, 'settings_set').at(-1)).toMatchObject({ settings: { callExceptions: [] } });
  // Without the pause there is nothing to resume.
  await page.getByRole('switch', { name: 'Пауза під час дзвінків' }).uncheck();
  await expect(page.getByRole('switch', { name: 'Продовжити після дзвінка' })).toBeDisabled();
});

test('the account menu and Ctrl+, open the settings', async ({ page }) => {
  const called = await mockApp(page, { session: signedIn });
  await opened(page);
  await page.keyboard.press('Control+,');
  await expect.poll(() => count(called, 'open_settings')).toBe(1);
  await page.getByRole('button', { name: 'Обліковий запис' }).click();
  await page.getByRole('button', { name: 'Налаштування…' }).click();
  await expect.poll(() => count(called, 'open_settings')).toBe(2);
  await page.getByRole('button', { name: 'Обліковий запис' }).click();
  await page.getByRole('button', { name: 'Історія' }).click();
  await expect(page.getByRole('heading', { name: 'Історія', level: 1 })).toBeVisible();
});

test('a guest has the settings beside the way in', async ({ page }) => {
  const called = await mockApp(page);
  await opened(page);
  await page.getByRole('button', { name: 'Налаштування' }).click();
  await expect.poll(() => count(called, 'open_settings')).toBe(1);
});

test('the app opens where it was left, or where the settings say', async ({ page }) => {
  await mockApp(page, { session: signedIn });
  await opened(page);
  const nav = page.getByRole('navigation', { name: 'Розділи' });
  await nav.getByRole('button', { name: 'Бібліотека' }).click();
  await expect(nav.getByRole('button', { name: 'Бібліотека' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.reload();
  await expect(nav.getByRole('button', { name: 'Бібліотека' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('the chosen page wins over the last one', async ({ page }) => {
  await mockApp(page, { session: signedIn, settings: { openingPage: 'explore' } });
  await opened(page);
  const nav = page.getByRole('navigation', { name: 'Розділи' });
  await expect(nav.getByRole('button', { name: 'Огляд' })).toHaveAttribute('aria-current', 'page');
});

test('a guest is not started on a page of an account', async ({ page }) => {
  await mockApp(page, { settings: { openingPage: 'library' } });
  await opened(page);
  const nav = page.getByRole('navigation', { name: 'Розділи' });
  await expect(nav.getByRole('button', { name: 'Головна' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('Ctrl+Shift+M opens the mini player', async ({ page }) => {
  const called = await mockApp(page);
  await opened(page);
  await page.keyboard.press('Control+Shift+M');
  await expect.poll(() => count(called, 'open_mini_player')).toBe(1);
});
