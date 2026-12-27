import { commands, type Rating } from '../bindings';
import type { Notices } from '../shell/notices';

/**
 * What was rated since the app started. A rating shows at once and is taken back when the site
 * does not accept it.
 */
export class Ratings {
  readonly #notices: Notices;
  #chosen = new Map<string, Rating>();
  /** The latest request for each track: an older one that fails no longer matters. */
  readonly #latest = new Map<string, number>();
  #requests = 0;
  readonly #listeners = new Set<() => void>();

  constructor(notices: Notices) {
    this.#notices = notices;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  get(videoId: string): Rating | undefined {
    return this.#chosen.get(videoId);
  }

  rate(videoId: string, rating: Rating): void {
    const before = this.#chosen.get(videoId);
    this.#requests += 1;
    const request = this.#requests;
    this.#latest.set(videoId, request);
    this.#chosen.set(videoId, rating);
    this.#notify();
    const failed = (): void => {
      if (this.#latest.get(videoId) !== request) return;
      if (before === undefined) this.#chosen.delete(videoId);
      else this.#chosen.set(videoId, before);
      this.#notify();
      this.#notices.show('Не вдалося оновити оцінку');
    };
    commands.rate(videoId, rating).then((reply) => {
      if (reply.kind === 'failed') failed();
    }, failed);
  }

  clear(): void {
    this.#chosen = new Map();
    this.#latest.clear();
    this.#notify();
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}
