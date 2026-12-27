import type { View } from '../../src/bindings';
import { count, expect, mockApp, sendView, test, type Call } from './app-mock';

const signedIn = { kind: 'signedIn' } as const;

const playing: View = {
  paused: false,
  elapsedMs: 60_000,
  volume: 100,
  muted: false,
  repeat: 'off',
  shuffle: false,
  ad: false,
  buffering: false,
  held: false,
  song: { videoId: 'track0', title: 'Обійми', artist: 'Океан Ельзи', durationMs: 240_000 },
};

function sent(called: readonly Call[], command: string): unknown[] {
  return called
    .filter((call) => call.command === command)
    .map((call): unknown => JSON.parse(call.args));
}

test.use({ viewport: { width: 320, height: 96 } });

test('the mini player shows what plays and drives it', async ({ page }) => {
  const called = await mockApp(page, { window: 'mini', session: signedIn });
  await page.goto('/');
  await expect(page.getByText('Нічого не грає')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Наступний' })).toBeDisabled();

  await sendView(page, playing);
  await expect(page.getByText('Обійми')).toBeVisible();
  await expect(page.getByText('Океан Ельзи')).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
  await page.getByRole('button', { name: 'Пауза' }).click();
  await page.keyboard.press('Control+ArrowRight');
  await expect.poll(() => count(called, 'player_command')).toBe(2);
  expect(sent(called, 'player_command')).toEqual([
    { command: { kind: 'toggle' } },
    { command: { kind: 'next' } },
  ]);

  const like = page.getByRole('button', { name: 'Подобається' });
  await like.click();
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  expect(sent(called, 'rate')).toEqual([{ videoId: 'track0', rating: 'like' }]);
  // Rated in the app's window.
  await sendView(page, { ...playing, rated: 'indifferent' });
  await expect(like).toHaveAttribute('aria-pressed', 'false');

  await page.getByRole('button', { name: 'Показати RutaWave' }).click();
  await page.getByRole('button', { name: 'Закрити міні-плеєр' }).click();
  await expect.poll(() => count(called, 'show_main_window')).toBe(1);
  await expect.poll(() => count(called, 'close_mini_player')).toBe(1);
});

test('a guest cannot like, and an advertisement can be neither liked nor passed', async ({
  page,
}) => {
  await mockApp(page, { window: 'mini' });
  await page.goto('/');
  await sendView(page, playing);
  await expect(page.getByRole('button', { name: 'Подобається' })).toBeDisabled();
  await sendView(page, { ...playing, ad: true });
  await expect(page.getByText('Реклама')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Наступний' })).toBeDisabled();
});
