import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test as base, type Locator, type Page } from '@playwright/test';

import type {
  Entity,
  Failure,
  ListPart,
  Page as Catalogue,
  PlayReply,
  SearchPage,
  Session,
  SignInReply,
  View,
} from '../../src/bindings';

declare global {
  interface Window {
    readonly appCommand: (command: string, args: unknown) => Promise<unknown>;
    /** Sends the interface the player's state, as the Rust side does. */
    readonly sendPlayerView: (view: unknown) => void;
  }
}

/** Parsed by the Rust code from answers of the site; see `crates/rw-innertube`. */
function fixture(name: string): unknown {
  return JSON.parse(readFileSync(path.resolve('e2e/fixtures', `${name}.json`), 'utf8'));
}

function isPage(value: unknown): value is Catalogue {
  return typeof value === 'object' && value !== null && 'shelves' in value;
}

function isSearch(value: unknown): value is SearchPage {
  return typeof value === 'object' && value !== null && 'results' in value;
}

export function pageFixture(name: string): Catalogue {
  const value = fixture(name);
  if (!isPage(value)) throw new Error(`${name} is not a page`);
  return value;
}

export function searchFixture(name: string): SearchPage {
  const value = fixture(name);
  if (!isSearch(value)) throw new Error(`${name} is not a search`);
  return value;
}

function isEntity(value: unknown): value is Entity {
  return typeof value === 'object' && value !== null && 'kind' in value;
}

function isListPart(value: unknown): value is ListPart {
  return typeof value === 'object' && value !== null && 'items' in value;
}

export function entityFixture(name: string): Entity {
  const value = fixture(name);
  if (!isEntity(value)) throw new Error(`${name} is not a page of its own`);
  return value;
}

export function listFixture(name: string): ListPart {
  const value = fixture(name);
  if (!isListPart(value)) throw new Error(`${name} is not a part of a list`);
  return value;
}

/** The page of its own that matches the identifier's prefix. */
function entityFor(args: string): Entity {
  for (const [prefix, name] of [
    ['"VL', 'playlist'],
    ['"MPSP', 'podcast'],
    ['"MPREb', 'album'],
  ] as const) {
    if (args.includes(prefix)) return entityFixture(name);
  }
  return entityFixture('artist');
}

export interface Call {
  readonly command: string;
  /** The arguments as JSON, `{}` when there were none. */
  readonly args: string;
}

interface Options {
  readonly session?: Session;
  readonly signIn?: SignInReply;
  readonly signOut?: Session;
  /** Holds the sign-in answer back, as a person at the Google window would. */
  readonly signInGate?: Promise<void>;
  /** Fails this many page requests before answering. */
  readonly failures?: { count: number; readonly reason: Failure };
  readonly play?: PlayReply;
  /** Fails every album, artist, playlist or show page. */
  readonly entityFailure?: Failure;
  /** The page for a browse request, in place of the fixtures. */
  readonly browse?: (args: string) => Catalogue | null;
}

function browseFixture(args: string): Catalogue {
  for (const [browseId, name] of [
    ['FEmusic_home', 'home'],
    ['FEmusic_explore', 'explore'],
    ['FEmusic_charts', 'charts'],
    ['FEmusic_new_releases', 'new-releases'],
    ['FEmusic_moods_and_genres', 'moods'],
  ] as const) {
    if (args.includes(`"${browseId}"`)) return pageFixture(name);
  }
  return pageFixture('new-releases');
}

function searchReply(args: string): SearchPage {
  if (args.includes('nothing')) return searchFixture('search-empty');
  if (args.includes('radiohed')) return searchFixture('search-corrected');
  return searchFixture(args.includes('"filter":null') ? 'search' : 'search-songs');
}

