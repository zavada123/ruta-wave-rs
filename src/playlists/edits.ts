import {
  commands,
  type Failure,
  type Item,
  type PlaylistChanges,
  type PlaylistDraft,
  type PlaylistMove,
  type PlaylistRow,
} from '../bindings';
import type { Reorder } from '../entity/rows';
import { plural } from '../plural';
import type { Notices } from '../shell/notices';
import type { EditablePlaylist } from './editable';
import type { Details } from './PlaylistDialog';

/** Most tracks one request takes; Rust has the same limit. */
const MOST = 500;

export type Creation =
  | { readonly kind: 'created'; readonly playlist: EditablePlaylist }
  /** It may be there: asking again could make a second one. */
  | { readonly kind: 'mayExist' }
  | { readonly kind: 'failed' }
  /** The account changed while it was being made. */
  | { readonly kind: 'discarded' };

/** Only what differs is sent; `null` leaves a thing as it is. */
export function changesOf(before: Details, after: Details): PlaylistChanges {
  const title = after.title.trim();
  return {
    title: title === before.title ? null : title,
    description: after.description === before.description ? null : after.description,
    privacy: after.privacy === before.privacy ? null : after.privacy,
  };
}

/** A row on its way out, and the place of the row that followed it. */
export interface Removal {
  readonly row: PlaylistRow;
  readonly successor: string | null;
}

/**
 * The place made for each old one. The site answers in the order asked; when it left some out,
 * they are told apart by their tracks, and one missing is a failure.
 */
function placesMade(
  old: readonly PlaylistRow[],
  made: readonly PlaylistRow[],
): ReadonlyMap<string, string> {
  const left = [...made];
  return new Map(
    old.map(({ setVideoId, videoId }) => {
      const at = made.length === old.length ? 0 : left.findIndex((row) => row.videoId === videoId);
      const [place] = at === -1 ? [] : left.splice(at, 1);
      if (place === undefined) throw new Error('not added');
      return [setVideoId, place.setVideoId];
    }),
  );
}

/** What a page shows of a playlist, so that a change is seen at once. */
export interface ListView {
  readonly hide: () => void;
  /** Puts the rows back; `places` names each old place as the site names it now. */
  readonly show: (places: ReadonlyMap<string, string>) => void;
}

/** A card for a playlist just made, until the site's own lists have it. */
function cardOf(playlistId: string, title: string): Item {
  return {
    target: {
      kind: 'playlist',
      page: { browseId: `VL${playlistId}`, params: null },
      playlistId,
    },
    title,
    subtitle: null,
    artists: [],
    album: null,
    thumbnail: null,
    explicit: false,
    duration: null,
    rank: null,
    stripe: null,
    available: true,
    description: null,
    played: null,
    setVideoId: null,
  };
}

/** What the account changes in its playlists, and what is said about it. */
export class PlaylistEdits {
  readonly #notices: Notices;
  /**
   * Has the lists and pages that show a playlist ask for it again; `shown` says that its own
   * page shows the change already.
   */
  readonly #changed: (playlistId: string, shown?: boolean) => void;
  /** Counts accounts, so that nothing of one reaches the next. */
  #account = 0;
  /** The playlists made here, newest first. */
  #made: readonly Item[] = [];
  readonly #listeners = new Set<() => void>();

  constructor(notices: Notices, changed: (playlistId: string, shown?: boolean) => void) {
    this.#notices = notices;
    this.#changed = changed;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): readonly Item[] => this.#made;

  add(videoIds: readonly string[], playlist: EditablePlaylist): void {
    const account = this.#account;
    const { playlistId, title } = playlist;
    const refused = (reason: Failure): void => {
      this.#notices.show(
        reason === 'sessionEnded'
          ? 'Ваш сеанс завершився. Увійдіть знову.'
          : `Не вдалося додати до «${title}»`,
      );
    };
    commands.playlistAdd(playlistId, videoIds.slice(0, MOST)).then(
      (reply) => {
        if (account !== this.#account) return;
        if (reply.kind === 'failed') {
          refused(reply.reason);
          return;
        }
        const { rows } = reply;
        if (rows.length === 0) {
          this.#notices.show(`Вже в «${title}»`);
          return;
        }
        this.#changed(playlistId);
        this.#notices.show(`Додано до «${title}»`, {
          undo: () => {
            this.#takeOut(playlistId, rows, account);
          },
          // It is done already: closing the message only ends the chance to take it back.
          commit: () => undefined,
        });
      },
      () => {
        if (account === this.#account) refused('unexpected');
      },
    );
  }

