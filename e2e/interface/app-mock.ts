import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, test as base, type Locator, type Page } from '@playwright/test';

import type {
  AccountMenu,
  AddReply,
  CreateReply,
  Entity,
  Failure,
  HistoryDay,
  Item,
  LibraryPage,
  ListPart,
  Lyrics,
  MusicLink,
  UpdateInfo,
  Page as Catalogue,
  PlayReply,
  PodcastSection,
  Queue,
  Related,
  SearchPage,
  Session,
  Settings,
  SignInReply,
  Subscription,
  Suggestions,
  Tint,
  TrackDetails,
  View,
} from '../../src/bindings';

declare global {
  interface Window {
    readonly appCommand: (command: string, args: unknown) => Promise<unknown>;
    readonly sendSettings: (settings: unknown) => void;
    playerAsked?: boolean;
    linksAsked?: boolean;
    closingAsked?: boolean;
    expiryAsked?: boolean;
    /** Tells the interface that the sign-in is no longer accepted. */
    readonly sendExpiry: () => void;
    /** Tells the interface that the app is quitting, as the Rust side does. */
    readonly sendClosing: () => void;
    /** Passes the interface a link, as the Rust side does. */
    readonly sendLink: (link: unknown) => void;
    /** Sends the interface the player's state and queue, as the Rust side does. */
    readonly sendPlayerView: (view: unknown) => void;
    readonly sendPlayerQueue: (queue: unknown) => void;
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

function isDetails(value: unknown): value is TrackDetails {
  return typeof value === 'object' && value !== null && 'chips' in value;
}

function isLyrics(value: unknown): value is Lyrics {
  return typeof value === 'object' && value !== null && 'timed' in value;
}

function isRelated(value: unknown): value is Related {
  return typeof value === 'object' && value !== null && 'about' in value;
}

function isSuggestions(value: unknown): value is Suggestions {
  return typeof value === 'object' && value !== null && 'queries' in value;
}

export function suggestionsFixture(name: 'suggestions' | 'suggestions-history'): Suggestions {
  const value = fixture(name);
  if (!isSuggestions(value)) throw new Error(`${name} is not an offer`);
  return value;
}

export function detailsFixture(): TrackDetails {
  const value = fixture('track-details');
  if (!isDetails(value)) throw new Error('track-details is not about a track');
  return value;
}

export function lyricsFixture(): Lyrics {
  const value = fixture('lyrics');
  if (!isLyrics(value)) throw new Error('lyrics is not words');
  return value;
}

export function relatedFixture(): Related {
  const value = fixture('related');
  if (!isRelated(value)) throw new Error('related is not related music');
  return value;
}

function isLibrary(value: unknown): value is LibraryPage {
  return typeof value === 'object' && value !== null && 'sorts' in value;
}

export function libraryFixture(name: 'playlists' | 'songs' | 'albums' | 'artists'): LibraryPage {
  const value = fixture(`library-${name}`);
  if (!isLibrary(value)) throw new Error(`${name} is not a part of the library`);
  return value;
}

export function sidebarFixture(): Item[] {
  const value = fixture('sidebar');
  const listed = (items: unknown): items is Item[] => Array.isArray(items);
  if (!listed(value)) throw new Error('sidebar is not a list');
  return value;
}

export function historyFixture(): HistoryDay[] {
  const value = fixture('history');
  const listed = (days: unknown): days is HistoryDay[] => Array.isArray(days);
  if (!listed(value)) throw new Error('history is not a list of days');
  return value;
}

/** A part of the library; an asked-for order comes back as the same rows the other way round. */
function libraryReply(args: string): LibraryPage {
  const name = (['songs', 'albums', 'artists', 'playlists'] as const).find((section) =>
    args.includes(`"section":"${section}"`),
  );
  // Subscriptions are artists too.
  const page = libraryFixture(name ?? 'artists');
  return args.includes('"sort":null') ? page : { ...page, items: page.items.toReversed() };
}

/** A part of the podcasts page, or the next rows of the channels, which alone have more. */
function podcastReply(command: string, args: string, options: Options): unknown {
  const sections = ['shows', 'episodes', 'channels'] as const;
  const section =
    sections.find((name) => args.includes(`"section":"${name}"`)) ?? ('shows' as const);
  const failure = options.podcastFailures?.indexOf(section) ?? -1;
  if (failure >= 0) {
    options.podcastFailures?.splice(failure, 1);
    return { kind: 'failed', reason: 'network' };
  }
  if (options.emptyPodcasts === true) {
    return { kind: 'loaded', page: { sorts: [], items: [], continuation: null } };
  }
  const more = command === 'podcasts_more' ? '-more' : '';
  return { kind: 'loaded', page: fixture(`podcasts-${section}${more}`) };
}

/** The page of its own that matches the identifier's prefix. */
function entityFor(args: string, own: boolean): Entity {
  for (const [prefix, name] of [
    ['"VLLM"', 'liked-music'],
    ['"VL', own ? 'playlist-own' : 'playlist'],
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
  /** Which of the app's windows the page is; the main one unless said. */
  readonly window?: 'mini';
  /** What the app has kept, over the defaults. */
  readonly settings?: Partial<Settings>;
  /** Whether Windows has the app's notes turned off. */
  readonly notificationsBlocked?: boolean;
  /** What a look for updates finds; `null` is a failed one. */
  readonly updates?: UpdateInfo | null;
  readonly session?: Session;
  /** What the account menu is answered, one answer for each request, the last one kept. */
  readonly account?: AccountMenu[];
  readonly signIn?: SignInReply;
  readonly signOut?: Session;
  /** Holds the sign-in answer back, as a person at the Google window would. */
  readonly signInGate?: Promise<void>;
  /** Fails this many page requests before answering. */
  readonly failures?: { count: number; readonly reason: Failure };
  readonly play?: PlayReply;
  /** Fails every album, artist, playlist or show page. */
  readonly entityFailure?: Failure;
  /** Says this many times that such a page is unavailable, as of one just made. */
  readonly entityLate?: { count: number };
  /** The page for a browse request, in place of the fixtures. */
  readonly browse?: (args: string) => Catalogue | null;
  /** What comes below a playlist. */
  readonly moreShelves?: Catalogue['shelves'];
  /** What surrounds a track, its words and what is like it, in place of the fixtures. */
  readonly details?: TrackDetails;
  readonly lyrics?: Lyrics;
  readonly related?: Related;
  /** Fails this many requests for the library before answering. */
  readonly libraryFailures?: { count: number };
  /** Each part named fails once before it answers. */
  readonly podcastFailures?: PodcastSection[];
  /** Nothing is saved, set aside or subscribed to. */
  readonly emptyPodcasts?: boolean;
  /** Fails this many requests for the side list before answering. */
  readonly sidebarFailures?: { count: number };
  /** Fails the request to take a listen out of the history. */
  readonly removalFailure?: Failure;
  /** Fails the request to add to the queue. */
  readonly enqueueFailure?: Failure;
  /** What adding to a playlist answers, and making one. */
  readonly added?: AddReply;
  readonly created?: CreateReply;
  /** Fails the request to keep something in the library or give it up. */
  readonly saveFailure?: Failure;
  /** Every playlist page is one the account made. */
  readonly ownPlaylist?: boolean;
  /** Fails the request to take a track out of a playlist. */
  readonly trackRemovalFailure?: Failure;
  /** Fails the request to change what a playlist is called. */
  readonly editFailure?: Failure;
  /** Fails the request to delete a playlist. */
  readonly deletionFailure?: Failure;
  /** Says whether the best match of a search, an artist, is followed. */
  readonly topSubscription?: Subscription;
  /** Fails the request to rate a track. */
  readonly rateFailure?: Failure;
  /** Fails the request to forget a past search. */
  readonly forgetFailure?: Failure;
  /** Fails this many requests of the player page's tabs before answering. */
  readonly tabFailures?: { count: number; readonly command: string };
}

/** What a command of the player page's tabs answers. */
function tabReply(command: string, options: Options): unknown {
  if (options.tabFailures?.command === command && options.tabFailures.count > 0) {
    options.tabFailures.count -= 1;
    return { kind: 'failed', reason: 'network' };
  }
  switch (command) {
    case 'track_details':
      return { kind: 'loaded', details: options.details ?? detailsFixture() };
    case 'lyrics':
      return { kind: 'loaded', lyrics: options.lyrics ?? lyricsFixture() };
    default:
      return { kind: 'loaded', related: options.related ?? relatedFixture() };
  }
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

export const signedInUser: AccountMenu = {
  account: {
    name: 'Тестовий користувач',
    handle: '@tester',
    avatar: 'https://yt3.ggpht.com/tester',
  },
  identities: [{ name: 'Тестовий користувач', avatar: 'https://yt3.ggpht.com/tester' }],
};

/** Plays the Rust side: answers the app's commands and records which ones were called. */
const defaultSettings: Settings = {
  language: 'system',
  openingPage: 'lastPage',
  alwaysOnTop: false,
  resumeOnStart: true,
  showDislikeButton: true,
  podcastHostAsArtist: false,
  tray: true,
  trayClickToggles: false,
  hideFromTaskbar: false,
  openAtLogin: false,
  notify: true,
  artworkColors: true,
  karaoke: false,
  checkUpdates: true,
  notifyUpdates: true,
  betaUpdates: false,
  pauseDuringCalls: true,
  resumeAfterCall: true,
  callExceptions: [],
  blocked: [],
  skipDisliked: true,
};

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
        case 'account_menu': {
          const answers = options.account ?? [signedInUser];
          return (answers.length > 1 ? answers.shift() : answers[0]) ?? signedInUser;
        }
        case 'account_switch':
          return true;
        case 'account_info':
          return options.session?.kind === 'signedIn'
            ? { kind: 'loaded', account: signedInUser.account }
            : { kind: 'signedOut' };
        case 'update_info':
          return { version: '0.1.0', checkedAt: null, newer: null };
        case 'check_updates':
          return options.updates === undefined
            ? { version: '0.1.0', checkedAt: 1_800_000_000, newer: null }
            : options.updates;
        case 'open_update':
          return null;
        case 'expiry_subscribe':
        case 'closing_subscribe':
        case 'closing_done':
          return null;
        case 'notifications_blocked':
          return options.notificationsBlocked === true;
        case 'open_notification_settings':
          return null;
        case 'language_changes':
          return args.includes('"en"');
        case 'restart_app':
          return null;
        case 'links_subscribe':
          return null;
        case 'artwork_tint':
          return { base: '#472727', headerTop: '#522d2d' } satisfies Tint;
        case 'player_subscribe':
        case 'player_command':
        case 'player_network':
          return null;
        case 'track_details':
        case 'lyrics':
        case 'related':
          return tabReply(command, options);
        case 'suggestions':
          return {
            kind: 'loaded',
            suggestions: suggestionsFixture(
              args.includes('"input":null') ? 'suggestions-history' : 'suggestions',
            ),
          };
        case 'forget_search':
          return options.forgetFailure === undefined
            ? { kind: 'done' }
            : { kind: 'failed', reason: options.forgetFailure };
        case 'sidebar_playlists':
          if (options.sidebarFailures !== undefined && options.sidebarFailures.count > 0) {
            options.sidebarFailures.count -= 1;
            return { kind: 'failed', reason: 'network' };
          }
          return { kind: 'loaded', playlists: sidebarFixture() };
        case 'library':
          if (options.libraryFailures !== undefined && options.libraryFailures.count > 0) {
            options.libraryFailures.count -= 1;
            return { kind: 'failed', reason: 'network' };
          }
          return { kind: 'loaded', page: libraryReply(args) };
        case 'library_more': {
          const added = libraryFixture('albums').items.slice(0, 1);
          return { kind: 'loaded', page: { sorts: [], items: added, continuation: null } };
        }
        case 'podcasts':
        case 'podcasts_more':
          return podcastReply(command, args, options);
        case 'history':
          return { kind: 'loaded', days: historyFixture() };
        case 'remove_from_history':
          return options.removalFailure === undefined
            ? { kind: 'done' }
            : { kind: 'failed', reason: options.removalFailure };
        case 'rate':
          return options.rateFailure === undefined
            ? { kind: 'done' }
            : { kind: 'failed', reason: options.rateFailure };
        case 'set_saved':
        case 'set_subscribed':
          return options.saveFailure === undefined
            ? { kind: 'done' }
            : { kind: 'failed', reason: options.saveFailure };
        case 'playlist_add':
          return (
            options.added ??
            ({
              kind: 'added',
              rows: [{ videoId: 'added', setVideoId: '56B44F6D10557CC6' }],
            } satisfies AddReply)
          );
        case 'playlist_edit':
          return options.editFailure === undefined
            ? { kind: 'done' }
            : { kind: 'failed', reason: options.editFailure };
        case 'playlist_delete':
          return options.deletionFailure === undefined
            ? { kind: 'done' }
            : { kind: 'failed', reason: options.deletionFailure };
        case 'playlist_move':
          return { kind: 'done' };
        case 'playlist_remove':
          return options.trackRemovalFailure === undefined
            ? { kind: 'done' }
            : { kind: 'failed', reason: options.trackRemovalFailure };
        case 'playlist_create':
          return (
            options.created ?? ({ kind: 'created', playlistId: 'PLnew' } satisfies CreateReply)
          );
        case 'player_enqueue':
          return options.enqueueFailure === undefined
            ? { kind: 'done' }
            : { kind: 'failed', reason: options.enqueueFailure };
        case 'player_play':
          return options.play ?? ({ kind: 'starting' } satisfies PlayReply);
        case 'browse':
          if (options.failures !== undefined && options.failures.count > 0) {
            options.failures.count -= 1;
            return { kind: 'failed', reason: options.failures.reason };
          }
          return { kind: 'loaded', page: options.browse?.(args) ?? browseFixture(args) };
        case 'entity':
          if (options.entityLate !== undefined && options.entityLate.count > 0) {
            options.entityLate.count -= 1;
            return { kind: 'failed', reason: 'unavailable' };
          }
          return options.entityFailure === undefined
            ? { kind: 'loaded', entity: entityFor(args, options.ownPlaylist === true) }
            : { kind: 'failed', reason: options.entityFailure };
        case 'list_more':
          return {
            kind: 'loaded',
            part: listFixture(args.includes('"episodes"') ? 'podcast-more' : 'playlist-more'),
          };
        case 'browse_more': {
          const more = pageFixture('home-continuation');
          const shelves = options.moreShelves ?? more.shelves;
          return { kind: 'loaded', page: { ...more, shelves, continuation: null } };
        }
        case 'search': {
          const page = searchReply(args);
          const { topSubscription = null } = options;
          return { kind: 'loaded', page: topSubscription ? { ...page, topSubscription } : page };
        }
        case 'search_more': {
          const more = searchFixture('search-songs-more');
          return {
            kind: 'loaded',
            page: { ...more, results: { ...more.results, continuation: null } },
          };
        }
        case 'plugin:window|is_maximized':
          return false;
        case 'plugin:window|set_fullscreen':
        case 'plugin:window|minimize':
        case 'plugin:window|toggle_maximize':
        case 'plugin:window|close':
        case 'plugin:window|start_dragging':
          return null;
        case 'settings_subscribe':
          await page.evaluate(
            (settings) => {
              window.sendSettings(settings);
            },
            { ...defaultSettings, ...options.settings },
          );
          return null;
        case 'settings_set':
          return true;
        case 'call_apps':
          return [
            {
              id: 'Discord.exe',
              name: 'Discord',
              icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1" fill="%235865f2"/></svg>',
            },
            { id: 'zoom.exe', name: 'zoom', icon: null },
          ];
        case 'open_mini_player':
          return true;
        case 'close_mini_player':
        case 'show_main_window':
          return null;
        default:
          throw new Error(`unexpected command ${command}`);
      }
    },
  );
  await page.addInitScript((label) => {
    // Enough of Tauri's channels for the player: numbered callbacks, numbered messages.
    const callbacks = new Map<number, (message: unknown) => void>();
    const channels = new Map<string, { readonly id: number; sent: number }>();
    function send(name: string, message: unknown): void {
      const channel = channels.get(name);
      if (channel === undefined) return;
      callbacks.get(channel.id)?.({ message, index: channel.sent });
      channel.sent += 1;
    }
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      value: {
        metadata: {
          currentWindow: { label },
        },
        transformCallback: (callback: (message: unknown) => void) => {
          callbacks.set(callbacks.size + 1, callback);
          return callbacks.size;
        },
        unregisterCallback: (id: number) => callbacks.delete(id),
        invoke: async (command: string, args: unknown) => {
          // As Tauri does: a channel goes over as its name.
          const plain: unknown = JSON.parse(JSON.stringify(args ?? {}));
          const subscribes = [
            'player_subscribe',
            'settings_subscribe',
            'links_subscribe',
            'closing_subscribe',
            'expiry_subscribe',
          ].includes(command);
          if (command === 'links_subscribe') window.linksAsked = true;
          if (command === 'closing_subscribe') window.closingAsked = true;
          if (command === 'expiry_subscribe') window.expiryAsked = true;
          if (command === 'player_subscribe') window.playerAsked = true;
          if (subscribes && typeof plain === 'object' && plain !== null) {
            for (const [name, value] of Object.entries(plain)) {
              const id = Number(/__CHANNEL__:(\d+)/.exec(String(value))?.[1]);
              channels.set(name, { id, sent: 0 });
            }
          }
          return window.appCommand(command, plain);
        },
      },
    });
    Object.defineProperty(window, 'sendSettings', {
      value: (settings: unknown) => {
        send('settings', settings);
      },
    });
    Object.defineProperty(window, 'sendExpiry', {
      value: () => {
        send('expired', null);
      },
    });
    Object.defineProperty(window, 'sendClosing', {
      value: () => {
        send('closing', null);
      },
    });
    Object.defineProperty(window, 'sendLink', {
      value: (link: unknown) => {
        send('links', link);
      },
    });
    Object.defineProperty(window, 'sendPlayerView', {
      value: (view: unknown) => {
        send('updates', view);
      },
    });
    Object.defineProperty(window, 'sendPlayerQueue', {
      value: (queue: unknown) => {
        send('queued', queue);
      },
    });
  }, options.window ?? 'main');
  return called;
}

