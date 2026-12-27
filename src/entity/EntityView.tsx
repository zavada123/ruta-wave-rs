import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';

import type { BrowseTarget, Entity, Item, Shelf } from '../bindings';
import { itemKey, type EntityKind } from '../catalog/items';
import { useOpen } from '../catalog/open';
import type { PageStore } from '../catalog/pageStore';
import { ShelfView } from '../catalog/ShelfView';
import { LoadError, MoreFooter, Skeleton } from '../catalog/states';
import { usePage } from '../catalog/usePage';
import { likedBrowseId } from '../library/liked';
import { usePlayerStore } from '../player/context';
import { requestOfWatch } from '../player/items';
import { usePlaylistPrompts } from '../playlists/context';
import { ConfirmDialog } from '../shell/ConfirmDialog';
import { ArtistView } from './ArtistView';
import { EpisodeRow } from './EpisodeRow';
import { FilterField } from './FilterField';
import { Header, type PagePlayback } from './Header';
import { shareUrl } from './links';
import { everyTrack, recounted, unliked } from './rating';
import { inFrontOf, moved, reorderOf, without } from './rows';
import type { EntityData } from './source';
import { SelectionTip } from '../selection/SelectionTip';
import { Suggestions } from './Suggestions';
import { TrackList } from './TrackList';
import { t } from '../i18n';

const unavailable: Readonly<Record<EntityKind, string>> = {
  album: t('Цей альбом недоступний'),
  artist: t('Цей виконавець недоступний'),
  playlist: t('Цей плейлист недоступний'),
  podcast: t('Цей подкаст недоступний'),
};

const failed: Readonly<Record<EntityKind, string>> = {
  album: t('Не вдалося завантажити альбом'),
  artist: t('Не вдалося завантажити виконавця'),
  playlist: t('Не вдалося завантажити плейлист'),
  podcast: t('Не вдалося завантажити подкаст'),
};

type Store = PageStore<BrowseTarget, EntityData>;

function Shelves({ shelves }: { readonly shelves: readonly Shelf[] }): ReactElement {
  const open = useOpen();
  return (
    <>
      {shelves.map((shelf, index) => {
        const more = shelf.more ?? null;
        return (
          <ShelfView
            key={`${String(index)}-${shelf.title ?? ''}`}
            shelf={shelf}
            onMore={
              more === null
                ? null
                : () => {
                    open(more, shelf.title ?? '');
                  }
            }
          />
        );
      })}
    </>
  );
}

/** How rows of one's own playlist are taken out, on the page and on the site. */
function useRemoval(store: Store, target: BrowseTarget, rows: readonly Item[]) {
  const { removeTracks } = usePlaylistPrompts();
  return (items: readonly Item[]): void => {
    const going = items.flatMap((item) => {
      const setVideoId = item.setVideoId ?? null;
      if (setVideoId === null || item.target.kind !== 'song') return [];
      const at = rows.findIndex((row) => row.setVideoId === setVideoId);
      const successor = rows[at + 1]?.setVideoId ?? null;
      return [{ item, row: { videoId: item.target.videoId, setVideoId }, successor }];
    });
    if (going.length === 0) return;
    const change = (next: (tracks: readonly Item[]) => readonly Item[]): void => {
      store.update(target, (data) =>
        data.entity.kind === 'playlist'
          ? { ...data, entity: { ...data.entity, tracks: [...next(data.entity.tracks)] } }
          : data,
      );
    };
    // What the rows are called now: putting them back gives them new places.
    let names: ReadonlyMap<string, string> = new Map();
    const named = (setVideoId: string): string => names.get(setVideoId) ?? setVideoId;
    removeTracks(target.browseId.replace(/^VL/, ''), going, {
      hide: () => {
        change((tracks) =>
          going.reduce<readonly Item[]>(
            (left, { row }) => without(left, named(row.setVideoId)),
            tracks,
          ),
        );
      },
      show: (places) => {
        names = places;
        const placed = named;
        // From the last up, so that a row's successor is back before the row is.
        change((tracks) =>
          going.toReversed().reduce<readonly Item[]>((shown, { item, row, successor }) => {
            const back = { ...item, setVideoId: placed(row.setVideoId) };
            return inFrontOf(shown, back, successor === null ? null : placed(successor));
          }, tracks),
        );
      },
    });
  };
}

/** How rows of one's own playlist change places. */
function useReorder(store: Store, target: BrowseTarget, rows: readonly Item[], complete: boolean) {
  const { moveTracks } = usePlaylistPrompts();
  return (moving: readonly string[], before: string | null): void => {
    const reorder = reorderOf(rows, moving, before, complete);
    if (reorder === null) return;
    moveTracks(target.browseId.replace(/^VL/, ''), reorder, (moves) => {
      store.update(target, (data) =>
        data.entity.kind === 'playlist'
          ? { ...data, entity: { ...data.entity, tracks: moved(data.entity.tracks, moves) } }
          : data,
      );
    });
  };
}