  /** Whether it is saved now: the form stays open otherwise. */
  async update(playlistId: string, before: Details, after: Details): Promise<boolean> {
    const account = this.#account;
    const changes = changesOf(before, after);
    if (Object.values(changes).every((change) => change === null)) return true;
    const reply = await commands
      .playlistEdit(playlistId, changes)
      .catch(() => ({ kind: 'failed' }) as const);
    if (account !== this.#account) return false;
    if (reply.kind === 'failed') {
      this.#notices.show('Не вдалося оновити плейлист');
      return false;
    }
    this.#changed(playlistId);
    this.#notices.show('Плейлист оновлено', {
      undo: () => {
        const now = { ...after, title: after.title.trim() };
        if (account === this.#account) void this.update(playlistId, now, before);
      },
      commit: () => undefined,
    });
    return true;
  }

  /** Takes rows out, seen at once. */
  remove(playlistId: string, going: readonly Removal[], view: ListView): void {
    const account = this.#account;
    const taken = going.slice(0, MOST);
    const refused = (): void => {
      if (account !== this.#account) return;
      view.show(new Map());
      this.#notices.show('Не вдалося оновити плейлист');
    };
    view.hide();
    commands
      .playlistRemove(
        playlistId,
        taken.map(({ row }) => row),
      )
      .then((reply) => {
        if (account !== this.#account) return;
        if (reply.kind === 'failed') {
          refused();
          return;
        }
        this.#changed(playlistId, true);
        const count = taken.length > 1 ? `${String(taken.length)} ` : '';
        this.#notices.show(`Видалено ${count}з плейлиста`, {
          undo: () => {
            void this.#putBack(playlistId, taken, view, account);
          },
          commit: () => undefined,
        });
      }, refused);
  }

