import { commands, type ChangeReply, type Rating } from '../bindings';
import type { Notices } from '../shell/notices';
import { plural, t } from '../i18n';

/** The tracks of a list, and whether all of it could be read. */
export interface Listed {
  readonly videoIds: readonly string[];
  readonly complete: boolean;
}

/** The most tracks rated in one go, as in the original. */
export const RATE_ALL_LIMIT = 500;

const failure = t('Не вдалося оновити оцінку');
const lost = { kind: 'failed', reason: 'unexpected' } as const;

/** What is said after a whole list was gone through. */
export function ratedMessage(
  rating: Rating,
  done: number,
  total: number,
  { limited, complete }: { readonly limited: boolean; readonly complete: boolean },
): string {
  const liked = rating === 'like';
  const counted = liked
    ? plural(
        done,
        [
          `Вподобано ${String(done)} пісню`,
          `Вподобано ${String(done)} пісні`,
          `Вподобано ${String(done)} пісень`,
        ],
        [`Liked ${String(done)} song`, `Liked ${String(done)} songs`],
      )
    : plural(
        done,
        [
          `Не сподобалася ${String(done)} пісня`,
          `Не сподобалися ${String(done)} пісні`,
          `Не сподобалося ${String(done)} пісень`,
        ],
        [`Disliked ${String(done)} song`, `Disliked ${String(done)} songs`],
      );
  const verb = liked ? t('Вподобано') : t('Не сподобалося');
  const ofAll = plural(
    total,
    [
      `${verb} ${String(done)} з ${String(total)} пісні`,
      `${verb} ${String(done)} з ${String(total)} пісень`,
      `${verb} ${String(done)} з ${String(total)} пісень`,
    ],
    [
      `${verb} ${String(done)} of ${String(total)} song`,
      `${verb} ${String(done)} of ${String(total)} songs`,
    ],
  );
  // With part of the list unread, how many there are is not known.
  const said = complete ? ofAll : counted;
  if (limited) return t('{said}. YouTube Music обмежує запити, спробуйте пізніше', { said });
  if (!complete) return t('{counted}. Решту не вдалося завантажити', { counted });
  return done === total ? counted : ofAll;
}

/**
 * What was rated since the app started. A rating shows at once and is taken back when the site
 * does not accept it.
 */
export class Ratings {
  readonly #notices: Notices;
  #chosen: ReadonlyMap<string, Rating> = new Map();
  /** How many requests for each track have not been answered. */
  readonly #flying = new Map<string, number>();
  /** The latest request for each track: an older one that fails no longer matters. */
  readonly #latest = new Map<string, number>();
  #requests = 0;
  /** Counts the runs over whole lists: only the latest one goes on. */
  #run = 0;
  #runs: Promise<void> = Promise.resolve();
  readonly #listeners = new Set<() => void>();
  readonly #likedListeners = new Set<(videoId: string) => void>();

  constructor(notices: Notices) {
    this.#notices = notices;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): ReadonlyMap<string, Rating> => this.#chosen;

  /** Tells of each track the site is known to have as liked from now on. */
  readonly onLiked = (listener: (videoId: string) => void): (() => void) => {
    this.#likedListeners.add(listener);
    return () => {
      this.#likedListeners.delete(listener);
    };
  };

  get(videoId: string): Rating | undefined {
    return this.#chosen.get(videoId);
  }

  /**
   * Takes in a rating that the site has accepted, made here or in another window. While one of
   * this window's own requests is on its way, what was chosen here holds.
   */
  learned(videoId: string, rating: Rating): void {
    if (!this.#flying.has(videoId) && this.#chosen.get(videoId) !== rating) {
      this.#choose(videoId, rating);
      if (rating === 'like') this.#tellLiked(videoId);
    }
  }

  rate(videoId: string, rating: Rating): void {
    const before = this.#chosen.get(videoId);
    const request = this.#ask(videoId);
    this.#choose(videoId, rating);
    const failed = (): void => {
      if (this.#latest.get(videoId) !== request) return;
      this.#choose(videoId, before);
      this.#notices.show(failure);
    };
    void this.#send(videoId, rating).then((reply) => {
      if (reply.kind === 'failed') failed();
      else if (rating === 'like' && this.#latest.get(videoId) === request) this.#tellLiked(videoId);
    });
  }

  /** Rates every track of a list, one after another, and says how that went. */
  rateAll(rating: Rating, list: () => Promise<Listed>): void {
    this.#run += 1;
    const run = this.#run;
    this.#runs = this.#runs.then(() => this.#rateEach(run, rating, list));
  }

  clear(): void {
    this.#run += 1;
    this.#chosen = new Map();
    this.#latest.clear();
    this.#notify();
  }

  async #rateEach(run: number, rating: Rating, list: () => Promise<Listed>): Promise<void> {
    // Read through a function: it changes while an answer is awaited.
    const replaced = (): boolean => run !== this.#run;
    if (replaced()) return;
    const listed = await list().catch(() => null);
    if (replaced()) return;
    if (listed === null) {
      this.#notices.show(failure);
      return;
    }
    const videoIds = [...new Set(listed.videoIds)];
    if (videoIds.length === 0) return;
    let done = 0;
    let limited = false;
    for (const videoId of videoIds.slice(0, RATE_ALL_LIMIT)) {
      const request = this.#ask(videoId);
      const reply = await this.#send(videoId, rating);
      if (replaced()) return;
      if (reply.kind === 'done') {
        done += 1;
        // Unless it was rated by hand while this was on its way.
        if (this.#latest.get(videoId) === request) {
          this.#choose(videoId, rating);
          if (rating === 'like') this.#tellLiked(videoId);
        }
      } else if (reply.reason === 'rateLimited' || reply.reason === 'sessionEnded') {
        limited = reply.reason === 'rateLimited';
        break;
      }
    }
    const { complete } = listed;
    this.#notices.show(ratedMessage(rating, done, videoIds.length, { limited, complete }));
  }

  async #send(videoId: string, rating: Rating): Promise<ChangeReply> {
    this.#flying.set(videoId, (this.#flying.get(videoId) ?? 0) + 1);
    const reply: ChangeReply = await commands.rate(videoId, rating).catch(() => lost);
    const left = (this.#flying.get(videoId) ?? 1) - 1;
    if (left > 0) this.#flying.set(videoId, left);
    else this.#flying.delete(videoId);
    return reply;
  }

  #ask(videoId: string): number {
    this.#requests += 1;
    this.#latest.set(videoId, this.#requests);
    return this.#requests;
  }

  #choose(videoId: string, rating: Rating | undefined): void {
    const chosen = new Map(this.#chosen);
    if (rating === undefined) chosen.delete(videoId);
    else chosen.set(videoId, rating);
    this.#chosen = chosen;
    this.#notify();
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }

  #tellLiked(videoId: string): void {
    for (const listener of this.#likedListeners) listener(videoId);
  }
}
