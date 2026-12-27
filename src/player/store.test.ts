import { Channel } from '@tauri-apps/api/core';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Item, PlayReply, View } from '../bindings';
import { formatTime, playRequestOf } from './items';
import { PlayerStore, START_LIMIT } from './store';

const song: Item = {
  target: { kind: 'song', videoId: 'abc', video: false },
  title: 'Обійми',
  artists: [{ name: 'Океан Ельзи', page: { browseId: 'UC1' } }],
  explicit: false,
  available: true,
};

const idle: View = {
  paused: true,
  elapsedMs: 0,
  volume: 100,
  muted: false,
  repeat: 'off',
  shuffle: false,
  ad: false,
  buffering: false,
  held: false,
};

/** The Rust side: what was called, and a way to send it the player's state. */
function mockPlayer(reply: PlayReply = { kind: 'starting' }) {
  const called: string[] = [];
  let updates: Channel<View> | undefined;
  mockIPC((command, args) => {
    called.push(command === 'player_command' ? JSON.stringify(args) : command);
    if (command === 'player_subscribe' && typeof args === 'object' && 'updates' in args) {
      const channel = args['updates'];
      if (channel instanceof Channel) updates = channel;
    }
    return command === 'player_play' ? reply : undefined;
  });
  const store = new PlayerStore();
  store.connect();
  return {
    store,
    called,
    send: (view: View) => {
      updates?.onmessage(view);
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  clearMocks();
});

test('shows what was chosen until the player has it, and takes one click', async () => {
  const { store, called, send } = mockPlayer();
  send(idle);
  store.play(song);
  store.play(song);
  await vi.advanceTimersByTimeAsync(0);
  expect(called.filter((command) => command === 'player_play')).toHaveLength(1);
  expect(store.snapshot().pending).toMatchObject({ title: 'Обійми', subtitle: 'Океан Ельзи' });

  // The clock of the old track does not end the wait.
  send({ ...idle, elapsedMs: 1000 });
  expect(store.snapshot().pending).not.toBeNull();
  send({ ...idle, starting: 'abc' });
  send(idle);
  expect(store.snapshot().pending).toBeNull();
});

test('gives up a start that takes too long, but not during an advertisement', async () => {
  const { store, called, send } = mockPlayer();
  send(idle);
  store.play(song);
  send({ ...idle, starting: 'abc', ad: true });
  await vi.advanceTimersByTimeAsync(START_LIMIT);
  expect(store.snapshot().pending).not.toBeNull();

  send({ ...idle, starting: 'abc' });
  await vi.advanceTimersByTimeAsync(START_LIMIT);
  expect(store.snapshot().pending).toBeNull();
  expect(store.notices.snapshot()?.text).toBe('Відтворення не почалося. Спробуйте ще раз');
  expect(called).toContain('{"command":{"kind":"pause"}}');
});

test('says why a track did not play, then lets the notice go', async () => {
  const { store, send } = mockPlayer({ kind: 'failed', reason: 'network' });
  send(idle);
  store.play(song);
  await vi.advanceTimersByTimeAsync(0);
  expect(store.snapshot().pending).toBeNull();
  expect(store.notices.snapshot()?.text).toBe('Не вдалося підключитися до YouTube Music');
  await vi.advanceTimersByTimeAsync(3000);
  expect(store.notices.snapshot()).toBeNull();

  send({ ...idle, problem: { number: 1, kind: 'unavailable' } });
  expect(store.notices.snapshot()?.text).toBe('Цей трек недоступний');
});

test('knows what each item plays and writes times', () => {
  const list: Item = {
    ...song,
    target: { kind: 'playlist', page: { browseId: 'VLPL1' }, playlistId: 'PL1' },
  };
  expect(playRequestOf(list)).toEqual({ kind: 'list', playlistId: 'PL1', params: null });
  expect(playRequestOf({ ...song, target: { kind: 'artist', page: { browseId: 'UC1' } } })).toBe(
    null,
  );
  expect([formatTime(0), formatTime(245_900), formatTime(3_723_000)]).toEqual([
    '0:00',
    '4:05',
    '1:02:03',
  ]);
});