/** Says that a song left the liked ones while their page was open, and can take that back. */
function useLeftLiked(liked: boolean, gone: readonly Item[]): void {
  const player = usePlayerStore();
  const seen = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    if (!liked) return;
    const now = new Set(
      gone.flatMap(({ target }) => (target.kind === 'song' ? [target.videoId] : [])),
    );
    // What had left before the page was opened is not news.
    const before = seen.current;
    seen.current = now;
    if (before === null) return;
    const left = [...now].find((videoId) => !before.has(videoId));
    if (left === undefined) return;
    const rating = player.ratings.get(left) ?? 'indifferent';
    player.notices.show(t('Видалено з вподобаної музики'), {
      undo: () => {
        player.ratings.rate(left, 'like');
      },
      redo: () => {
        player.ratings.rate(left, rating);
      },
      commit: () => undefined,
    });
  });
}

/** What stands where an album or a playlist has no tracks. */
function EmptyTracks({
  album,
  own,
}: {
  readonly album: boolean;
  readonly own: boolean;
}): ReactElement {
  if (album) return <p className="empty-note">{t('У цьому альбомі немає доступних пісень')}</p>;
  if (own) return <p className="empty-note">{t('У цьому плейлисті ще немає пісень')}</p>;
  return (
    <div className="empty-note">
      <p>{t('Цей плейлист порожній')}</p>
      <p>{t('Додані до нього пісні з’являться тут.')}</p>
    </div>
  );
}

/** An album or a playlist: the header, then tracks that can be filtered. */
function Tracks({
  store,
  target,
  entity,
  filter,
  onFilter,
}: {
  readonly store: Store;
  readonly target: BrowseTarget;
  readonly entity: Extract<Entity, { kind: 'album' | 'playlist' }>;
  readonly filter: string;
  readonly onFilter: (filter: string) => void;
}): ReactElement {
  const { header } = entity;
  const player = usePlayerStore();
  const chosen = useSyncExternalStore(player.ratings.subscribe, player.ratings.snapshot);
  const liked = target.browseId === likedBrowseId;
  // A song no longer liked stays in the page's data, to be back in its place if liked again.
  const gone = liked ? entity.tracks.filter((track) => unliked(track, chosen)) : [];
  const tracks = gone.length === 0 ? entity.tracks : entity.tracks.filter((t) => !gone.includes(t));
  useLeftLiked(liked, gone);
  const [confirming, setConfirming] = useState(false);
  const remove = useRemoval(store, target, entity.tracks);
  const complete = entity.kind !== 'playlist' || (entity.continuation ?? null) === null;
  const reorder = useReorder(store, target, entity.tracks, complete);
  const { editDetails } = usePlaylistPrompts();
  const own = entity.kind === 'playlist' && entity.owned;
  const edit = own
    ? () => {
        editDetails(target.browseId.replace(/^VL/, ''), {
          title: header.title,
          description: header.description ?? '',
          privacy: entity.privacy ?? null,
        });
      }
    : undefined;
  const play =
    requestOfWatch(header.play) ??
    (entity.kind === 'playlist'
      ? requestOfWatch({ playlistId: target.browseId.replace(/^VL/, '') })
      : null);
  const playback: PagePlayback = {
    play,
    shuffle: requestOfWatch(header.shuffle) ?? play,
    playlistId: header.play?.playlistId ?? (play?.kind === 'list' ? play.playlistId : null),
    episodes: [],
  };
  const album = entity.kind === 'album';
  const item: Item = {
    target: {
      kind: album ? 'album' : 'playlist',
      page: target,
      playlistId: playback.playlistId,
    },
    title: header.title,
    artists: [],
    thumbnail: header.thumbnail ?? null,
    explicit: header.explicit,
    available: true,
  };
  function rateAll(rating: 'like' | 'dislike'): void {
    const more = entity.kind === 'playlist' ? (entity.continuation ?? null) : null;
    player.ratings.rateAll(rating, () => everyTrack(tracks, more));
  }
  const details = header.details ?? null;
  return (
    <>
      <Header
        header={{
          ...header,
          details: details === null ? null : recounted(details, gone.length),
          // The liked songs are every account's own: there is nothing to keep or give up.
          bookmark: liked ? null : (header.bookmark ?? null),
        }}
        playback={playback}
        share={shareUrl(target, entity)}
        menu={item}
        onEdit={edit}
        // Only the whole list: a filtered one would leave it unclear what gets rated.
        onRateAll={
          filter.trim() === ''
            ? (rating) => {
                // Dislikes replace likes, which cannot be got back.
                if (rating === 'dislike') setConfirming(true);
                else rateAll(rating);
              }
            : undefined
        }
      >
        <FilterField value={filter} onChange={onFilter} />
      </Header>
      {tracks.length > 1 && <SelectionTip />}
      <TrackList
        items={tracks}
        density={album ? 'numbered' : 'detailed'}
        art={!album || tracks.some((track) => (track.thumbnail ?? null) !== null)}
        filter={filter}
        onRemove={own ? remove : undefined}
        reorder={
          // Places are told apart only in the whole list, as it stands.
          own && filter.trim() === ''
            ? { playlistId: target.browseId.replace(/^VL/, ''), move: reorder }
            : undefined
        }
      />
      {confirming && (
        <ConfirmDialog
          title={t('Поставити «Не подобається» всім пісням?')}
          message={t('Ваші вподобання цих пісень буде замінено. Це не можна скасувати.')}
          confirm={t('Не подобається все')}
          onConfirm={() => {
            setConfirming(false);
            rateAll('dislike');
          }}
          onClose={() => {
            setConfirming(false);
          }}
        />
      )}
      {tracks.length === 0 && <EmptyTracks album={album} own={own} />}
    </>
  );
}

