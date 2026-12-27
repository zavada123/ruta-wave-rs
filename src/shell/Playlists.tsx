import { Heart, ListMusic, Pin } from 'lucide-react';
import { useEffect, useState, type ReactElement } from 'react';

import type { Item } from '../bindings';
import { Artwork } from '../catalog/Artwork';
import { pageOf } from '../catalog/items';
import { useOpen, type OpenPage } from '../catalog/open';
import { DRAG } from '../drag/payload';
import { useDropTarget } from '../drag/useDropTarget';
import { isLiked, likedBrowseId, likedMusic } from '../library/liked';
import { useContextMenu } from '../menu/context';
import { usePlaylistPrompts } from '../playlists/context';
import { editableOf } from '../playlists/editable';
import { sidebar } from '../library/source';
import type { PlaylistEdits } from '../playlists/edits';
import { removable } from '../playlists/ownership';
import { useSidebarPlaylists, type SidebarStore } from '../playlists/useSidebarPlaylists';
import { usePickedKey } from '../usePickedKey';
import { t } from '../i18n';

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
  const { removeList, dropSongs, ownership } = usePlaylistPrompts();
  const page = pageOf(item);
  const browseId = page?.browseId ?? null;
  const deletable = browseId !== null && removable(browseId);
  function askToRemove(): void {
    if (browseId === null || !removable(browseId)) return;
    removeList({ browseId, playlistId: browseId.replace(/^VL/, ''), title: item.title }, 'key');
  }
  // As a list keeps what was clicked in it: Delete is meant for the row until another press.
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    if (!picked) return;
    function drop(): void {
      setPicked(false);
    }
    window.addEventListener('pointerdown', drop);
    return () => {
      window.removeEventListener('pointerdown', drop);
    };
  }, [picked]);
  usePickedKey('Delete', picked && deletable, askToRemove);
  // Songs can be dropped on the liked songs and on lists that may be one's own.
  const takes =
    browseId !== null &&
    (browseId === likedBrowseId ||
      (editableOf([item]).length > 0 && ownership.of(browseId) !== false));
  const drop = useDropTarget(
    (kinds) => takes && kinds.includes(DRAG.songs),
    ({ videoIds }) => {
      if (browseId === null) return;
      const playlistId = browseId.replace(/^VL/, '');
      dropSongs({ browseId, playlistId, title: item.title }, videoIds);
    },
  );
  if (page === null) return null;
  const liked = isLiked(item);
  const subtitle = item.subtitle ?? null;
  const thumbnail = item.thumbnail ?? null;
  return (
    <li data-over={drop.over || undefined} {...drop.handlers}>
      <button
        type="button"
        className="playlist-row"
        title={item.title}
        aria-current={page.browseId === selected ? 'page' : undefined}
        onClick={() => {
          setPicked(true);
          onOpen(page, item.title);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Delete' || event.repeat) return;
          event.preventDefault();
          askToRemove();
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
              {t('Створено автоматично')}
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
      <div className="skeleton" role="status" aria-label={t('Завантаження плейлистів')}>
        {[0, 1, 2].map((row) => (
          <span key={row} className="bone bone-row-thin" aria-hidden />
        ))}
      </div>
    );
  }
  if (state.status === 'failed') {
    return (
      <div className="card" role="alert">
        <p>{t('Не вдалося завантажити плейлисти')}</p>
        <button
          type="button"
          className="pill"
          onClick={() => {
            store.reload(sidebar);
          }}
        >
          {t('Повторити')}
        </button>
      </div>
    );
  }
  const items = [likedMusic(state.data), ...state.data.filter((item) => !isLiked(item))];
  return (
    <ul className="playlists" aria-label={t('Плейлисти')}>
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
