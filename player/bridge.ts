// What runs inside the music site's page in the hidden player window. It reports what plays and
// carries out the few operations the app sends. The page's own objects are not typed by
// anyone, so each is checked before it is touched. Ported from the original's bridge.
import type { QueueRow, Repeat, Report, RowLink } from '../src/bindings';

export type Post = (report: Report) => void;

export interface Bridge {
  /** Whether the page took the operation. `track` says which track a queue row must hold. */
  readonly run: (operation: string, value: number | null, track?: string, to?: number) => boolean;
  /** Adds tracks to the queue and reports how it went. `total` is how many were chosen. */
  readonly add: (videoIds: readonly string[], next: boolean, total: number) => void;
}

type Method = (...args: unknown[]) => unknown;

const POLL = 250;
/** How long to wait for the page's player, and for its queue. */
const PLAYER_WAIT = 30_000;
const QUEUE_WAIT = 30_000;
/** How long a requested track may take to show before the page's home screen means it is gone. */
const REQUEST_WAIT = 15_000;
/** How long to wait for a queue to add to: a page that just loaded fills its own first. */
const ADD_WAIT = 10_000;
/** The most queue rows sent at once. A longer queue is sent as the rows around the current one. */
const MAX_ROWS = 500;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function isMethod(value: unknown): value is Method {
  return typeof value === 'function';
}

/** The value at the end of a chain of properties, or `undefined`. */
export function field(value: unknown, ...names: readonly string[]): unknown {
  return names.reduce<unknown>((at, name) => (isRecord(at) ? at[name] : undefined), value);
}

interface Answer {
  readonly taken: boolean;
  readonly value: unknown;
}

/** Calls `target.name(...args)` if the page has such a method. */
export function call(target: unknown, name: string, ...args: unknown[]): Answer {
  const method = field(target, name);
  if (!isMethod(method)) return { taken: false, value: undefined };
  return { taken: true, value: method.call(target, ...args) };
}

