import { Channel } from '@tauri-apps/api/core';

import { commands } from '../bindings';
import type {
  Command,
  EnqueueRequest,
  Failure,
  Item,
  PlayRequest,
  ProblemKind,
  Queue,
  QueueEvent,
  VideoId,
  View,
} from '../bindings';
import type { Drag } from '../drag/payload';
import { requestOfDrag } from '../drag/requests';
import { Notices } from '../shell/notices';
import { playRequestOf, requestKey } from './items';
import { Ratings } from './ratings';
import { t } from '../i18n';

/** How long a start may take before it is given up. */
export const START_LIMIT = 20_000;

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
}

const didNotStart = t('Відтворення не почалося. Спробуйте ще раз');

const problems: Readonly<Record<ProblemKind, string>> = {
  unavailable: t('Цей трек недоступний'),
  timeout: didNotStart,
  unwanted: t('Далі лише пісні з чорного списку або з «Не подобається»'),
};

const notAdded = t('Не вдалося додати до черги');

/** What to say about a change of the queue. */
function queueNotice(event: QueueEvent): string {
  switch (event.kind) {
    case 'added': {
      if (event.added === event.total)
        return event.next ? t('Гратиме наступним') : t('Додано до черги');
      const part = t('перші {added} з {total} пісень', {
        added: event.added,
        total: event.total,
      });
      return event.next
        ? t('Далі гратимуть {part}', { part })
        : t('До черги додано {part}', { part });
    }
    case 'addFailed':
      return notAdded;
    case 'removed':
      return t('Видалено з черги');
    case 'moved':
      return t('Переміщено в черзі');
  }
}

/** How an item is named on the bar while it is on its way. */
export function chosenOf(item: Item): Chosen {
  const names = item.artists.map((artist) => artist.name).join(', ');
  return {
    title: item.title,
    subtitle: names === '' ? (item.subtitle ?? null) : names,
    artwork: item.thumbnail ?? null,
  };
}

const failures: Readonly<Record<Failure, string>> = {
  network: t('Не вдалося підключитися до YouTube Music'),
  unavailable: t('Цей трек недоступний'),
  sessionEnded: t('Ваш сеанс завершився. Увійдіть знову.'),
  rateLimited: t('YouTube Music обмежує запити, спробуйте пізніше'),
  unexpected: didNotStart,
};

/** The player as the interface knows it: what Rust reports, and what was just chosen. */
export class PlayerStore {
  /** The messages over the bar. */
  readonly notices = new Notices();
  /** What was rated since the app started. */
  readonly ratings = new Ratings(this.notices);
  #snapshot: PlayerSnapshot = {
    view: null,
    queue: { offset: 0, entries: [] },
    pending: null,
  };
  readonly #listeners = new Set<() => void>();
  #startTimer: number | undefined;
  #connected = false;
  /** The move just asked for, and the one that takes it back. */
  #moved: Command | null = null;
  #moveBack: Command | null = null;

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
    if (request !== null) this.start(request, chosenOf(item));
  }

  /** Adds to the queue; the state says how it went once the page has done it. */
  enqueue(request: EnqueueRequest, next: boolean): void {
    commands.playerEnqueue(request, next).then(
      (reply) => {
        if (reply.kind === 'failed') this.notify(notAdded);
      },
      () => {
        this.notify(notAdded);
      },
    );
  }

  /** Adds what was dropped on the queue or on the bar. */
  enqueueDrag(drag: Drag, next: boolean): void {
    requestOfDrag(drag).then(
      (request) => {
        if (request === null) this.notify(notAdded);
        else this.enqueue(request, next);
      },
      () => {
        this.notify(notAdded);
      },
    );
  }

  copyLink(url: string): void {
    navigator.clipboard.writeText(url).then(
      () => {
        this.notify(t('Посилання скопійовано'));
      },
      () => {
        this.notify(t('Не вдалося скопіювати посилання'));
      },
    );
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
    this.notices.show(notice);
  }

  command(command: Command): void {
    // Pause while something is starting cancels the start. A start that a call holds is not
    // on its way: the same button plays it.
    if (command.kind === 'pause' || (command.kind === 'toggle' && this.#isStarting())) {
      this.#clearPending();
    }
    commands.playerCommand(command).catch(() => {
      this.notify(failures.unexpected);
    });
  }

  /** Takes a row of the queue to another place, with a way back once the page has done it. */
  move(from: number, videoId: VideoId, to: number): void {
    this.#moveBack = { kind: 'move', index: to, videoId, to: from };
    this.#moved = { kind: 'move', index: from, videoId, to };
    this.command(this.#moved);
  }

  #tellQueue(event: QueueEvent): void {
    if (event.kind !== 'moved') {
      this.notify(queueNotice(event));
      return;
    }
    const back = this.#moveBack;
    this.#moveBack = null;
    // A move that was taken back says nothing.
    if (back === null) return;
    const again = this.#moved;
    this.notices.show(queueNotice(event), {
      undo: () => {
        this.command(back);
      },
      ...(again && {
        redo: () => {
          this.command(again);
        },
      }),
      commit: () => undefined,
    });
  }

  #isStarting(): boolean {
    if (this.#snapshot.view?.held === true) return false;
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
    const change = view.queueChange ?? null;
    const last = this.#snapshot.view?.queueChange?.number ?? 0;
    if (change !== null && change.number !== last && this.#snapshot.view !== null) {
      this.#tellQueue(change.event);
    }
    // Rated in this window or in another one.
    const rated = view.rated ?? null;
    const song = view.song ?? null;
    if (rated !== null && song !== null && rated !== (this.#snapshot.view?.rated ?? null)) {
      this.ratings.learned(song.videoId, rated);
    }
    if (pending === null) window.clearTimeout(this.#startTimer);
    this.#set({ view, pending });
  }

  #limitStart(): void {
    window.clearTimeout(this.#startTimer);
    this.#startTimer = window.setTimeout(() => {
      if (this.#snapshot.pending === null) return;
      // An advertisement before the track is not a failed start, nor is waiting out a call.
      if (this.#snapshot.view?.ad === true || this.#snapshot.view?.held === true) {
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