  /** Puts one suggested track at the end; `added` gets its place, `null` when it was there. */
  append(playlistId: string, videoId: string, added: (setVideoId: string | null) => void): void {
    const account = this.#account;
    const failed = (): void => {
      if (account === this.#account) this.#notices.show('Не вдалося додати до плейлиста');
    };
    commands.playlistAdd(playlistId, [videoId]).then((reply) => {
      if (account !== this.#account) return;
      if (reply.kind === 'failed') {
        failed();
        return;
      }
      const row = reply.rows.find((made) => made.videoId === videoId);
      added(row?.setVideoId ?? null);
      if (row === undefined) {
        this.#notices.show('Вже в цьому плейлисті');
        return;
      }
      this.#changed(playlistId, true);
      this.#notices.show('Додано до плейлиста');
    }, failed);
  }

  /** Changes the order of rows, seen at once. `apply` shows moves on the page. */
  move(
    playlistId: string,
    { moves, back }: Reorder,
    apply: (moves: readonly PlaylistMove[]) => void,
  ): void {
    const account = this.#account;
    const revert = (): void => {
      // Without the way back the page is asked for again.
      if (back === null) this.#changed(playlistId);
      else apply(back);
    };
    const refused = (): void => {
      if (account !== this.#account) return;
      revert();
      this.#notices.show('Не вдалося оновити плейлист');
    };
    apply(moves);
    commands.playlistMove(playlistId, moves).then((reply) => {
      if (account !== this.#account) return;
      if (reply.kind === 'failed') {
        refused();
        return;
      }
      this.#changed(playlistId, true);
      const said =
        moves.length === 1
          ? 'Переміщено в плейлисті'
          : `Переміщено ${String(moves.length)} ${plural(moves.length, 'пісню', 'пісні', 'пісень')}`;
      this.#notices.show(
        said,
        back === null
          ? undefined
          : {
              undo: () => {
                this.#moveBack(playlistId, moves, back, apply, account);
              },
              commit: () => undefined,
            },
      );
    }, refused);
  }

  #moveBack(
    playlistId: string,
    moves: readonly PlaylistMove[],
    back: PlaylistMove[],
    apply: (moves: readonly PlaylistMove[]) => void,
    account: number,
  ): void {
    if (account !== this.#account) return;
    const failed = (): void => {
      if (account !== this.#account) return;
      apply(moves);
      this.#notices.show('Не вдалося скасувати');
    };
    apply(back);
    commands.playlistMove(playlistId, back).then((reply) => {
      if (account !== this.#account) return;
      if (reply.kind === 'failed') failed();
      else this.#changed(playlistId, true);
    }, failed);
  }

  async create(draft: PlaylistDraft): Promise<Creation> {
    const account = this.#account;
    const reply = await commands
      .playlistCreate({ ...draft, videoIds: draft.videoIds.slice(0, MOST) })
      // Without an answer there is no telling what Rust got to.
      .catch(() => ({ kind: 'failed', reason: 'unexpected', mayExist: true }) as const);
    if (account !== this.#account) return { kind: 'discarded' };
    if (reply.kind === 'failed') {
      if (!reply.mayExist) {
        this.#notices.show('Не вдалося створити плейлист');
        return { kind: 'failed' };
      }
      this.#changed('');
      this.#notices.show('Плейлист, імовірно, створено');
      return { kind: 'mayExist' };
    }
    const { playlistId } = reply;
    const title = draft.title.trim();
    this.#made = [cardOf(playlistId, title), ...this.#made];
    this.#publish();
    this.#changed(playlistId);
    return { kind: 'created', playlist: { playlistId, title } };
  }

  clear(): void {
    this.#account += 1;
    this.#made = [];
    this.#publish();
  }

  #takeOut(playlistId: string, rows: PlaylistRow[], account: number): void {
    if (account !== this.#account) return;
    const failed = (): void => {
      if (account === this.#account) this.#notices.show('Не вдалося скасувати');
    };
    commands.playlistRemove(playlistId, rows).then((reply) => {
      if (reply.kind === 'failed') failed();
      else if (account === this.#account) this.#changed(playlistId);
    }, failed);
  }

  /** The site adds at the end only: the tracks go back in two steps. */
  async #putBack(
    playlistId: string,
    taken: readonly Removal[],
    view: ListView,
    account: number,
  ): Promise<void> {
    if (account !== this.#account) return;
    try {
      const added = await commands.playlistAdd(
        playlistId,
        taken.map(({ row }) => row.videoId),
      );
      if (added.kind !== 'added') throw new Error('not added');
      const places = placesMade(
        taken.map(({ row }) => row),
        added.rows,
      );
      // From the last up: a row is moved in front of one that stands where it should. One that
      // was last is at the end already.
      const moves = taken.toReversed().flatMap(({ row, successor }) => {
        const setVideoId = places.get(row.setVideoId);
        if (successor === null || setVideoId === undefined) return [];
        return [{ setVideoId, successor: places.get(successor) ?? successor }];
      });
      if (moves.length > 0) {
        const moved = await commands.playlistMove(playlistId, moves);
        if (moved.kind === 'failed') throw new Error('not moved');
      }
      if (account !== this.#account) return;
      view.show(places);
      this.#changed(playlistId, true);
    } catch {
      if (account !== this.#account) return;
      this.#notices.show('Не вдалося скасувати');
      // The page is asked for again, to show where the tracks ended up.
      this.#changed(playlistId);
    }
  }

  #publish(): void {
    for (const listener of this.#listeners) listener();
  }
}
