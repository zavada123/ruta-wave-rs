import type { Locator, Page } from '@playwright/test';

import { count, expect, mockApp, pageFixture, test, topSignIn } from './app-mock';

function sections(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Розділи' });
}

function heading(page: Page): Locator {
  return page.getByRole('heading', { level: 1 });
}

function shelf(page: Page, title: string): Locator {
  return page.getByRole('region', { name: title, exact: true });
}

function scrollTop(page: Page): Promise<number> {
  return page.locator('main').evaluate((main) => main.scrollTop);
}

/** The home page with enough in every shelf for it to scroll sideways and down. */
function longHome() {
  const home = pageFixture('home');
  const shelves = [0, 1, 2].flatMap((round) =>
    home.shelves.map((entry) => ({
      ...entry,
      title: `${entry.title ?? ''} ${String(round)}`,
      items: [...entry.items, ...entry.items, ...entry.items, ...entry.items],
    })),
  );
  return { ...home, shelves, continuation: null };
}

test('shows the home page with its filters and shelves', async ({ page }) => {
  const called = await mockApp(page);
  await page.goto('/');

  await expect(shelf(page, 'Morning boost').getByRole('listitem')).toHaveCount(3);
  await expect(shelf(page, "It's autumn")).toBeVisible();
  await expect(page.getByRole('group', { name: 'Фільтри' }).getByRole('button')).toHaveCount(10);
  // A mix opens its page when pressed, and plays with the button on its cover.
  const boost = shelf(page, 'Morning boost');
  await expect(boost.getByRole('button', { name: /^Відкрити: / })).toHaveCount(3);
  await expect(boost.getByRole('button', { name: /^Відтворити: / })).toHaveCount(3);
  expect(count(called, 'browse')).toBe(1);
});

test('presses a home filter and takes it off again', async ({ page }) => {
  const called = await mockApp(page, {
    browse: (args) => {
      const home = pageFixture('home');
      const [first] = home.chips;
      if (first === undefined || !args.includes('FEmusic_home')) return null;
      const chosen = args.includes(`"params":"${first.page.params ?? ''}"`);
      return {
        ...home,
        chips: home.chips.map((chip, at) => ({ ...chip, selected: chosen && at === 0 })),
      };
    },
  });
  await page.goto('/');
  const chip = page.getByRole('group', { name: 'Фільтри' }).getByRole('button').first();

  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  // Without the filter it is the first page again, which is already here.
  expect(count(called, 'browse')).toBe(2);
});

test('asks for more of the home page as its end comes near', async ({ page }) => {
  const called = await mockApp(page);
  await page.goto('/');

  await expect(shelf(page, 'Party music')).toBeAttached();
  await expect.poll(() => count(called, 'browse_more')).toBe(1);
});

test('scrolls a shelf with its arrows', async ({ page }) => {
  await mockApp(page, { browse: longHome });
  await page.goto('/');
  const first = shelf(page, 'Morning boost 0');
  const back = first.getByRole('button', { name: 'Прокрутити вліво' });
  const forward = first.getByRole('button', { name: 'Прокрутити вправо' });
  const list = first.getByRole('list');
  const left = (): Promise<number> => list.evaluate((element) => element.scrollLeft);

  await expect(back).toBeDisabled();
  await forward.click();
  await expect(back).toBeEnabled();
  await expect.poll(left).toBeGreaterThan(500);
  // Twelve cards, five at a time: the third screen is the last.
  await forward.click();
  await expect(forward).toBeDisabled();
  await back.click();
  await back.click();
  await expect(back).toBeDisabled();
  await expect.poll(left).toBe(0);
});

test('keeps the place on a page when coming back to it', async ({ page }) => {
  await mockApp(page, { browse: (args) => (args.includes('FEmusic_home') ? longHome() : null) });
  await page.goto('/');
  await expect(shelf(page, 'Morning boost 0')).toBeVisible();

  await page.mouse.move(700, 400);
  await page.mouse.wheel(0, 700);
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(500);
  const place = await scrollTop(page);

  await sections(page).getByRole('button', { name: 'Огляд' }).click();
  await expect.poll(() => scrollTop(page)).toBe(0);
  await sections(page).getByRole('button', { name: 'Головна' }).click();
  await expect.poll(() => scrollTop(page)).toBe(place);

  // Choosing the section one is on goes to its top.
  await sections(page).getByRole('button', { name: 'Головна' }).click();
  await expect.poll(() => scrollTop(page)).toBe(0);
});

