/** How long a message stays, and one that can be taken back. */
export const NOTICE_TIME = 3000;
export const UNDO_TIME = 6000;

/** How far back Ctrl+Z reaches. */
const REMEMBERED = 20;

/**
 * Something that can be taken back. `commit` carries out what waits until the message closes.
 */
export interface Deferred {
  readonly undo: () => void;
  /** What is being sent, when that takes a while. */
  readonly commit: () => Promise<void> | undefined;
  /** Does it again after it was taken back; without it there is nothing to redo. */
  readonly redo?: () => void;
  /** Once committed it is done for good. */
  readonly final?: boolean;
}

interface Step {
  readonly text: string;
  readonly deferred: Deferred;
}

export interface Notice {
  readonly text: string;
  readonly undoable: boolean;
}

/**
 * The short message over the player bar, and what can be taken back and done again. A new
 * message takes the place of the old; what it offered stays within reach of Ctrl+Z.
 */
export class Notices {
  #notice: Notice | null = null;
  #deferred: Deferred | null = null;
  #done: Step[] = [];
  #undone: Step[] = [];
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
    void this.#settle();
    if (deferred !== undefined) {
      this.#done = [...this.#done, { text, deferred }].slice(-REMEMBERED);
      this.#undone = [];
    }
    this.#present(text, deferred);
  }

  /** Takes back the latest thing that can be; `false` when there is none. */
  undo(): boolean {
    // What waits for its message goes unsent; anything else waiting is carried out first.
    const step = this.#done.pop();
    if (step === undefined) return false;
    if (this.#deferred === step.deferred) this.#deferred = null;
    else void this.#settle();
    this.#close();
    step.deferred.undo();
    if (step.deferred.redo !== undefined) this.#undone.push(step);
    return true;
  }

  /** Does again what was last taken back; `false` when there is nothing. */
  redo(): boolean {
    const step = this.#undone.pop();
    if (step?.deferred.redo === undefined) return false;
    void this.#settle();
    step.deferred.redo();
    this.#done.push(step);
    this.#present(step.text, step.deferred);
    return true;
  }

  /** Carries out now what waits for its message, before the app goes. */
  async commitNow(): Promise<void> {
    const sent = this.#settle();
    this.#close();
    await sent;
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
        void this.#settle();
        this.#close();
      },
      Math.max(this.#left, 0),
    );
  }

  /** Closes without carrying out what was waiting: it was meant for another account. */
  drop(): void {
    this.#deferred = null;
    this.#done = [];
    this.#undone = [];
    this.#close();
  }

  #present(text: string, deferred: Deferred | undefined): void {
    this.#close();
    this.#deferred = deferred ?? null;
    this.#left = deferred === undefined ? NOTICE_TIME : UNDO_TIME;
    this.#set({ text, undoable: deferred !== undefined });
    this.resume();
  }

  #settle(): Promise<void> | undefined {
    const deferred = this.#deferred;
    if (deferred === null) return undefined;
    this.#deferred = null;
    const sent = deferred.commit();
    if (deferred.final === true) {
      this.#done = this.#done.filter((step) => step.deferred !== deferred);
    }
    return sent;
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
