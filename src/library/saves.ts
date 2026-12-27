import { commands, type Item } from '../bindings';
import { pageOf } from '../catalog/items';
import type { Notices } from '../shell/notices';
import { likedBrowseId } from './liked';

/** What the library keeps something as, and whether it does; `null` where it cannot. */
export interface Keeping {
  readonly playlistId: string;
  readonly saved: boolean;
}

/** Lists that cannot be kept: the liked songs, the episodes set aside and radios. */
function unkeepable(browseId: string): boolean {
  return (
    browseId === likedBrowseId ||
    browseId.startsWith('VLSE') ||
    (browseId.startsWith('VLRD') && !browseId.startsWith('VLRDCLAK'))
  );
}

/** Lists the site makes, which are never the account's own: giving one up only unkeeps it. */
function neverOwn(browseId: string): boolean {
  return browseId.startsWith('VLRDCLAK') || browseId.startsWith('VLOLAK5uy');
}

/**
 * What a card can offer. `listed` are the lists at the side and `albums` the library's, as far
 * as they are known.
 */
export function keepingOf(
  item: Item,
  listed: readonly Item[],
  albums: readonly Item[],
  chosen: ReadonlyMap<string, boolean>,
): Keeping | null {
  const { target } = item;
  const has = (items: readonly Item[], browseId: string): boolean =>
    items.some((one) => pageOf(one)?.browseId === browseId);
  if (target.kind === 'album') {
    const playlistId = target.playlistId ?? null;
    if (playlistId === null) return null;
    return { playlistId, saved: chosen.get(playlistId) ?? has(albums, target.page.browseId) };
  }
  if (target.kind !== 'playlist' || unkeepable(target.page.browseId)) return null;
  const { browseId } = target.page;
  const playlistId = browseId.replace(/^VL/, '');
  const saved = chosen.get(playlistId) ?? has(listed, browseId);
  // A playlist at the side may be the account's own, which is deleted and not given up.
  return saved && !neverOwn(browseId) && !chosen.has(playlistId) ? null : { playlistId, saved };
}

const failed = 'Не вдалося оновити бібліотеку';

/** What was kept or given up since the app started. */
export class Saves {
  readonly #notices: Notices;
  /** Has the library and the lists at the side ask again. */
  readonly #changed: () => void;
  #chosen: ReadonlyMap<string, boolean> = new Map();
  /** The latest request for each list: an older one that fails no longer matters. */
  readonly #latest = new Map<string, number>();
  #requests = 0;
  /** Counts accounts, so that nothing of one reaches the next. */
  #account = 0;
  readonly #listeners = new Set<() => void>();

  constructor(notices: Notices, changed: () => void) {
    this.#notices = notices;
    this.#changed = changed;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): ReadonlyMap<string, boolean> => this.#chosen;

  /** Shown at once and taken back if the site refuses. `said` follows with a way to undo. */
  set(playlistId: string, saved: boolean, said = false): void {
    const account = this.#account;
    const before = this.#chosen.get(playlistId);
    this.#requests += 1;
    const request = this.#requests;
    this.#latest.set(playlistId, request);
    this.#choose(playlistId, saved);
    const current = (): boolean =>
      account === this.#account && this.#latest.get(playlistId) === request;
    const refused = (): void => {
      if (!current()) return;
      this.#choose(playlistId, before);
      this.#notices.show(failed);
    };
    commands.setSaved(playlistId, saved).then((reply) => {
      if (reply.kind === 'failed') {
        refused();
        return;
      }
      if (account !== this.#account) return;
      this.#changed();
      if (!said || !current()) return;
      this.#notices.show(saved ? 'Збережено в бібліотеку' : 'Прибрано з бібліотеки', {
        undo: () => {
          if (account === this.#account) this.set(playlistId, !saved);
        },
        commit: () => undefined,
      });
    }, refused);
  }

  clear(): void {
    this.#account += 1;
    this.#chosen = new Map();
    this.#latest.clear();
    this.#notify();
  }

  #choose(playlistId: string, saved: boolean | undefined): void {
    const chosen = new Map(this.#chosen);
    if (saved === undefined) chosen.delete(playlistId);
    else chosen.set(playlistId, saved);
    this.#chosen = chosen;
    this.#notify();
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}
