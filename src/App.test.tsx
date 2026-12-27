import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';

import { App } from './App';
import type {
  Page,
  PageReply,
  PlaylistsReply,
  SearchPage,
  SearchReply,
  Session,
  SignInReply,
} from './bindings';

const emptyPage: Page = { chips: [], shelves: [], countries: [] };
const explore: Page = {
  ...emptyPage,
  shelves: [
    {
      layout: 'cards',
      items: [
        {
          target: { kind: 'link', page: { browseId: 'FEmusic_charts' } },
          title: 'Чарти',
          artists: [],
          explicit: false,
          available: true,
        },
      ],
    },
  ],
};
const nothingFound: SearchPage = { filters: [], results: { kind: 'grouped', sections: [] } };

interface Replies {
  readonly session?: Session;
  readonly signIn?: SignInReply;
  readonly signOut?: Session;
}

/** Answers the app's commands and records which ones were called. */
function mockApp(replies: Replies = {}): string[] {
  const called: string[] = [];
  mockWindows('main');
  mockIPC((command, args) => {
    called.push(command);
    switch (command) {
      case 'session_status':
        return replies.session ?? ({ kind: 'signedOut' } satisfies Session);
      case 'sign_in':
        return replies.signIn ?? ({ kind: 'signedIn' } satisfies SignInReply);
      case 'sign_out':
        return replies.signOut ?? ({ kind: 'signedOut' } satisfies Session);
      case 'browse':
        return {
          kind: 'loaded',
          page: JSON.stringify(args).includes('FEmusic_explore') ? explore : emptyPage,
        } satisfies PageReply;
      case 'search':
        return { kind: 'loaded', page: nothingFound } satisfies SearchReply;
      case 'player_subscribe':
      case 'settings_subscribe':
      case 'links_subscribe':
      case 'closing_subscribe':
      case 'expiry_subscribe':
      case 'player_network':
        return undefined;
      case 'plugin:window|is_maximized':
        return false;
      case 'sidebar_playlists':
        return { kind: 'loaded', playlists: [] } satisfies PlaylistsReply;
      default:
        throw new Error(`unexpected command ${command}`);
    }
  });
  return called;
}

/** The sign-in button in the top bar, as opposed to the offers inside the pages. */
function topSignIn(): HTMLElement {
  return within(screen.getByRole('banner')).getByRole('button', { name: 'Увійти' });
}

async function ready(): Promise<void> {
  await screen.findByRole('navigation', { name: 'Розділи' });
  await within(screen.getByRole('banner')).findByRole('button', { name: /Увійти|Обліковий/ });
}

afterEach(() => {
  cleanup();
  clearMocks();
  window.localStorage.clear();
});

test('starts as a guest, without asking to sign in', async () => {
  const called = mockApp();
  render(<App />);
  await ready();

  expect(screen.getByRole('button', { name: 'Головна' }).getAttribute('aria-current')).toBe('page');
  expect(called).not.toContain('sign_in');
});

test('signs in and out again from the top bar', async () => {
  const called = mockApp();
  render(<App />);
  await ready();

  fireEvent.click(topSignIn());
  fireEvent.click(await screen.findByRole('button', { name: 'Вийти з облікового запису' }));

  await screen.findByText(
    'Увійдіть, щоб створювати й зберігати плейлисти та бачити свою бібліотеку.',
  );
  expect(called).toContain('sign_out');
});

test('offers a guest to sign in on the library page', async () => {
  mockApp();
  render(<App />);
  await ready();

  fireEvent.click(screen.getByRole('button', { name: 'Бібліотека' }));

  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
    'Насолоджуйтеся улюбленою музикою',
  );
});

test('opens pages and goes back and forward', async () => {
  mockApp();
  render(<App />);
  await ready();
  const heading = (): string | null => screen.getByRole('heading', { level: 1 }).textContent;

  fireEvent.click(screen.getByRole('button', { name: 'Огляд' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Чарти' }));
  expect(heading()).toBe('Чарти');

  fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
  expect(heading()).toBe('Огляд');

  fireEvent.click(screen.getByRole('button', { name: 'Вперед' }));
  expect(heading()).toBe('Чарти');

  fireEvent.keyDown(window, { code: 'Digit1', ctrlKey: true });
  expect(heading()).toBe('Головна');
});

test('searches for what was typed', async () => {
  mockApp();
  render(<App />);
  await ready();

  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '  Океан Ельзи ' } });
  fireEvent.submit(screen.getByRole('search'));

  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Пошук: Океан Ельзи');
});

test('says why Google refused and lets the person close that', async () => {
  mockApp({ signIn: { kind: 'rejected' } });
  render(<App />);
  await ready();

  fireEvent.click(topSignIn());
  expect((await screen.findByRole('alert')).textContent).toContain('Google відхилив вхід');

  fireEvent.click(screen.getByRole('button', { name: 'Закрити' }));
  expect(screen.queryByRole('alert')).toBeNull();
});

test('stays signed in when signing out fails', async () => {
  mockApp({ session: { kind: 'signedIn' }, signOut: { kind: 'failed', message: 'busy' } });
  render(<App />);
  await ready();

  fireEvent.click(screen.getByRole('button', { name: 'Вийти з облікового запису' }));

  expect((await screen.findByRole('alert')).textContent).toBe('busy');
  expect(screen.getByRole('button', { name: 'Обліковий запис' })).toBeDefined();
});

test('says so when the app does not answer', async () => {
  mockWindows('main');
  mockIPC(() => {
    throw new Error('refused');
  });
  render(<App />);
  expect((await screen.findByRole('alert')).textContent).toContain('не може зв’язатися');
});
