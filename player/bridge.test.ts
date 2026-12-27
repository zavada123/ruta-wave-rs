import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Report } from '../src/bindings';
import { startBridge, type Bridge } from './bridge';

/** The parts of the site's page the script uses, with the calls it makes recorded. */
function fakePage(response: unknown = playerResponse()) {
  const app = document.createElement('ytmusic-app');
  const bar = document.createElement('ytmusic-player-bar');
  const next = document.createElement('button');
  next.className = 'next-button ytmusic-player-bar';
  bar.append(next);
  const player = document.createElement('div');
  player.id = 'movie_player';
  const video = document.createElement('video');
  const calls: string[] = [];
  const record =
    (name: string) =>
    (...args: unknown[]): void => {
      calls.push([name, ...args.map(String)].join(' '));
    };
  let muted = false;
  const api = {
    playVideo: record('playVideo'),
    pauseVideo: record('pauseVideo'),
    nextVideo: record('nextVideo'),
    previousVideo: record('previousVideo'),
    seekTo: record('seekTo'),
    getCurrentTime: () => 100,
    setVolume: record('setVolume'),
    getVolume: () => 70,
    isMuted: () => muted,
    mute: () => {
      muted = true;
      record('mute')();
    },
    unMute: () => {
      muted = false;
      record('unMute')();
    },
    getPlayerResponse: () => response,
  };
  Object.assign(player, api);
  next.addEventListener('click', () => {
    record('click next')();
  });

  const state = { queue: { repeatMode: 'NONE', shuffleEnabled: false } };
  const listeners: (() => void)[] = [];
  const store = {
    getState: () => state,
    subscribe: (listener: () => void) => listeners.push(listener),
  };
  const queue = document.createElement('div');
  queue.id = 'queue';
  Object.assign(queue, { queue: { store: { store } } });
  app.append(bar, player, video, queue);

  return {
    app,
    player,
    video,
    calls,
    state,
    changed: () => {
      for (const listener of listeners) listener();
    },
  };
}

function playerResponse(status = 'OK') {
  return {
    playabilityStatus: { status },
    videoDetails: {
      videoId: 'abc',
      title: 'Обійми',
      author: 'Океан Ельзи',
      lengthSeconds: '240',
      musicVideoType: 'MUSIC_VIDEO_TYPE_ATV',
      thumbnail: {
        thumbnails: [{ url: 'https://i.ytimg.com/small' }, { url: 'https://i.ytimg.com/big' }],
      },
    },
    microformat: {
      microformatDataRenderer: {
        urlCanonical: 'https://music.youtube.com/watch?v=abc&list=PL1',
        pageOwnerDetails: { name: 'Channel' },
      },
    },
  };
}

function attached(page: { readonly app: HTMLElement }): { reports: Report[]; bridge: Bridge } {
  const reports: Report[] = [];
  const bridge = startBridge((report) => reports.push(report));
  document.body.append(page.app);
  // One turn finds the player, the next its queue.
  vi.advanceTimersByTime(500);
  return { reports, bridge };
}