/** What is sent before the app has asked for it would be lost, as with the real app. */
async function subscribed(page: Page): Promise<void> {
  await page.waitForFunction(() => window.playerAsked === true);
}

export async function sendView(page: Page, view: View): Promise<void> {
  await subscribed(page);
  await page.evaluate((sent) => {
    window.sendPlayerView(sent);
  }, view);
}

export async function sendQueue(page: Page, queue: Queue): Promise<void> {
  await subscribed(page);
  await page.evaluate((sent) => {
    window.sendPlayerQueue(sent);
  }, queue);
}

/** Tells the interface of a change made to the settings, over the defaults. */
export async function sendSettings(page: Page, settings: Partial<Settings>): Promise<void> {
  await page.evaluate(
    (sent) => {
      window.sendSettings(sent);
    },
    { ...defaultSettings, ...settings },
  );
}

export async function sendLink(page: Page, link: MusicLink): Promise<void> {
  await page.waitForFunction(() => window.linksAsked === true);
  await page.evaluate((sent) => {
    window.sendLink(sent);
  }, link);
}

/** Tells the interface that the sign-in is no longer accepted. */
export async function sendExpiry(page: Page): Promise<void> {
  await page.waitForFunction(() => window.expiryAsked === true);
  await page.evaluate(() => {
    window.sendExpiry();
  });
}

/** Tells the interface that the app is quitting. */
export async function sendClosing(page: Page): Promise<void> {
  await page.waitForFunction(() => window.closingAsked === true);
  await page.evaluate(() => {
    window.sendClosing();
  });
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