function text(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function number(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function repeatOf(mode: unknown): Repeat | null {
  switch (mode) {
    case 'NONE':
      return 'off';
    case 'ALL':
      return 'all';
    case 'ONE':
      return 'one';
    default:
      return null;
  }
}

const player = (): HTMLElement | null => document.getElementById('movie_player');
const playerBar = (): Element | null => document.querySelector('ytmusic-player-bar');
const queueStore = (): unknown =>
  field(document.querySelector('#queue'), 'queue', 'store', 'store');

function queueItems(): readonly unknown[] | null {
  const items = field(call(queueStore(), 'getState').value, 'queue', 'items');
  return Array.isArray(items) ? items : null;
}

/** What a queue row holds. A song with a video version is wrapped together with it. */
function inner(row: unknown): unknown {
  return (
    field(row, 'playlistPanelVideoRenderer') ??
    field(row, 'playlistPanelVideoWrapperRenderer', 'primaryRenderer', 'playlistPanelVideoRenderer')
  );
}

function isSelected(row: unknown): boolean {
  return (
    field(inner(row), 'selected') === true ||
    field(row, 'playlistPanelVideoWrapperRenderer', 'selected') === true
  );
}

/** The words of a formatted text of the page. */
function words(value: unknown): string {
  const runs = field(value, 'runs');
  if (!Array.isArray(runs)) return '';
  return runs.map((run: unknown) => text(field(run, 'text')) ?? '').join('');
}

/** The names of a formatted text that lead to a page, such as the artists and the album. */
function links(value: unknown): RowLink[] {
  const runs = field(value, 'runs');
  if (!Array.isArray(runs)) return [];
  return runs.flatMap((run: unknown) => {
    const name = text(field(run, 'text'));
    const browseId = text(field(run, 'navigationEndpoint', 'browseEndpoint', 'browseId'));
    return name === null || browseId === null ? [] : [{ name, browseId }];
  });
}

function queueRow(row: unknown): QueueRow | null {
  const item = inner(row);
  const videoId = text(field(item, 'videoId'));
  if (videoId === null) return null;
  const by = field(item, 'longBylineText', 'runs');
  const covers = field(item, 'thumbnail', 'thumbnails');
  const cover: unknown = Array.isArray(covers) ? covers.at(-1) : undefined;
  const length = words(field(item, 'lengthText'));
  return {
    videoId,
    title: words(field(item, 'title')),
    artist: Array.isArray(by) ? (text(field(by[0], 'text')) ?? '') : '',
    links: links(field(item, 'longBylineText')),
    artwork: text(field(cover, 'url')),
    length: length === '' ? null : length,
    selected: isSelected(row),
  };
}

/** The rows to send, or `null` when one cannot be read: leaving it out would move the rest. */
function queueWindow(items: readonly unknown[]): { offset: number; rows: QueueRow[] } | null {
  const current = items.findIndex(isSelected);
  const offset = Math.max(0, Math.min(current - MAX_ROWS / 2, items.length - MAX_ROWS));
  const rows: QueueRow[] = [];
  for (const item of items.slice(offset, offset + MAX_ROWS)) {
    const row = queueRow(item);
    if (row === null) return null;
    rows.push(row);
  }
  return { offset, rows };
}

function dispatch(type: string, payload: unknown): boolean {
  return call(document.querySelector('#queue'), 'dispatch', { type, payload }).taken;
}

/** The queue, if `index` still holds `track`: the page may have reordered it since the app saw it. */
function queueWith(index: number, track: string): readonly unknown[] | null {
  const items = queueItems();
  return items !== null && field(inner(items[index]), 'videoId') === track ? items : null;
}

/** Plays one row of the queue. */
function jump(index: number, track: string): boolean {
  return queueWith(index, track) !== null && dispatch('SET_INDEX', index);
}

/** Takes a row out of the queue. The playing one stays: the page would skip past it. */
function remove(index: number, track: string): boolean {
  const items = queueWith(index, track);
  return items !== null && !isSelected(items[index]) && dispatch('REMOVE_ITEM', index);
}

/** Moves a row to right after the playing one. */
function playNext(index: number, track: string): boolean {
  const items = queueWith(index, track);
  const current = items?.findIndex(isSelected) ?? -1;
  if (current < 0 || index === current) return false;
  // Taking out a row from above moves the playing one up by a place.
  const toIndex = index > current ? current + 1 : current;
  return toIndex === index || dispatch('MOVE_ITEM', { fromIndex: index, toIndex });
}

function click(selector: string): boolean {
  const element = document.querySelector(selector);
  if (!(element instanceof HTMLElement)) return false;
  element.click();
  return true;
}

function muted(): boolean | null {
  const { taken, value } = call(player(), 'isMuted');
  return taken ? value === true : null;
}

/** Moves a row to another place of the queue. The playing one stays where it is. */
function move(index: number, track: string, to: number): boolean {
  const items = queueWith(index, track);
  if (items === null || isSelected(items[index]) || to === index) return false;
  return to >= 0 && to < items.length && dispatch('MOVE_ITEM', { fromIndex: index, toIndex: to });
}

function operate(
  operation: string,
  value: number | null,
  track: string | undefined,
  to: number | undefined,
): boolean {
  switch (operation) {
    case 'move':
      return value !== null && track !== undefined && to !== undefined && move(value, track, to);
    case 'jump':
      return value !== null && track !== undefined && jump(value, track);
    case 'playNext':
      return value !== null && track !== undefined && playNext(value, track);
    case 'remove':
      return value !== null && track !== undefined && remove(value, track);
    case 'play':
      return call(player(), 'playVideo').taken;
    case 'pause':
      return call(player(), 'pauseVideo').taken;
    case 'next':
      return click('.next-button.ytmusic-player-bar') || call(player(), 'nextVideo').taken;
    case 'previous':
      return click('.previous-button.ytmusic-player-bar') || call(player(), 'previousVideo').taken;
    case 'seekTo':
      return value !== null && call(player(), 'seekTo', value).taken;
    case 'seekBy': {
      const now = number(call(player(), 'getCurrentTime').value);
      if (value === null || now === null) return false;
      return call(player(), 'seekTo', Math.max(0, now + value)).taken;
    }
    case 'setVolume':
      // The player bar maps its slider through a curve, while the player takes the plain level.
      return (
        value !== null &&
        (call(player(), 'setVolume', value).taken || call(playerBar(), 'updateVolume', value).taken)
      );
    case 'unmute':
      return muted() === false || call(player(), 'unMute').taken;
    case 'toggleMute': {
      const now = muted();
      if (now === null) return call(playerBar(), 'onVolumeClick').taken;
      return call(player(), now ? 'unMute' : 'mute').taken;
    }
    case 'toggleShuffle':
      return (
        call(field(playerBar(), 'queue'), 'shuffle').taken || click('.shuffle.ytmusic-player-bar')
      );
    case 'cycleRepeat':
      return call(playerBar(), 'onRepeatButtonClick').taken || click('.repeat.ytmusic-player-bar');
    default:
      return false;
  }
}

const queueState = (): unknown => field(call(queueStore(), 'getState').value, 'queue');

/** The queue once it holds something, or `null` after {@link ADD_WAIT}. */
function filledQueue(): Promise<unknown> {
  const items = (): boolean => (queueItems()?.length ?? 0) > 0;
  if (items()) return Promise.resolve(queueState());
  return new Promise((resolve) => {
    when(
      items,
      ADD_WAIT,
      () => {
        resolve(queueState());
      },
      () => {
        resolve(null);
      },
    );
  });
}

/**
 * Adds tracks after the playing one or at the end, the way the site's own menu does: the site
 * makes the rows for them, and the queue takes those. Answers how many went in.
 */
async function insert(videoIds: readonly string[], next: boolean): Promise<number> {
  const before = await filledQueue();
  if (before === null) return 0;
  const manager = field(document.querySelector('ytmusic-app'), 'networkManager');
  const request = call(manager, 'fetch', '/music/get_queue', {
    queueContextParams: field(before, 'queueContextParams'),
    queueInsertPosition: next ? 'INSERT_AFTER_CURRENT_VIDEO' : 'INSERT_AT_END',
    videoIds,
  });
  if (!request.taken) return 0;
  const datas = field(await request.value, 'queueDatas');
  if (!Array.isArray(datas)) return 0;
  const items = datas
    .map((data: unknown) => field(data, 'content'))
    .filter((content) => isRecord(content));
  if (items.length === 0) return 0;
  // Read again: the queue may have moved while the site answered.
  const now = queueState();
  const rows = field(now, 'items');
  if (!Array.isArray(rows)) return 0;
  const current = rows.findIndex(isSelected);
  if (next && current < 0) return 0;
  const taken = dispatch('ADD_ITEMS', {
    nextQueueItemId: field(now, 'nextQueueItemId'),
    index: next ? current + 1 : rows.length,
    items,
    shuffleEnabled: false,
    shouldAssignIds: true,
  });
  return taken ? items.length : 0;
}

function run(operation: string, value: number | null, track?: string, to?: number): boolean {
  try {
    return operate(operation, value, track, to);
  } catch {
    // The page's own code threw; the operation did not happen.
    return false;
  }
}

/** Calls `ready` once `probe` is true, giving up after `limit`. */
function when(probe: () => boolean, limit: number, ready: () => void, gaveUp?: () => void): void {
  const deadline = Date.now() + limit;
  const wait = window.setInterval(() => {
    if (probe()) {
      window.clearInterval(wait);
      ready();
    } else if (Date.now() > deadline) {
      window.clearInterval(wait);
      gaveUp?.();
    }
  }, POLL);
}

/** The address this page was loaded with; the site may rewrite `location` before this runs. */
function loadedAddress(): URL {
  const entry = performance.getEntriesByType('navigation')[0];
  return new URL(
    entry === undefined || entry.name === '' ? location.href : entry.name,
    location.href,
  );
}

function attach(post: Post, element: HTMLElement, video: HTMLVideoElement): void {
  let adShowing = false;
  /** The track last told of. */
  let told: string | null = null;
  let lastUnavailable: string | null = null;
  const loaded = loadedAddress();
  const requested = loaded.pathname === '/watch' ? loaded.searchParams.get('v') : null;
  let requestSettled = requested === null;

  function unavailable(videoId: string | null): void {
    if (videoId === null || videoId === '' || videoId === lastUnavailable) return;
    lastUnavailable = videoId;
    post({ type: 'unavailable', videoId });
  }

  /**
   * Seconds into the track, by the player's clock. The site plays one track after another
   * without a gap inside one video, whose own clock runs on across them.
   */
  function seconds(): number {
    // The player's clock is the track's; an advertisement has the video's.
    const own = adShowing ? null : number(call(player(), 'getCurrentTime').value);
    return own ?? video.currentTime;
  }

  /** A change without a gap loads nothing: it shows only in what the player says it plays. */
  function changed(): void {
    const response = call(player(), 'getPlayerResponse').value;
    const videoId = text(field(response, 'videoDetails', 'videoId'));
    if (videoId !== null && videoId !== told) song();
  }

  function song(): void {
    // During an advertisement the page's track is the advertisement.
    if (adShowing) return;
    const response = call(player(), 'getPlayerResponse').value;
    const details = field(response, 'videoDetails');
    const videoId = text(field(details, 'videoId'));
    const status = text(field(response, 'playabilityStatus', 'status'));
    if (status !== null && status !== 'OK') {
      unavailable(videoId ?? new URL(location.href).searchParams.get('v'));
      return;
    }
    const title = text(field(details, 'title'));
    if (videoId === null || title === null) return;
    if (location.pathname === '/watch') requestSettled = true;
    lastUnavailable = null;
    const covers = field(details, 'thumbnail', 'thumbnails');
    const cover: unknown = Array.isArray(covers) ? covers.at(-1) : undefined;
    const microformat = field(response, 'microformat', 'microformatDataRenderer');
    const canonical = text(field(microformat, 'urlCanonical'));
    const length = Number(text(field(details, 'lengthSeconds')) ?? Number.NaN);
    told = videoId;
    post({
      type: 'song',
      videoId,
      playlistId:
        canonical === null ? null : new URL(canonical, location.href).searchParams.get('list'),
      title,
      author: text(field(details, 'author')) ?? '',
      seconds: Number.isFinite(length) ? length : null,
      artwork: text(field(cover, 'url')),
      videoType: text(field(details, 'musicVideoType')),
      owner: text(field(microformat, 'pageOwnerDetails', 'name')),
    });
  }

  /** A track that is gone reports nothing: the page drops to the home screen instead. */
  function requestDropped(): boolean {
    if (requestSettled) return true;
    if (location.pathname === '/watch') return false;
    requestSettled = true;
    unavailable(requested);
    return true;
  }

  function volume(): void {
    const level = number(call(player(), 'getVolume').value);
    const off = muted();
    if (level !== null && off !== null) post({ type: 'volume', volume: level, muted: off });
  }

  let lastRepeat: Repeat | null = null;
  let lastShuffle: boolean | null = null;
  let lastRows = '';

  function rows(): void {
    const items = queueItems();
    const part = items === null ? null : queueWindow(items);
    if (part === null) return;
    // The page's store changes with every tick of playback; only a different queue is sent.
    const json = JSON.stringify(part);
    if (json === lastRows) return;
    lastRows = json;
    post({ type: 'queue', ...part });
  }

  function queue(): void {
    rows();
    const state = field(call(queueStore(), 'getState').value, 'queue');
    if (!isRecord(state)) return;
    const repeat = repeatOf(state['repeatMode']);
    if (repeat !== null && repeat !== lastRepeat) {
      lastRepeat = repeat;
      post({ type: 'repeat', mode: repeat });
    }
    const shuffle = state['shuffleEnabled'] === true;
    if (shuffle !== lastShuffle) {
      lastShuffle = shuffle;
      post({ type: 'shuffle', on: shuffle });
    }
  }

  let queueTimer: number | undefined;
  function queueSoon(): void {
    window.clearTimeout(queueTimer);
    queueTimer = window.setTimeout(queue, 100);
  }

  function ad(): void {
    const showing =
      element.classList.contains('ad-showing') || element.classList.contains('ad-interrupting');
    if (showing === adShowing) return;
    adShowing = showing;
    post({ type: 'ad', on: showing });
    if (!showing) song();
  }

  const playback = (paused: boolean): void => {
    changed();
    post({ type: 'playback', paused, time: seconds() });
  };

  element.addEventListener('videodatachange', () => {
    song();
    queueSoon();
  });
  video.addEventListener('loadedmetadata', song);
  video.addEventListener('play', () => {
    playback(false);
  });
  video.addEventListener('pause', () => {
    playback(true);
  });
  video.addEventListener('seeked', () => {
    playback(video.paused);
  });
  video.addEventListener('timeupdate', () => {
    changed();
    post({ type: 'time', time: seconds() });
  });
  video.addEventListener('volumechange', volume);
  video.addEventListener('waiting', () => {
    post({ type: 'buffering', on: true });
  });
  for (const name of ['playing', 'pause', 'seeked']) {
    video.addEventListener(name, () => {
      post({ type: 'buffering', on: false });
    });
  }
  new MutationObserver(ad).observe(element, { attributes: true, attributeFilter: ['class'] });

  post({ type: 'ready' });
  ad();
  song();
  volume();
  // The track may have started before this attached, and its `play` event is then gone.
  playback(video.paused);
  if (!requestDropped()) when(requestDropped, REQUEST_WAIT, () => undefined);
  // The queue can appear after the player does.
  when(
    () => isMethod(field(queueStore(), 'subscribe')),
    QUEUE_WAIT,
    () => {
      call(queueStore(), 'subscribe', queueSoon);
      queue();
    },
  );
}

/** Watches for the page's player and reports from then on. */
export function startBridge(post: Post): Bridge {
  const parts = (): { element: HTMLElement; video: HTMLVideoElement } | null => {
    const element = player();
    const video = document.querySelector('video');
    return element !== null && video !== null && document.querySelector('ytmusic-app') !== null
      ? { element, video }
      : null;
  };
  when(
    () => parts() !== null,
    PLAYER_WAIT,
    () => {
      const found = parts();
      if (found !== null) attach(post, found.element, found.video);
    },
  );
  function add(videoIds: readonly string[], next: boolean, total: number): void {
    const told = (added: number): void => {
      post({ type: 'added', next, added, total });
    };
    insert(videoIds, next).then(told, () => {
      told(0);
    });
  }
  return Object.freeze({
    add,
    run: (operation: string, value: number | null, track?: string, to?: number): boolean => {
      const done = run(operation, value, track, to);
      if (done && operation === 'remove') post({ type: 'removed' });
      if (done && operation === 'move') post({ type: 'moved' });
      return done;
    },
  });
}
