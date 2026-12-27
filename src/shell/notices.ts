/** How long a message stays, and one that can be taken back. */
export const NOTICE_TIME = 3000;
export const UNDO_TIME = 6000;

/** Something not done yet: carried out when the message closes, unless taken back. */
export interface Deferred {
  readonly undo: () => void;
  readonly commit: () => void;
}

export interface Notice {
  readonly text: string;
  readonly undoable: boolean;
}

/** The short message over the player bar. A new one takes the place of the old. */
export class Notices {
  #notice: Notice | null = null;
  #deferred: Deferred | null = null;
  readonly #listeners = new Set<() => void>();
  #timer: number | undefined;
  /** How much longer the message stays, and when that started counting. */
  #left = 0;
  #since = 0;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): Notice | null => this.#notice;

  show(text: string, deferred?: Deferred): void {
    this.#settle();
    this.#close();
    this.#deferred = deferred ?? null;
    this.#left = deferred === undefined ? NOTICE_TIME : UNDO_TIME;
    this.#set({ text, undoable: deferred !== undefined });
    this.resume();
  }

  undo(): void {
    const deferred = this.#deferred;
    if (deferred === null) return;
    this.#deferred = null;
    this.#close();
    deferred.undo();
  }

  /** Holds the message while the pointer or the focus is on it. */
  pause(): void {
    if (this.#timer === undefined) return;
    window.clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#left -= Date.now() - this.#since;
  }

  resume(): void {
    if (this.#notice === null || this.#timer !== undefined) return;
    this.#since = Date.now();
    this.#timer = window.setTimeout(
      () => {
        this.#settle();
        this.#close();
      },
      Math.max(this.#left, 0),
    );
  }

  /** Closes without carrying out what was waiting: it was meant for another account. */
  drop(): void {
    this.#deferred = null;
    this.#close();
  }

  #settle(): void {
    const deferred = this.#deferred;
    this.#deferred = null;
    deferred?.commit();
  }

  #close(): void {
    window.clearTimeout(this.#timer);
    this.#timer = undefined;
    if (this.#notice !== null) this.#set(null);
  }

  #set(notice: Notice | null): void {
    this.#notice = notice;
    for (const listener of this.#listeners) listener();
  }
}
