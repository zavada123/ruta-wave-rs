import { useEffect, useState, type ReactElement } from 'react';

import type { BrowseTarget, Entity, Item, Shelf } from '../bindings';
import { itemKey, type EntityKind } from '../catalog/items';
import { useOpen } from '../catalog/open';
import type { PageStore } from '../catalog/pageStore';
import { ShelfView } from '../catalog/ShelfView';
import { LoadError, MoreFooter, Skeleton } from '../catalog/states';
import { usePage } from '../catalog/usePage';
import { usePlaylistPrompts } from '../playlists/context';
import { requestOfWatch } from '../player/items';
import { ArtistView } from './ArtistView';
import { EpisodeRow } from './EpisodeRow';
import { FilterField } from './FilterField';
import { Header, type PagePlayback } from './Header';
import { shareUrl } from './links';
import { inFrontOf, without } from './rows';
import type { EntityData } from './source';
import { TrackList } from './TrackList';

const unavailable: Readonly<Record<EntityKind, string>> = {
  album: 'Цей альбом недоступний',
  artist: 'Цей виконавець недоступний',
  playlist: 'Цей плейлист недоступний',
  podcast: 'Цей подкаст недоступний',
};

const failed: Readonly<Record<EntityKind, string>> = {
  album: 'Не вдалося завантажити альбом',
  artist: 'Не вдалося завантажити виконавця',
  playlist: 'Не вдалося завантажити плейлист',
  podcast: 'Не вдалося завантажити подкаст',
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

/** How a row of one's own playlist is taken out, on the page and on the site. */
function useRemoval(store: Store, target: BrowseTarget, rows: readonly Item[]) {
  const { removeTrack } = usePlaylistPrompts();
  return (item: Item): void => {
    const setVideoId = item.setVideoId ?? null;
    if (setVideoId === null || item.target.kind !== 'song') return;
    const at = rows.findIndex((row) => row.setVideoId === setVideoId);
    const successor = rows[at + 1]?.setVideoId ?? null;
    const change = (next: (tracks: readonly Item[]) => Item[]): void => {
      store.update(target, (data) =>
        data.entity.kind === 'playlist'
          ? { ...data, entity: { ...data.entity, tracks: next(data.entity.tracks) } }
          : data,
      );
    };
    removeTrack(
      target.browseId.replace(/^VL/, ''),
      { videoId: item.target.videoId, setVideoId },
      successor,
      {
        hide: () => {
          change((tracks) => without(tracks, setVideoId));
        },
        show: (place) => {
          change((tracks) => inFrontOf(tracks, { ...item, setVideoId: place }, successor));
        },
      },
    );
  };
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
  const { header, tracks } = entity;
  const remove = useRemoval(store, target, tracks);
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
  return (
    <>
      <Header
        header={header}
        playback={playback}
        share={shareUrl(target, entity)}
        menu={item}
        onEdit={edit}
      >
        <FilterField value={filter} onChange={onFilter} />
      </Header>
      <TrackList
        items={tracks}
        density={album ? 'numbered' : 'detailed'}
        art={!album || tracks.some((track) => (track.thumbnail ?? null) !== null)}
        filter={filter}
        onRemove={own ? remove : undefined}
      />
      {tracks.length === 0 && (
        <p className="empty-note">
          {album ? 'У цьому альбомі немає доступних пісень' : 'Цей плейлист порожній'}
        </p>
      )}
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
      {episodes.length === 0 && <p className="empty-note">У цьому подкасті немає епізодів</p>}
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
      <Shelves shelves={related} />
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
          Назад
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
