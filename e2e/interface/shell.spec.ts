import type { Locator, Page } from '@playwright/test';

import { count, expect, mockApp, test, topSignIn } from './app-mock';

function sections(page: Page) {
  return page.getByRole('navigation', { name: 'Розділи' });
}

function heading(page: Page) {
  return page.getByRole('heading', { level: 1 });
}

async function open(page: Page, width = 1280, height = 800): Promise<void> {
  await page.setViewportSize({ width, height });
  await mockApp(page);
  await page.goto('/');
  await expect(topSignIn(page)).toBeEnabled();
}

/** Resizes and lets the page hear about it: two resizes within one frame would go unnoticed. */
async function resize(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 700 });
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
}

async function overflow(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const root = document.documentElement;
    return { x: root.scrollWidth - root.clientWidth, y: root.scrollHeight - root.clientHeight };
  });
}

test('opens every section from the sidebar', async ({ page }) => {
  await open(page);

  for (const [name, title] of [
    ['Огляд', 'Огляд'],
    ['Бібліотека', 'Насолоджуйтеся улюбленою музикою'],
    ['Подкасти', 'Насолоджуйтеся улюбленою музикою'],
    ['Головна', 'Головна'],
  ] as const) {
    await sections(page).getByRole('button', { name }).click();
    await expect(heading(page)).toHaveText(title);
    await expect(sections(page).getByRole('button', { name })).toHaveAttribute(
      'aria-current',
      'page',
    );
  }
});

