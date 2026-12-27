import { commands, type Failure, type HistoryDay, type HistoryEntry } from '../bindings';
import type { Notices } from '../shell/notices';
import { t } from '../i18n';

export type HistoryState =
  | { readonly status: 'loading' }
  | { readonly status: 'failed'; readonly reason: Failure }
  | { readonly status: 'loaded'; readonly days: readonly HistoryDay[] };

const loading: HistoryState = { status: 'loading' };

/**
 * The listening history. A removal is shown at once and sent only when its message closes, so
 * that it can be taken back.
 */
export class HistoryStore {
  readonly #notices: Notices;
  #days: readonly HistoryDay[] | null = null;
  #failure: Failure | null = null;
  /** The removals the site has not been told about, or has not answered. */
  readonly #hidden = new Set<string>();
  #waiting = 0;
  /** Counts accounts, so that nothing of one reaches the next. */
  #account = 0;
  #removals = 0;
  #snapshot: HistoryState = loading;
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

  readonly snapshot = (): HistoryState => this.#snapshot;

  /** Asks again, keeping what is shown until the answer comes. */
  refresh(): void {
    // A new answer can carry new tokens for rows still waiting to go, so it waits too.
    if (this.#waiting > 0) return;
    const account = this.#account;
    const removals = this.#removals;
    if (this.#failure !== null) {
      this.#failure = null;
      this.#publish();
    }
    const answered = (reason: Failure | null, days: readonly HistoryDay[] | null): void => {
      if (account !== this.#account || removals !== this.#removals) return;
      if (days !== null) this.#days = days;
      // What is already on screen stays; only a first load can fail.
      else if (this.#days === null) this.#failure = reason;
      this.#publish();
    };
    commands.history().then(
      (reply) => {
        if (reply.kind === 'loaded') answered(null, reply.days);
        else answered(reply.reason, null);
      },
      () => {
        answered('unexpected', null);
      },
    );
  }

  remove(entries: readonly HistoryEntry[]): void {
    const tokens = entries.flatMap(({ removal }) =>
      (removal ?? null) === null || this.#hidden.has(removal ?? '') ? [] : [removal ?? ''],
    );
    if (tokens.length === 0) return;
    const account = this.#account;
    const hide = (): void => {
      if (account !== this.#account) return;
      for (const token of tokens) this.#hidden.add(token);
      this.#waiting += 1;
      this.#removals += 1;
      this.#publish();
    };
    const restore = (): void => {
      if (account !== this.#account) return;
      for (const token of tokens) this.#hidden.delete(token);
      this.#publish();
    };
    hide();
    const count = String(tokens.length);
    this.#notices.show(
      tokens.length === 1 ? t('Видалено з історії') : t('Видалено {count} з історії', { count }),
      {
        undo: () => {
          if (account === this.#account) this.#waiting -= 1;
          restore();
        },
        redo: hide,
        commit: () => this.#send(tokens, account, restore),
        // The site cannot be told to remember a listen again.
        final: true,
      },
    );
  }

  clear(): void {
    this.#account += 1;
    this.#days = null;
    this.#failure = null;
    this.#hidden.clear();
    this.#waiting = 0;
    this.#publish();
  }

  #send(tokens: string[], account: number, restore: () => void): Promise<void> | undefined {
    if (account !== this.#account) return undefined;
    const done = (failed: boolean): void => {
      if (account !== this.#account) return;
      this.#waiting -= 1;
      if (!failed) return;
      restore();
      this.#notices.show(t('Не вдалося прибрати з історії'));
    };
    return commands.removeFromHistory(tokens).then(
      (reply) => {
        done(reply.kind === 'failed');
      },
      () => {
        done(true);
      },
    );
  }

  #publish(): void {
    if (this.#days === null) {
      this.#snapshot =
        this.#failure === null ? loading : { status: 'failed', reason: this.#failure };
    } else {
      const days = this.#days.flatMap((day) => {
        const entries = day.entries.filter((entry) => !this.#hidden.has(entry.removal ?? ''));
        return entries.length === 0 ? [] : [{ ...day, entries }];
      });
      this.#snapshot = { status: 'loaded', days };
    }
    for (const listener of this.#listeners) listener();
  }
}
