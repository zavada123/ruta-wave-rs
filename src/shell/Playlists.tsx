import { Heart, ListMusic, Pin } from 'lucide-react';
import type { ReactElement } from 'react';

import type { Item } from '../bindings';
import { Artwork } from '../catalog/Artwork';
import { pageOf } from '../catalog/items';
import { useOpen, type OpenPage } from '../catalog/open';
import { isLiked, likedMusic } from '../library/liked';
import { useContextMenu } from '../menu/context';
import { sidebar } from '../library/source';
import type { PlaylistEdits } from '../playlists/edits';
import { useSidebarPlaylists, type SidebarStore } from '../playlists/useSidebarPlaylists';

interface Props {
  readonly store: SidebarStore;
  readonly edits: PlaylistEdits;
  /** The playlist on screen. */
  readonly selected: string | null;
}

function PlaylistRow({
  item,
  selected,
  onOpen,
}: {
  readonly item: Item;
  readonly selected: string | null;
  readonly onOpen: OpenPage;
}): ReactElement | null {
  const openMenu = useContextMenu();
  const page = pageOf(item);
  if (page === null) return null;
  const liked = isLiked(item);
  const subtitle = item.subtitle ?? null;
  const thumbnail = item.thumbnail ?? null;
  return (
    <li>
      <button
        type="button"
        className="playlist-row"
        title={item.title}
        aria-current={page.browseId === selected ? 'page' : undefined}
        onClick={() => {
          onOpen(page, item.title);
        }}
        onContextMenu={(event) => {
          openMenu({ item, place: 'sidebarPlaylist' }, event);
        }}
      >
        {liked ? (
          <span className="playlist-thumb">
            <Heart aria-hidden />
          </span>
        ) : thumbnail === null ? (
          <span className="playlist-thumb">
            <ListMusic aria-hidden />
          </span>
        ) : (
          <span className="playlist-thumb">
            <Artwork src={thumbnail} round={false} />
          </span>
        )}
        <span className="playlist-text">
          <span className="playlist-title">{item.title}</span>
          {liked ? (
            <span className="playlist-subtitle">
              <Pin aria-hidden />
              Створено автоматично
            </span>
          ) : (
            subtitle !== null && <span className="playlist-subtitle">{subtitle}</span>
          )}
        </span>
      </button>
    </li>
  );
}

/** The account's playlists, the liked songs always first. */
export function Playlists({ store, edits, selected }: Props): ReactElement {
  const state = useSidebarPlaylists(store, edits);
  const onOpen = useOpen();
  if (state.status === 'loading') {
    return (
      <div className="skeleton" role="status" aria-label="Завантаження плейлистів">
        {[0, 1, 2].map((row) => (
          <span key={row} className="bone bone-row-thin" aria-hidden />
        ))}
      </div>
    );
  }
  if (state.status === 'failed') {
    return (
      <div className="card" role="alert">
        <p>Не вдалося завантажити плейлисти</p>
        <button
          type="button"
          className="pill"
          onClick={() => {
            store.reload(sidebar);
          }}
        >
          Повторити
        </button>
      </div>
    );
  }
  const items = [likedMusic(state.data), ...state.data.filter((item) => !isLiked(item))];
  return (
    <ul className="playlists" aria-label="Плейлисти">
      {items.map((item) => (
        <PlaylistRow
          key={pageOf(item)?.browseId ?? item.title}
          item={item}
          selected={selected}
          onOpen={onOpen}
        />
      ))}
    </ul>
  );
}
