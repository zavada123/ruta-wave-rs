import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';

import { App } from './App';
import type { AppInfo } from './bindings';

afterEach(() => {
  cleanup();
  clearMocks();
});

test('shows the version the app reports', async () => {
  const commandsCalled: string[] = [];
  mockIPC((command) => {
    commandsCalled.push(command);
    return { name: 'RutaWave', version: '1.2.3' } satisfies AppInfo;
  });

  render(<App />);

  expect(await screen.findByText('Версія 1.2.3')).toBeDefined();
  expect(commandsCalled).toContain('app_info');
});

test('says so when the app does not answer', async () => {
  mockIPC(() => {
    throw new Error('refused');
  });

  render(<App />);

  expect(await screen.findByText(/не може зв’язатися/)).toBeDefined();
});
