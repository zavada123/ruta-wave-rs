import type { ChangeReply } from '../bindings';
import type { Notices } from '../shell/notices';

/** What is said about one kind of choice: keeping a list, following an artist. */
export interface Words {
  /** Absent where a change shows for itself. */
  readonly taken?: (chosen: boolean) => string;
  readonly refused: string;
}

/** What was chosen or given up since the app started, by the id it is chosen by. */
export class Choices {
  readonly #notices: Notices;
  readonly #send: (id: string, chosen: boolean) => Promise<ChangeReply>;
  /** Has the pages that list what was chosen ask again. */
  readonly #changed: (id: string, chosen: boolean) => void;
  readonly #words: Words;
  #chosen: ReadonlyMap<string, boolean> = new Map();
  /** The latest request for each id: an older one that fails no longer matters. */
  readonly #latest = new Map<string, number>();
  #requests = 0;
  /** Counts accounts, so that nothing of one reaches the next. */
  #account = 0;
  readonly #listeners = new Set<() => void>();

  constructor(
    notices: Notices,
    send: (id: string, chosen: boolean) => Promise<ChangeReply>,
    changed: (id: string, chosen: boolean) => void,
    words: Words,
  ) {
    this.#notices = notices;
    this.#send = send;
    this.#changed = changed;
    this.#words = words;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): ReadonlyMap<string, boolean> => this.#chosen;

  /** Shown at once and taken back if the site refuses. `said` follows with a way to undo. */
  set(id: string, value: boolean, said = false): void {
    const account = this.#account;
    const before = this.#chosen.get(id);
    this.#requests += 1;
    const request = this.#requests;
    this.#latest.set(id, request);
    this.#choose(id, value);
    const current = (): boolean => account === this.#account && this.#latest.get(id) === request;
    const refused = (): void => {
      if (!current()) return;
      this.#choose(id, before);
      this.#notices.show(this.#words.refused);
    };
    this.#send(id, value).then((reply) => {
      if (reply.kind === 'failed') {
        refused();
        return;
      }
      if (account !== this.#account) return;
      this.#changed(id, value);
      const taken = this.#words.taken?.(value);
      if (!said || taken === undefined || !current()) return;
      this.#notices.show(taken, {
        undo: () => {
          if (account === this.#account) this.set(id, !value);
        },
        redo: () => {
          if (account === this.#account) this.set(id, value);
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

  #choose(id: string, value: boolean | undefined): void {
    const chosen = new Map(this.#chosen);
    if (value === undefined) chosen.delete(id);
    else chosen.set(id, value);
    this.#chosen = chosen;
    this.#notify();
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}
