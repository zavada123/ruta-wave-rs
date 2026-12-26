import { expect, test } from './app-mock';

declare global {
  interface Window {
    readonly keepReport: (command: string, message: string) => Promise<void>;
  }
}

/** Stands in for the music site's page: its player appears a moment after the page does. */
const site = `<!doctype html><title>site</title><script>
  setTimeout(() => {
    const app = document.createElement('ytmusic-app');
    const player = document.createElement('div');
    player.id = 'movie_player';
    const calls = [];
    Object.assign(player, {
      playVideo: () => calls.push('play'),
      getVolume: () => 30,
      isMuted: () => false,
      getPlayerResponse: () => ({
        playabilityStatus: { status: 'OK' },
        videoDetails: { videoId: 'abc', title: 'Song', author: 'Artist', lengthSeconds: '10' },
      }),
    });
    app.append(player, document.createElement('video'));
    document.body.append(app);
    window.calls = calls;
  }, 300);
</script>`;

test('the built script reports from the player page and carries out what it is told', async ({
  page,
}) => {
  const reports: string[] = [];
  await page.route('https://music.youtube.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: site }),
  );
  await page.exposeFunction('keepReport', (command: string, message: string) => {
    expect(command).toBe('player_report');
    reports.push(message);
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      value: {
        invoke: async (command: string, args: { readonly message: string }) => {
          await window.keepReport(command, args.message);
        },
      },
    });
  });
  await page.addInitScript({ path: 'src-tauri/player/bridge.js' });
  await page.goto('https://music.youtube.com/watch?v=abc');

  // The kind of each report, read from the text as the Rust side reads it.
  const types = (): string[] =>
    reports.map((text) => /"report":\{"type":"(\w+)"/.exec(text)?.[1] ?? text);
  await expect.poll(types).toEqual(expect.arrayContaining(['ready', 'song', 'volume', 'playback']));
  expect(types()[0]).toBe('ready');

  expect(await page.evaluate('window.__rwBridge.run("play", null)')).toBe(true);
  expect(await page.evaluate('window.__rwBridge.run("pause", null)')).toBe(false);
  expect(await page.evaluate('window.calls')).toEqual(['play']);
  // Kept current, so the site never takes the listener to be away.
  expect(await page.evaluate('Date.now() - window._lact < 1000')).toBe(true);
});

test('the page cannot ask to be kept when the app takes the window elsewhere', async ({ page }) => {
  // As the music site does while something plays.
  const asking = `<!doctype html><title>site</title><button>music</button><script>
    window.onbeforeunload = (event) => event.preventDefault();
    addEventListener('beforeunload', (event) => event.preventDefault());
    addEventListener('beforeunload', (event) => event.preventDefault(), true);
  </script>`;
  await page.route('https://music.youtube.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: asking }),
  );
  await page.addInitScript({ path: 'src-tauri/player/bridge.js' });
  const asked: string[] = [];
  page.on('dialog', (dialog) => {
    asked.push(dialog.type());
    void dialog.accept();
  });

  await page.goto('https://music.youtube.com/watch?v=abc');
  // The browser asks only on a page that has been used.
  await page.getByRole('button').click();
  await page.evaluate(() => {
    location.href = '/watch?v=def';
  });
  await page.waitForURL('**/watch?v=def');

  expect(asked).toEqual([]);
});
