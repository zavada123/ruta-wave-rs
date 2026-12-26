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
    page.video.currentTime = 12;
    for (const name of ['play', 'timeupdate', 'waiting', 'playing']) {
      page.video.dispatchEvent(new Event(name));
    }
    expect(reports).toEqual([
      { type: 'playback', paused: false, time: 12 },
      { type: 'time', time: 12 },
      { type: 'buffering', on: true },
      { type: 'buffering', on: false },
    ]);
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
});
