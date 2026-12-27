import { Channel } from '@tauri-apps/api/core';

import { commands } from '../bindings';
import type { Command, Failure, Item, PlayRequest, ProblemKind, Queue, View } from '../bindings';
import { playRequestOf, requestKey } from './items';

/** How long a start may take before it is given up. */
export const START_LIMIT = 20_000;
/** How long a notice stays. */
export const NOTICE_TIME = 3000;

/** How something on its way is named on the bar. */
export interface Chosen {
  readonly title: string;
  readonly subtitle: string | null;
  readonly artwork: string | null;
}

/** What was chosen, shown until the player has it. */
export interface Pending extends Chosen {
  readonly key: string;
  /** Whether the player has said it is starting something. */
  readonly seen: boolean;
}

export interface PlayerSnapshot {
  readonly view: View | null;
  readonly queue: Queue;
  readonly pending: Pending | null;
  readonly notice: string | null;
}

const didNotStart = 'Відтворення не почалося. Спробуйте ще раз';

const problems: Readonly<Record<ProblemKind, string>> = {
  unavailable: 'Цей трек недоступний',
  timeout: didNotStart,
};

const failures: Readonly<Record<Failure, string>> = {
  network: 'Немає зв’язку з YouTube Music',
  unavailable: 'Цей трек недоступний',
  sessionEnded: 'Сеанс завершився. Увійдіть знову',
  unexpected: didNotStart,
};

/** The player as the interface knows it: what Rust reports, and what was just chosen. */
export class PlayerStore {
  #snapshot: PlayerSnapshot = {
    view: null,
    queue: { offset: 0, entries: [] },
    pending: null,
    notice: null,
  };
  readonly #listeners = new Set<() => void>();
  #startTimer: number | undefined;
  #noticeTimer: number | undefined;
  #connected = false;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): PlayerSnapshot => this.#snapshot;

  /** Asks for the state now and on every change. */
  connect(): void {
    if (this.#connected) return;
    this.#connected = true;
    const updates = new Channel<View>((view) => {
      this.#update(view);
    });
    const queued = new Channel<Queue>((queue) => {
      this.#set({ queue });
    });
    commands.playerSubscribe(updates, queued).catch(() => {
      // Asked again the next time the app connects.
      this.#connected = false;
    });
  }

  play(item: Item): void {
    const request = playRequestOf(item);
    if (request === null) return;
    const subtitle = item.subtitle ?? null;
    const names = item.artists.map((artist) => artist.name).join(', ');
    this.start(request, {
      title: item.title,
      subtitle: names === '' ? subtitle : names,
      artwork: item.thumbnail ?? null,
    });
  }

  start(request: PlayRequest, chosen: Chosen): void {
    const key = requestKey(request);
    // A second click on what is already on its way changes nothing.
    if (this.#snapshot.pending?.key === key) return;
    this.#set({ pending: { ...chosen, key, seen: false } });
    this.#limitStart();
    const failed = (reason: Failure): void => {
      if (this.#snapshot.pending?.key !== key) return;
      this.#clearPending();
      this.notify(failures[reason]);
    };
    commands.playerPlay(request).then(
      (reply) => {
        if (reply.kind === 'failed') failed(reply.reason);
      },
      () => {
        failed('unexpected');
      },
    );
  }

  /** A short message over the bar, such as that a link was copied. */
  notify(notice: string): void {
    window.clearTimeout(this.#noticeTimer);
    this.#noticeTimer = window.setTimeout(() => {
      this.#set({ notice: null });
    }, NOTICE_TIME);
    this.#set({ notice });
  }

  command(command: Command): void {
    // Pause while something is starting cancels the start.
    if (command.kind === 'pause' || (command.kind === 'toggle' && this.#isStarting())) {
      this.#clearPending();
    }
    commands.playerCommand(command).catch(() => {
      this.notify(failures.unexpected);
    });
  }

  #isStarting(): boolean {
    return this.#snapshot.pending !== null || (this.#snapshot.view?.starting ?? null) !== null;
  }

  #update(view: View): void {
    const before = this.#snapshot.view?.problem?.number ?? 0;
    const problem = view.problem ?? null;
    let { pending } = this.#snapshot;
    if (pending !== null) {
      const starting = (view.starting ?? null) !== null;
      if (starting) pending = { ...pending, seen: true };
      else if (pending.seen) pending = null;
    }
    if (problem !== null && problem.number !== before && this.#snapshot.view !== null) {
      pending = null;
      this.notify(problems[problem.kind]);
    }
    if (pending === null) window.clearTimeout(this.#startTimer);
    this.#set({ view, pending });
  }

  #limitStart(): void {
    window.clearTimeout(this.#startTimer);
    this.#startTimer = window.setTimeout(() => {
      if (this.#snapshot.pending === null) return;
      // An advertisement before the track is not a failed start.
      if (this.#snapshot.view?.ad === true) {
        this.#limitStart();
        return;
      }
      this.command({ kind: 'pause' });
      this.notify(didNotStart);
    }, START_LIMIT);
  }

  #clearPending(): void {
    window.clearTimeout(this.#startTimer);
    this.#set({ pending: null });
  }

  #set(change: Partial<PlayerSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...change };
    for (const listener of this.#listeners) listener();
  }
}
