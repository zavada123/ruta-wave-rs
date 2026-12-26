import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';

import { App } from './App';
import type { AppInfo, Session, SignInReply } from './bindings';

interface Replies {
  readonly session?: Session;
  readonly signIn?: SignInReply;
  readonly signOut?: Session;
}

/** Answers the app's commands and records which ones were called. */
function mockApp(replies: Replies = {}): string[] {
  const called: string[] = [];
  mockIPC((command) => {
    called.push(command);
    switch (command) {
      case 'app_info':
        return { name: 'RutaWave', version: '1.2.3' } satisfies AppInfo;
      case 'session_status':
        return replies.session ?? ({ kind: 'signedOut' } satisfies Session);
      case 'sign_in':
        return replies.signIn ?? ({ kind: 'signedIn' } satisfies SignInReply);
      case 'sign_out':
        return replies.signOut ?? ({ kind: 'signedOut' } satisfies Session);
      default:
        throw new Error(`unexpected command ${command}`);
    }
  });
  return called;
}

afterEach(() => {
  cleanup();
  clearMocks();
});

test('shows the version the app reports', async () => {
  mockApp();
  render(<App />);
  expect(await screen.findByText('Версія 1.2.3')).toBeDefined();
});

test('signs in and out again', async () => {
  const called = mockApp();
  render(<App />);

  fireEvent.click(await screen.findByRole('button', { name: 'Увійти через Google' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Вийти' }));

  expect(await screen.findByText('Ви не увійшли.')).toBeDefined();
  expect(called).toContain('sign_in');
  expect(called).toContain('sign_out');
});

test('starts signed in when a session is stored', async () => {
  mockApp({ session: { kind: 'signedIn' } });
  render(<App />);
  expect(await screen.findByRole('button', { name: 'Вийти' })).toBeDefined();
});

test('says why Google refused', async () => {
  mockApp({ signIn: { kind: 'rejected' } });
  render(<App />);

  fireEvent.click(await screen.findByRole('button', { name: 'Увійти через Google' }));

  expect((await screen.findByRole('alert')).textContent).toContain('Google відхилив вхід');
});

test('stays signed in when signing out fails', async () => {
  mockApp({ session: { kind: 'signedIn' }, signOut: { kind: 'failed', message: 'busy' } });
  render(<App />);

  fireEvent.click(await screen.findByRole('button', { name: 'Вийти' }));

  expect((await screen.findByRole('alert')).textContent).toBe('busy');
  expect(screen.getByRole('button', { name: 'Вийти' })).toBeDefined();
});

test('says so when the app does not answer', async () => {
  mockIPC(() => {
    throw new Error('refused');
  });
  render(<App />);
  expect(await screen.findAllByText(/не може зв’язатися/)).toHaveLength(2);
});
