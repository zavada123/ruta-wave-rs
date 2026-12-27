import {
  commands,
  type Failure,
  type Item,
  type PlaylistDraft,
  type PlaylistRow,
} from '../bindings';
import type { Notices } from '../shell/notices';
import type { EditablePlaylist } from './editable';

/** Most tracks one request takes; Rust has the same limit. */
const MOST = 500;

export type Creation =
  | { readonly kind: 'created'; readonly playlist: EditablePlaylist }
  /** It may be there: asking again could make a second one. */
  | { readonly kind: 'mayExist' }
  | { readonly kind: 'failed' }
  /** The account changed while it was being made. */
  | { readonly kind: 'discarded' };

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
  };
}

/** What the account changes in its playlists, and what is said about it. */
export class PlaylistEdits {
  readonly #notices: Notices;
  /** Has the lists and pages that show a playlist ask for it again. */
  readonly #changed: (playlistId: string) => void;
  /** Counts accounts, so that nothing of one reaches the next. */
  #account = 0;
  /** The playlists made here, newest first. */
  #made: readonly Item[] = [];
  readonly #listeners = new Set<() => void>();

  constructor(notices: Notices, changed: (playlistId: string) => void) {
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

  #publish(): void {
    for (const listener of this.#listeners) listener();
  }
}
