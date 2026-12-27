import { Channel } from '@tauri-apps/api/core';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';

import type { Settings } from '../bindings';
import { defaultSettings, SettingsStore } from './store';

afterEach(() => {
  clearMocks();
});

/** The Rust side: a way to tell the settings, and to answer each change when it suits. */
function mockSettings() {
  let updates: Channel<Settings> | undefined;
  const answers: ((kept: boolean) => void)[] = [];
  mockIPC((command, args) => {
    if (command === 'settings_subscribe' && typeof args === 'object' && 'settings' in args) {
      const channel = args['settings'];
      if (channel instanceof Channel) updates = channel;
    }
    if (command !== 'settings_set') return undefined;
    return new Promise<boolean>((resolve) => {
      answers.push(resolve);
    });
  });
  const store = new SettingsStore();
  void store.connect();
  return {
    store,
    tell: (changed: Partial<Settings>) => {
      updates?.onmessage({ ...defaultSettings, ...changed });
    },
    answer: (change: number) => {
      answers[change]?.(true);
    },
  };
}

test('word of an earlier change does not undo a later one', async () => {
  const { store, tell, answer } = mockSettings();
  tell({});

  const first = store.change({ openAtLogin: true });
  const second = store.change({ openAtLogin: false });
  tell({ openAtLogin: true });
  expect(store.snapshot().openAtLogin).toBe(false);

  answer(0);
  await first;
  tell({ openAtLogin: false });
  answer(1);
  await second;
  expect(store.snapshot().openAtLogin).toBe(false);
});

test('what the app made of a change counts once it is through', async () => {
  const { store, tell, answer } = mockSettings();
  tell({});

  const change = store.change({ openAtLogin: true });
  tell({ openAtLogin: false });
  answer(0);
  await change;

  expect(store.snapshot().openAtLogin).toBe(false);
});
