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
import type { Notices } from '../shell/notices';
import type { EditablePlaylist } from './editable';
import type { Details } from './PlaylistDialog';
import { plural, t } from '../i18n';

/** Most tracks one request takes; Rust has the same limit. */
const MOST = 500;

/** What a request that never answered is taken for. */
const lost = { kind: 'failed', reason: 'unexpected' } as const;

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
          ? t('Ваш сеанс завершився. Увійдіть знову.')
          : t('Не вдалося додати до «{title}»', { title }),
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
          this.#notices.show(t('Вже в «{title}»', { title }));
          return;
        }
        this.#changed(playlistId);
        // The places of the latest addition, once it has answered.
        let made: Promise<PlaylistRow[]> = Promise.resolve(rows);
        this.#notices.show(t('Додано до «{title}»', { title }), {
          undo: () => {
            made = made.then((places) => this.#takeOut(playlistId, places, account));
          },
          redo: () => {
            made = made.then(() => this.#addAgain(playlistId, videoIds, account));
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
  async update(playlistId: string, before: Details, after: Details, said = true): Promise<boolean> {
    const account = this.#account;
    const changes = changesOf(before, after);
    if (Object.values(changes).every((change) => change === null)) return true;
    const reply = await commands
      .playlistEdit(playlistId, changes)
      .catch(() => ({ kind: 'failed' }) as const);
    if (account !== this.#account) return false;
    if (reply.kind === 'failed') {
      this.#notices.show(t('Не вдалося оновити плейлист'));
      return false;
    }
    this.#changed(playlistId);
    if (!said) return true;
    const now = { ...after, title: after.title.trim() };
    this.#notices.show(t('Плейлист оновлено'), {
      undo: () => {
        if (account === this.#account) void this.update(playlistId, now, before, false);
      },
      redo: () => {
        if (account === this.#account) void this.update(playlistId, before, now, false);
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
      this.#notices.show(t('Не вдалося оновити плейлист'));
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
        const said =
          taken.length > 1
            ? t('Видалено {count} з плейлиста', { count: taken.length })
            : t('Видалено з плейлиста');
        // Each taking back gives the rows new places, which doing it again has to name.
        let places: Promise<ReadonlyMap<string, string>> = Promise.resolve(new Map());
        this.#notices.show(said, {
          undo: () => {
            places = places.then(() => this.#putBack(playlistId, taken, view, account));
          },
          redo: () => {
            places = places.then((named) =>
              this.#takeAgain(playlistId, taken, named, view, account),
            );
          },
          commit: () => undefined,
        });
      }, refused);
  }

  /** Puts one suggested track at the end; `added` gets its place, `null` when it was there. */
  append(playlistId: string, videoId: string, added: (setVideoId: string | null) => void): void {
    const account = this.#account;
    const failed = (): void => {
      if (account === this.#account) this.#notices.show(t('Не вдалося додати до плейлиста'));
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
        this.#notices.show(t('Вже в цьому плейлисті'));
        return;
      }
      this.#changed(playlistId, true);
      this.#notices.show(t('Додано до плейлиста'));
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
      this.#notices.show(t('Не вдалося оновити плейлист'));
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
          ? t('Переміщено в плейлисті')
          : plural(
              moves.length,
              [
                `Переміщено ${String(moves.length)} пісню`,
                `Переміщено ${String(moves.length)} пісні`,
                `Переміщено ${String(moves.length)} пісень`,
              ],
              [`Moved ${String(moves.length)} song`, `Moved ${String(moves.length)} songs`],
            );
      this.#notices.show(
        said,
        back === null
          ? undefined
          : {
              undo: () => {
                this.#moveAgain(playlistId, back, moves, apply, account);
              },
              redo: () => {
                this.#moveAgain(playlistId, moves, back, apply, account);
              },
              commit: () => undefined,
            },
      );
    }, refused);
  }

  /** Takes a change of order back, or makes it again; `revert` undoes `moves` on the page. */
  #moveAgain(
    playlistId: string,
    moves: readonly PlaylistMove[],
    revert: readonly PlaylistMove[],
    apply: (moves: readonly PlaylistMove[]) => void,
    account: number,
  ): void {
    if (account !== this.#account) return;
    const failed = (): void => {
      if (account !== this.#account) return;
      apply(revert);
      this.#notices.show(t('Не вдалося оновити плейлист'));
    };
    apply(moves);
    commands.playlistMove(playlistId, [...moves]).then((reply) => {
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
        this.#notices.show(t('Не вдалося створити плейлист'));
        return { kind: 'failed' };
      }
      this.#changed('');
      this.#notices.show(t('Плейлист, імовірно, створено'));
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

  async #takeOut(playlistId: string, rows: PlaylistRow[], account: number): Promise<[]> {
    if (account !== this.#account || rows.length === 0) return [];
    const reply = await commands.playlistRemove(playlistId, rows).catch(() => lost);
    if (account !== this.#account) return [];
    if (reply.kind === 'failed') this.#notices.show(t('Не вдалося скасувати'));
    else this.#changed(playlistId);
    return [];
  }

  async #addAgain(
    playlistId: string,
    videoIds: readonly string[],
    account: number,
  ): Promise<PlaylistRow[]> {
    if (account !== this.#account) return [];
    const reply = await commands.playlistAdd(playlistId, videoIds.slice(0, MOST)).catch(() => lost);
    if (account !== this.#account) return [];
    if (reply.kind === 'failed') {
      this.#notices.show(t('Не вдалося оновити плейлист'));
      return [];
    }
    this.#changed(playlistId);
    return reply.rows;
  }

  /** Takes out the rows that were put back, under the names they have now. */
  async #takeAgain(
    playlistId: string,
    taken: readonly Removal[],
    places: ReadonlyMap<string, string>,
    view: ListView,
    account: number,
  ): Promise<ReadonlyMap<string, string>> {
    if (account !== this.#account) return places;
    const rows = taken.map(({ row }) => ({
      videoId: row.videoId,
      setVideoId: places.get(row.setVideoId) ?? row.setVideoId,
    }));
    view.hide();
    const reply = await commands.playlistRemove(playlistId, rows).catch(() => lost);
    if (account !== this.#account) return places;
    if (reply.kind === 'failed') {
      view.show(places);
      this.#notices.show(t('Не вдалося оновити плейлист'));
    } else this.#changed(playlistId, true);
    return places;
  }

  /**
   * The site adds at the end only: the tracks go back in two steps. Answers the places they have
   * now, by the places they had at first.
   */
  async #putBack(
    playlistId: string,
    taken: readonly Removal[],
    view: ListView,
    account: number,
  ): Promise<ReadonlyMap<string, string>> {
    const none = new Map<string, string>();
    if (account !== this.#account) return none;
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
      if (account !== this.#account) return none;
      view.show(places);
      this.#changed(playlistId, true);
      return places;
    } catch {
      if (account !== this.#account) return none;
      this.#notices.show(t('Не вдалося скасувати'));
      // The page is asked for again, to show where the tracks ended up.
      this.#changed(playlistId);
      return none;
    }
  }

  #publish(): void {
    for (const listener of this.#listeners) listener();
  }
}
