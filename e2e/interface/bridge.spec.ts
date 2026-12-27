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

/** A page whose queue is kept the way the site keeps it. */
const queued = `${site}<script>
  const row = (videoId, title, selected) => ({
    playlistPanelVideoRenderer: {
      videoId,
      selected,
      title: { runs: [{ text: title }] },
      longBylineText: { runs: [{ text: 'Artist' }, { text: ' • Album' }] },
      lengthText: { runs: [{ text: '3:45' }] },
      thumbnail: { thumbnails: [{ url: 'small' }, { url: 'large' }] },
    },
  });
  const items = Array.from({ length: 700 }, (_, at) => row('v' + at, 'Song ' + at, at === 600));
  // A song with a video version comes wrapped together with it.
  items[601] = { playlistPanelVideoWrapperRenderer: { primaryRenderer: items[601] } };
  const listeners = [];
  const element = document.createElement('div');
  element.id = 'queue';
  element.queue = { store: { store: {
    getState: () => ({ queue: { items, repeatMode: 'ALL', shuffleEnabled: false } }),
    subscribe: (listener) => listeners.push(listener),
  } } };
  window.actions = [];
  element.dispatch = (action) => window.actions.push(action);
  window.changed = () => listeners.forEach((listener) => listener());
  document.documentElement.append(element);
</script>`;

test('the queue is reported around the current row, and a row is played by its track', async ({
  page,
}) => {
  const reports: unknown[] = [];
  await page.route('https://music.youtube.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: queued }),
  );
  await page.exposeFunction('keepReport', (_command: string, message: string) => {
    const parsed: unknown = JSON.parse(message);
    reports.push(parsed);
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

  const queues = (): string[] =>
    reports.map((report) => JSON.stringify(report)).filter((text) => text.includes('"queue"'));
  await expect.poll(() => queues().length).toBe(1);
  // 500 of the 700 rows, the current one among them.
  const sent = queues()[0] ?? '';
  expect(sent).toContain('"offset":200');
  expect(sent.match(/"videoId":"v\d+"/g)).toHaveLength(500);
  expect(sent).toContain(
    '{"videoId":"v601","title":"Song 601","artist":"Artist","links":[],"artwork":"large","length":"3:45","selected":false}',
  );
  expect(sent).toContain('"videoId":"v600","title":"Song 600"');

  // A change of the page's state that leaves the queue as it was sends nothing.
  await page.evaluate('window.changed()');
  await page.waitForTimeout(300);
  expect(queues()).toHaveLength(1);

  expect(await page.evaluate('window.__rwBridge.run("jump", 601, "v601")')).toBe(true);
  // The page has reordered the queue since the app read it.
  expect(await page.evaluate('window.__rwBridge.run("jump", 5, "v601")')).toBe(false);
  expect(await page.evaluate('window.actions')).toEqual([{ type: 'SET_INDEX', payload: 601 }]);
});