test('walks back and forward through pages with buttons and keys', async ({ page }) => {
  await open(page);
  const back = page.getByRole('button', { name: 'Назад' });
  const forward = page.getByRole('button', { name: 'Вперед' });
  await expect(back).toBeDisabled();
  await expect(forward).toBeDisabled();

  await sections(page).getByRole('button', { name: 'Огляд' }).click();
  await page.getByRole('button', { name: 'Charts', exact: true }).click();
  await expect(heading(page)).toHaveText('Charts');

  await back.click();
  await expect(heading(page)).toHaveText('Огляд');
  await forward.click();
  await expect(heading(page)).toHaveText('Charts');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(heading(page)).toHaveText('Огляд');
  await page.keyboard.press('Control+BracketRight');
  await expect(heading(page)).toHaveText('Charts');

  // Choosing the section again returns to its first page.
  await sections(page).getByRole('button', { name: 'Огляд' }).click();
  await expect(heading(page)).toHaveText('Огляд');
  // Back and forward walk what was on screen, from one section to another.
  await back.click();
  await expect(sections(page).getByRole('button', { name: 'Головна' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(back).toBeDisabled();
  await forward.click();
  await expect(heading(page)).toHaveText('Огляд');

  await page.keyboard.press('Control+Digit3');
  await expect(heading(page)).toHaveText('Насолоджуйтеся улюбленою музикою');
});

test('searches from the box, reachable with Ctrl+L', async ({ page }) => {
  await open(page);

  await page.keyboard.press('Control+KeyL');
  await expect(page.getByRole('searchbox')).toBeFocused();
  await page.keyboard.type('Океан Ельзи');
  await page.keyboard.press('Enter');

  await expect(heading(page)).toHaveText('Пошук: Океан Ельзи');
  // A search belongs to no section.
  await expect(sections(page).locator('[aria-current]')).toHaveCount(0);
});

test('hides and shows the sidebar, with a menu to move around without it', async ({ page }) => {
  await open(page);
  const toggle = page.getByRole('button', { name: 'Показати або сховати бічну панель' });

  await toggle.click();
  await expect(sections(page)).toBeHidden();
  await page.getByRole('button', { name: 'Перейти' }).click();
  await page.getByRole('button', { name: 'Бібліотека' }).click();
  await expect(heading(page)).toHaveText('Насолоджуйтеся улюбленою музикою');

  await toggle.click();
  await expect(sections(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Перейти' })).toBeHidden();
});

test('folds the sidebar away in a narrow window', async ({ page }) => {
  await open(page);

  await resize(page, 1000);
  await expect(sections(page)).toBeHidden();
  await page.getByRole('button', { name: 'Показати або сховати бічну панель' }).click();
  await expect(sections(page)).toBeVisible();

  await resize(page, 1200);
  await expect(sections(page)).toBeVisible();
  await resize(page, 1000);
  await expect(sections(page)).toBeHidden();
});

test('tells a guest why a playlist needs an account', async ({ page }) => {
  await open(page);

  await page.getByRole('button', { name: 'Новий плейлист' }).click();

  await expect(page.getByText('Увійдіть, щоб створювати плейлисти', { exact: true })).toBeVisible();
});

test('nothing sticks out of the smallest window', async ({ page }) => {
  await open(page, 720, 600);

  for (const name of ['Головна', 'Огляд', 'Бібліотека', 'Подкасти']) {
    await page.getByRole('button', { name: 'Перейти' }).click();
    await page.locator('#go-menu').getByRole('button', { name }).click();
    expect(await overflow(page)).toEqual({ x: 0, y: 0 });
    await expect(topSignIn(page)).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('searchbox')).toBeInViewport({ ratio: 1 });
  }
});

test('the page scrolls under a top bar that stays put', async ({ page }) => {
  await open(page);
  // No page is long yet, so make one long.
  await page.locator('main .column').evaluate((column) => {
    const filler = document.createElement('div');
    filler.style.flex = '0 0 3000px';
    column.append(filler);
  });

  await page.mouse.move(700, 400);
  await page.mouse.wheel(0, 600);

  await expect
    .poll(() => page.locator('main').evaluate((main) => main.scrollTop))
    .toBeGreaterThan(0);
  expect(await overflow(page)).toEqual({ x: 0, y: 0 });
  await expect(topSignIn(page)).toBeInViewport({ ratio: 1 });

  await sections(page).getByRole('button', { name: 'Головна' }).click();
  await expect.poll(() => page.locator('main').evaluate((main) => main.scrollTop)).toBe(0);
});

test('keeps the settings button beside the sign-in button', async ({ page }) => {
  await open(page, 720, 600);
  const settings = await page
    .getByRole('banner')
    .getByRole('button', { name: 'Налаштування' })
    .boundingBox();
  const signIn = await topSignIn(page).boundingBox();
  if (settings === null || signIn === null) throw new Error('the top bar has no buttons');
  expect(settings.x + settings.width).toBeLessThanOrEqual(signIn.x);
  expect(settings.y + settings.height / 2).toBeCloseTo(signIn.y + signIn.height / 2, 0);
  expect(await overflow(page)).toEqual({ x: 0, y: 0 });
});

test('has the buttons of the window, also while the settings are open', async ({ page }) => {
  const called = await mockApp(page);
  await page.goto('/');
  const button = (name: string): Locator => page.getByRole('button', { name, exact: true });

  await button('Згорнути').click();
  await button('Розгорнути').click();
  await button('Закрити вікно').click();
  await expect.poll(() => count(called, 'plugin:window|minimize')).toBe(1);
  await expect.poll(() => count(called, 'plugin:window|toggle_maximize')).toBe(1);
  await expect.poll(() => count(called, 'plugin:window|close')).toBe(1);

  await page.setViewportSize({ width: 720, height: 600 });
  await button('Налаштування').click();
  const settings = page.getByRole('dialog', { name: 'Налаштування' });
  // In the smallest window they cover neither each other nor the way out of the settings.
  const own = await settings.getByRole('button', { name: 'Закрити', exact: true }).boundingBox();
  const corner = await settings.getByRole('button', { name: 'Закрити вікно' }).boundingBox();
  expect(own?.y).toBeGreaterThanOrEqual((corner?.y ?? 0) + (corner?.height ?? 0));
  await settings.getByRole('button', { name: 'Згорнути', exact: true }).click();
  await expect.poll(() => count(called, 'plugin:window|minimize')).toBe(2);
  await expect(settings).toBeVisible();
});