function only(reports: readonly Report[], type: Report['type']): Report[] {
  return reports.filter((report) => report.type === type);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('the script in the player page', () => {
  it('says it is ready and what is loaded, once the player is there', () => {
    const page = fakePage();
    const reports: Report[] = [];
    startBridge((report) => reports.push(report));
    vi.advanceTimersByTime(1000);
    expect(reports).toEqual([]);

    document.body.append(page.app);
    vi.advanceTimersByTime(1000);
    expect(reports[0]).toEqual({ type: 'ready' });
    expect(only(reports, 'song')).toEqual([
      {
        type: 'song',
        videoId: 'abc',
        playlistId: 'PL1',
        title: 'Обійми',
        author: 'Океан Ельзи',
        seconds: 240,
        artwork: 'https://i.ytimg.com/big',
        videoType: 'MUSIC_VIDEO_TYPE_ATV',
        owner: 'Channel',
      },
    ]);
    expect(only(reports, 'volume')).toEqual([{ type: 'volume', volume: 70, muted: false }]);
    expect(only(reports, 'repeat')).toEqual([{ type: 'repeat', mode: 'off' }]);
    expect(only(reports, 'shuffle')).toEqual([{ type: 'shuffle', on: false }]);
  });

  it('reports the sound starting, the clock and waiting', () => {
    const page = fakePage();
    const { reports } = attached(page);
    reports.length = 0;
    // The video's own clock runs on across tracks played without a gap; the player's does not.
    page.video.currentTime = 312;
    for (const name of ['play', 'timeupdate', 'waiting', 'playing']) {
      page.video.dispatchEvent(new Event(name));
    }
    expect(reports).toEqual([
      { type: 'playback', paused: false, time: 100 },
      { type: 'time', time: 100 },
      { type: 'buffering', on: true },
      { type: 'buffering', on: false },
    ]);
  });

  it('tells of a track that started without a gap before it tells its time', () => {
    const response = playerResponse();
    const page = fakePage(response);
    const { reports } = attached(page);
    reports.length = 0;
    response.videoDetails.videoId = 'def';
    page.video.dispatchEvent(new Event('timeupdate'));
    page.video.dispatchEvent(new Event('timeupdate'));
    expect(reports.map((report) => report.type)).toEqual(['song', 'time', 'time']);
    expect(reports[0]).toMatchObject({ videoId: 'def' });
  });

  it('tells a changed repeat mode and shuffle once', () => {
    const page = fakePage();
    const { reports } = attached(page);
    reports.length = 0;
    page.state.queue.repeatMode = 'ONE';
    page.state.queue.shuffleEnabled = true;
    page.changed();
    page.changed();
    vi.advanceTimersByTime(100);
    expect(reports).toEqual([
      { type: 'repeat', mode: 'one' },
      { type: 'shuffle', on: true },
    ]);
  });

  it('keeps quiet about the track during an advertisement', async () => {
    const page = fakePage();
    const { reports } = attached(page);
    reports.length = 0;
    page.player.classList.add('ad-showing');
    await vi.advanceTimersByTimeAsync(0);
    page.player.dispatchEvent(new Event('videodatachange'));
    expect(reports).toEqual([{ type: 'ad', on: true }]);
    page.player.classList.remove('ad-showing');
    await vi.advanceTimersByTimeAsync(0);
    expect(reports.map((report) => report.type)).toEqual(['ad', 'ad', 'song']);
  });

  it('reports a track the site refuses, not as a song', () => {
    const { reports } = attached(fakePage(playerResponse('UNPLAYABLE')));
    expect(only(reports, 'unavailable')).toEqual([{ type: 'unavailable', videoId: 'abc' }]);
    expect(only(reports, 'song')).toEqual([]);
  });

  it('carries out operations and says when it cannot', () => {
    const page = fakePage();
    const { bridge } = attached(page);
    for (const [operation, value] of [
      ['play', null],
      ['pause', null],
      ['next', null],
      ['previous', null],
      ['seekTo', 5],
      ['seekBy', -10],
      ['setVolume', 40],
      ['toggleMute', null],
      ['unmute', null],
    ] as const) {
      expect(bridge.run(operation, value), operation).toBe(true);
    }
    expect(page.calls).toEqual([
      'playVideo',
      'pauseVideo',
      'click next',
      'previousVideo',
      'seekTo 5',
      'seekTo 90',
      'setVolume 40',
      'mute',
      'unMute',
    ]);
    expect(bridge.run('eval', null)).toBe(false);
    expect(bridge.run('seekTo', null)).toBe(false);
    expect(bridge.run('toggleShuffle', null)).toBe(false);
  });

  it('survives a page method that throws', () => {
    const page = fakePage();
    const { bridge } = attached(page);
    Object.assign(page.player, {
      playVideo: () => {
        throw new Error('page');
      },
    });
    expect(bridge.run('play', null)).toBe(false);
  });

  /** A queue of rows like the site's, which records what it is told to do. */
  function withQueue(page: ReturnType<typeof fakePage>, ids: readonly string[], current: number) {
    const actions: unknown[] = [];
    const items = ids.map((videoId, index) => ({
      playlistPanelVideoRenderer: {
        videoId,
        selected: index === current,
        title: { runs: [{ text: videoId }] },
        longBylineText: {
          runs: [
            { text: 'Гурт', navigationEndpoint: { browseEndpoint: { browseId: 'UC1' } } },
            { text: ' • ' },
          ],
        },
      },
    }));
    Object.assign(page.state.queue, {
      items,
      queueContextParams: 'context',
      nextQueueItemId: 7,
    });
    const element = page.app.querySelector('#queue');
    Object.assign(element ?? {}, { dispatch: (action: unknown) => actions.push(action) });
    return actions;
  }

  it('sends the names under a row that lead to a page', () => {
    const page = fakePage();
    withQueue(page, ['a'], 0);
    const { reports } = attached(page);
    expect(only(reports, 'queue')).toMatchObject([
      { rows: [{ videoId: 'a', links: [{ name: 'Гурт', browseId: 'UC1' }] }] },
    ]);
  });

  it('takes a row out and moves one up, but never the playing one', () => {
    const page = fakePage();
    const actions = withQueue(page, ['a', 'b', 'c', 'd'], 1);
    const { reports, bridge } = attached(page);
    expect(bridge.run('remove', 1, 'b')).toBe(false);
    expect(bridge.run('remove', 2, 'x')).toBe(false);
    expect(bridge.run('remove', 2, 'c')).toBe(true);
    expect(bridge.run('playNext', 3, 'd')).toBe(true);
    // From above the playing row, which moves up as the row leaves.
    expect(bridge.run('playNext', 0, 'a')).toBe(true);
    // Already next: nothing to do.
    expect(bridge.run('playNext', 2, 'c')).toBe(true);
    expect(bridge.run('playNext', 1, 'b')).toBe(false);
    expect(actions).toEqual([
      { type: 'REMOVE_ITEM', payload: 2 },
      { type: 'MOVE_ITEM', payload: { fromIndex: 3, toIndex: 2 } },
      { type: 'MOVE_ITEM', payload: { fromIndex: 0, toIndex: 1 } },
    ]);
    expect(only(reports, 'removed')).toEqual([{ type: 'removed' }]);
  });

  it('moves a row to another place, but not the playing one', () => {
    const page = fakePage();
    const actions = withQueue(page, ['a', 'b', 'c', 'd'], 1);
    const { reports, bridge } = attached(page);
    expect(bridge.run('move', 1, 'b', 3)).toBe(false);
    expect(bridge.run('move', 2, 'x', 0)).toBe(false);
    expect(bridge.run('move', 2, 'c', 4)).toBe(false);
    expect(bridge.run('move', 2, 'c', 2)).toBe(false);
    expect(bridge.run('move', 3, 'd', 0)).toBe(true);
    expect(actions).toEqual([{ type: 'MOVE_ITEM', payload: { fromIndex: 3, toIndex: 0 } }]);
    expect(only(reports, 'moved')).toEqual([{ type: 'moved' }]);
  });

  it('adds tracks as rows the site makes for them', async () => {
    const page = fakePage();
    const actions = withQueue(page, ['a', 'b'], 0);
    const asked: unknown[] = [];
    Object.assign(page.app, {
      networkManager: {
        fetch: (path: string, body: unknown) => {
          asked.push([path, body]);
          return Promise.resolve({ queueDatas: [{ content: { row: 'x' } }] });
        },
      },
    });
    const { reports, bridge } = attached(page);
    bridge.add(['x'], true, 1);
    await vi.advanceTimersByTimeAsync(0);
    bridge.add(['x'], false, 3);
    await vi.advanceTimersByTimeAsync(0);
    expect(asked[0]).toEqual([
      '/music/get_queue',
      {
        queueContextParams: 'context',
        queueInsertPosition: 'INSERT_AFTER_CURRENT_VIDEO',
        videoIds: ['x'],
      },
    ]);
    const added = (index: number) => ({
      type: 'ADD_ITEMS',
      payload: {
        nextQueueItemId: 7,
        index,
        items: [{ row: 'x' }],
        shuffleEnabled: false,
        shouldAssignIds: true,
      },
    });
    expect(actions).toEqual([added(1), added(2)]);
    expect(only(reports, 'added')).toEqual([
      { type: 'added', next: true, added: 1, total: 1 },
      { type: 'added', next: false, added: 1, total: 3 },
    ]);
  });

  it('says that nothing was added when the site does not answer', async () => {
    const page = fakePage();
    withQueue(page, ['a'], 0);
    Object.assign(page.app, {
      networkManager: { fetch: () => Promise.reject(new Error('offline')) },
    });
    const { reports, bridge } = attached(page);
    bridge.add(['x'], false, 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(only(reports, 'added')).toEqual([{ type: 'added', next: false, added: 0, total: 1 }]);
  });
});