function Episodes({
  target,
  entity,
}: {
  readonly target: BrowseTarget;
  readonly entity: Extract<Entity, { kind: 'podcast' }>;
}): ReactElement {
  const { header, episodes } = entity;
  const latest = episodes.find((episode: Item) => episode.available);
  const playback: PagePlayback = {
    play:
      latest?.target.kind === 'episode'
        ? { kind: 'episode', videoId: latest.target.videoId }
        : null,
    shuffle: null,
    playlistId: null,
    episodes,
  };
  return (
    <>
      <Header header={header} playback={playback} podcast share={shareUrl(target, entity)} />
      <ul className="rows">
        {episodes.map((episode, index) => (
          <EpisodeRow key={itemKey(episode, index)} item={episode} />
        ))}
      </ul>
      {episodes.length === 0 && (
        <p className="empty-note">{t('У цьому подкасті немає епізодів')}</p>
      )}
    </>
  );
}

function Loaded({
  store,
  target,
  data,
  next,
  more,
}: {
  readonly store: Store;
  readonly target: BrowseTarget;
  readonly data: EntityData;
  readonly next: string | null;
  readonly more: 'idle' | 'loading' | 'failed';
}): ReactElement {
  const [filter, setFilter] = useState('');
  const { entity, related } = data;
  // A filter looks through the whole list, so the rest of it is fetched.
  const fetchAll =
    filter.trim() !== '' &&
    entity.kind === 'playlist' &&
    (entity.continuation ?? null) !== null &&
    more === 'idle';
  useEffect(() => {
    if (fetchAll) store.loadMore(target);
  }, [fetchAll, store, target, next]);

  return (
    <>
      {entity.kind === 'artist' && <ArtistView artist={entity.artist} target={target} />}
      {(entity.kind === 'album' || entity.kind === 'playlist') && (
        <Tracks
          store={store}
          target={target}
          entity={entity}
          filter={filter}
          onFilter={setFilter}
        />
      )}
      {entity.kind === 'album' && <Shelves shelves={entity.shelves} />}
      {entity.kind === 'podcast' && <Episodes target={target} entity={entity} />}
      {entity.kind === 'playlist' && entity.owned ? (
        related.map((shelf, index) => {
          const key = `${String(index)}-${shelf.title ?? ''}`;
          return shelf.items.some((item) => item.target.kind === 'song') ? (
            <Suggestions key={key} store={store} target={target} shelf={shelf} />
          ) : (
            <Shelves key={key} shelves={[shelf]} />
          );
        })
      ) : (
        <Shelves shelves={related} />
      )}
      <MoreFooter
        next={next}
        state={more}
        onMore={() => {
          store.loadMore(target);
        }}
      />
    </>
  );
}

interface Props {
  readonly store: Store;
  readonly target: BrowseTarget;
  readonly kind: EntityKind;
  readonly onBack: () => void;
}

/** The page of an album, an artist, a playlist or a show. */
export function EntityView({ store, target, kind, onBack }: Props): ReactElement {
  const state = usePage(store, target);
  if (state.status === 'loading') return <Skeleton />;
  if (state.status === 'failed') {
    return state.reason === 'unavailable' ? (
      <div className="guest" role="alert">
        <h2>{unavailable[kind]}</h2>
        <button type="button" className="pill prominent" onClick={onBack}>
          {t('Назад')}
        </button>
      </div>
    ) : (
      <LoadError
        title={failed[kind]}
        reason={state.reason}
        onRetry={() => {
          store.reload(target);
        }}
      />
    );
  }
  return (
    <div className="entity" data-kind={kind}>
      <Loaded store={store} target={target} data={state.data} next={state.next} more={state.more} />
    </div>
  );
}
