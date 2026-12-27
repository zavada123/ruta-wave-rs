import { commands } from '../bindings';
import { likedBrowseId } from '../library/liked';

/** Whether a list of the side can be deleted or given up at all. */
export function removable(browseId: string): boolean {
  return browseId !== likedBrowseId && !browseId.startsWith('VLSE');
}

/**
 * Which lists the account made: only a list's own page tells. Asked for when a menu or a key
 * needs to know whether giving a list up deletes it.
 */
export class Ownership {
  #known: ReadonlyMap<string, boolean> = new Map();
  readonly #asking = new Map<string, Promise<boolean | null>>();
  /** Counts accounts, so that nothing of one reaches the next. */
  #account = 0;
  readonly #listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): ReadonlyMap<string, boolean> => this.#known;

  /** `null` while unknown. The site's own mixes are nobody's. */
  of(browseId: string): boolean | null {
    if (browseId.startsWith('VLRD') || browseId.startsWith('VLOLAK5uy')) return false;
    return this.#known.get(browseId) ?? null;
  }

  /** `null` when it could not be told. */
  resolve(browseId: string): Promise<boolean | null> {
    const known = this.of(browseId);
    if (known !== null) return Promise.resolve(known);
    const running = this.#asking.get(browseId);
    if (running !== undefined) return running;
    const account = this.#account;
    const asked = commands
      .entity({ browseId, params: null })
      .then((reply) => {
        if (account !== this.#account) return null;
        if (reply.kind === 'failed' || reply.entity.kind !== 'playlist') return null;
        this.#known = new Map(this.#known).set(browseId, reply.entity.owned);
        this.#notify();
        return reply.entity.owned;
      })
      .catch(() => null)
      .finally(() => {
        if (account === this.#account) this.#asking.delete(browseId);
      });
    this.#asking.set(browseId, asked);
    return asked;
  }

  clear(): void {
    this.#account += 1;
    this.#known = new Map();
    this.#asking.clear();
    this.#notify();
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}