test('opens charts from a tile, and remembers the country', async ({ page }) => {
  const called = await mockApp(page);
  await page.goto('/');

  await sections(page).getByRole('button', { name: 'Огляд' }).click();
  await page.getByRole('button', { name: 'Charts', exact: true }).click();
  await expect(shelf(page, 'Top artists').getByRole('listitem').first()).toBeVisible();

  const picker = page.getByRole('combobox', { name: 'Країна' });
  await expect(picker.getByRole('option')).toHaveCount(4);
  await expect(picker).toHaveValue('US');
  await picker.selectOption('DE');
  await expect.poll(() => called.some((call) => call.args.includes('"country":"DE"'))).toBe(true);
  expect(await page.evaluate(() => window.localStorage.getItem('chartsCountry'))).toBe('DE');
});

test('opens what is behind "Show all" and comes back', async ({ page }) => {
  await mockApp(page);
  await page.goto('/');
  await sections(page).getByRole('button', { name: 'Огляд' }).click();

  await shelf(page, 'New albums & singles').getByRole('button', { name: 'Показати всі' }).click();
  await expect(page.getByRole('button', { name: 'Назад' })).toBeEnabled();
  await page.getByRole('button', { name: 'Назад' }).click();
  await expect(shelf(page, 'New albums & singles')).toBeVisible();
});

test('searches, filters and corrects', async ({ page }) => {
  const called = await mockApp(page);
  await page.goto('/');
  await expect(topSignIn(page)).toBeEnabled();
  const box = page.getByRole('searchbox');
  const filters = page.getByRole('group', { name: 'Фільтри' });

  await box.fill('radiohead');
  await box.press('Enter');
  await expect(shelf(page, 'Найкращий результат')).toBeVisible();
  await expect(shelf(page, 'Пісні').getByRole('listitem')).toHaveCount(1);
  await expect(filters.getByRole('button', { name: 'Усі' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // "Show all" opens the filtered list, which continues as it is scrolled.
  await shelf(page, 'Пісні').getByRole('button', { name: 'Показати всі' }).click();
  await expect.poll(() => count(called, 'search_more')).toBe(1);
  await expect(page.locator('main').getByRole('listitem')).toHaveCount(6);

  await filters.getByRole('button', { name: 'Усі' }).click();
  await expect(shelf(page, 'Пісні')).toBeVisible();

  await box.fill('radiohed');
  await box.press('Enter');
  await expect(page.getByText('Показано результати для radiohead')).toBeVisible();
  await page.getByRole('button', { name: 'Шукати натомість radiohed' }).click();
  await expect.poll(() => called.at(-1)?.args).toContain('QgIIAQ');
});

test('says when a search finds nothing', async ({ page }) => {
  await mockApp(page);
  await page.goto('/');

  await page.getByRole('searchbox').fill('nothing');
  await page.getByRole('searchbox').press('Enter');

  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(
    'Нічого не знайдено за запитом «nothing»',
  );
});

test('offers to try again when a page does not come', async ({ page }) => {
  await mockApp(page, { failures: { count: 1, reason: 'network' } });
  await page.goto('/');

  await expect(page.getByRole('alert')).toContainText('Не вдалося завантажити головну');
  await page.getByRole('button', { name: 'Повторити' }).click();
  await expect(shelf(page, 'Morning boost')).toBeVisible();
});

test('loads the pages anew for the account after signing in', async ({ page }) => {
  const called = await mockApp(page);
  await page.goto('/');
  await expect(shelf(page, 'Morning boost')).toBeVisible();

  await topSignIn(page).click();

  await expect(page.getByRole('button', { name: 'Обліковий запис' })).toBeVisible();
  await expect.poll(() => count(called, 'browse')).toBe(2);
});

test('keeps every page inside the smallest window', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 600 });
  await mockApp(page, { browse: (args) => (args.includes('FEmusic_home') ? longHome() : null) });
  await page.goto('/');
  const sideways = (): Promise<number> =>
    page.locator('main').evaluate((main) => main.scrollWidth - main.clientWidth);

  await expect(shelf(page, 'Morning boost 0')).toBeVisible();
  expect(await sideways()).toBe(0);
  for (const key of ['Control+Digit2', 'Control+Digit1']) {
    await page.keyboard.press(key);
    await expect(heading(page)).toBeAttached();
    expect(await sideways()).toBe(0);
  }
  await page.getByRole('searchbox').fill('radiohead');
  await page.getByRole('searchbox').press('Enter');
  await expect(shelf(page, 'Найкращий результат')).toBeVisible();
  expect(await sideways()).toBe(0);
});