/** A picture for every cover, so that no test depends on Google. */
const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkaPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** Plays the Rust side: answers the app's commands and records which ones were called. */
export async function mockApp(page: Page, options: Options = {}): Promise<Call[]> {
  const called: Call[] = [];
  await page.route(
    /https:\/\/([^/]*(googleusercontent|ggpht|ytimg|gstatic)\.com\/|music\.youtube\.com\/image\/)/,
    (route) => route.fulfill({ body: pixel, contentType: 'image/png' }),
  );
  await page.exposeFunction(
    'appCommand',
    async (command: string, given: unknown): Promise<unknown> => {
      const args = JSON.stringify(given ?? {});
      called.push({ command, args });
      switch (command) {
        case 'session_status':
          return options.session ?? ({ kind: 'signedOut' } satisfies Session);
        case 'sign_in':
          await options.signInGate;
          return options.signIn ?? ({ kind: 'signedIn' } satisfies SignInReply);
        case 'sign_out':
          return options.signOut ?? ({ kind: 'signedOut' } satisfies Session);
        case 'player_subscribe':
        case 'player_command':
          return null;
        case 'player_play':
          return options.play ?? ({ kind: 'starting' } satisfies PlayReply);
        case 'browse':
          if (options.failures !== undefined && options.failures.count > 0) {
            options.failures.count -= 1;
            return { kind: 'failed', reason: options.failures.reason };
          }
          return { kind: 'loaded', page: options.browse?.(args) ?? browseFixture(args) };
        case 'entity':
          return options.entityFailure === undefined
            ? { kind: 'loaded', entity: entityFor(args) }
            : { kind: 'failed', reason: options.entityFailure };
        case 'list_more':
          return {
            kind: 'loaded',
            part: listFixture(args.includes('"episodes"') ? 'podcast-more' : 'playlist-more'),
          };
        case 'browse_more': {
          const more = pageFixture('home-continuation');
          return { kind: 'loaded', page: { ...more, continuation: null } };
        }
        case 'search':
          return { kind: 'loaded', page: searchReply(args) };
        case 'search_more': {
          const more = searchFixture('search-songs-more');
          return {
            kind: 'loaded',
            page: { ...more, results: { ...more.results, continuation: null } },
          };
        }
        default:
          throw new Error(`unexpected command ${command}`);
      }
    },
  );
  await page.addInitScript(() => {
    // Enough of Tauri's channels for the player's state: numbered callbacks, numbered messages.
    const callbacks = new Map<number, (message: unknown) => void>();
    let channel = 0;
    let sent = 0;
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      value: {
        transformCallback: (callback: (message: unknown) => void) => {
          callbacks.set(callbacks.size + 1, callback);
          return callbacks.size;
        },
        unregisterCallback: (id: number) => callbacks.delete(id),
        invoke: async (command: string, args: unknown) => {
          // As Tauri does: a channel goes over as its name.
          const plain: unknown = JSON.parse(JSON.stringify(args ?? {}));
          if (command === 'player_subscribe') {
            const name = /__CHANNEL__:(\d+)/.exec(JSON.stringify(plain));
            channel = Number(name?.[1]);
          }
          return window.appCommand(command, plain);
        },
      },
    });
    Object.defineProperty(window, 'sendPlayerView', {
      value: (view: unknown) => {
        callbacks.get(channel)?.({ message: view, index: sent });
        sent += 1;
      },
    });
  });
  return called;
}

export async function sendView(page: Page, view: View): Promise<void> {
  await page.evaluate((sent) => {
    window.sendPlayerView(sent);
  }, view);
}

/** How often a command was called. */
export function count(called: readonly Call[], command: string): number {
  return called.filter((call) => call.command === command).length;
}

/** Every test fails on a script error or anything the content security policy blocks. */
export const test = base.extend<{ cleanConsole: undefined }>({
  cleanConsole: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await use(undefined);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

/** The sign-in button in the top bar, as opposed to the offers inside the pages. */
export function topSignIn(page: Page): Locator {
  return page.getByRole('banner').getByRole('button', { name: /^(Увійти|Вхід…)$/ });
}

export { expect };
