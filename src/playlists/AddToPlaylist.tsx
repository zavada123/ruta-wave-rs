import { Plus } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';

import type { MenuAnchor } from '../menu/context';
import { placeAt } from '../menu/place';
import { sidebar } from '../library/source';
import { editableOf, type EditablePlaylist } from './editable';
import type { PlaylistEdits } from './edits';
import { useSidebarPlaylists, type SidebarStore } from './useSidebarPlaylists';
import { t, language } from '../i18n';

/** The account's playlists with a search field, where a menu was. */
export function AddToPlaylist({
  store,
  edits,
  at,
  onPick,
  onNew,
  onClose,
}: {
  readonly store: SidebarStore;
  readonly edits: PlaylistEdits;
  readonly at: MenuAnchor;
  readonly onPick: (playlist: EditablePlaylist) => void;
  readonly onNew: () => void;
  readonly onClose: () => void;
}): ReactElement {
  const state = useSidebarPlaylists(store, edits);
  const [query, setQuery] = useState('');
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    element.showPopover();
    placeAt(element, at);
    element.querySelector('input')?.focus();
  }, [at]);

  useEffect(() => {
    function outside(event: Event): void {
      const target = event.target;
      if (target instanceof Node && box.current?.contains(target) !== true) onClose();
    }
    function onKey(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return;
      // Esc closes this and nothing under it.
      event.preventDefault();
      event.stopImmediatePropagation();
      at.opener?.focus();
      onClose();
    }
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onClose);
    };
  }, [at, onClose]);

  const wanted = query.trim().toLocaleLowerCase(language);
  const shown =
    state.status === 'loaded'
      ? editableOf(state.data).filter((one) =>
          one.title.toLocaleLowerCase(language).includes(wanted),
        )
      : [];

  return (
    <div
      className="menu add-to"
      popover="manual"
      role="dialog"
      aria-label={t('Додати до плейлиста')}
      ref={box}
      onKeyDown={(event) => {
        // These keys are for what is in here, not for the player or the page behind.
        event.stopPropagation();
      }}
      onBlur={(event) => {
        // Tab past the last line leaves it; losing the window does not.
        const to = event.relatedTarget;
        if (to instanceof Node && !event.currentTarget.contains(to)) onClose();
      }}
    >
      <input
        type="search"
        className="field"
        aria-label={t('Пошук плейлистів')}
        placeholder={t('Пошук плейлистів')}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
        }}
      />
      <button type="button" className="add-to-line add-to-new" onClick={onNew}>
        <Plus aria-hidden />
        {t('Новий плейлист…')}
      </button>
      <div className="add-to-list">
        {state.status === 'loading' && <p role="status">{t('Завантаження…')}</p>}
        {state.status === 'failed' && (
          <div role="alert">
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
        )}
        {shown.map((playlist) => (
          <button
            key={playlist.playlistId}
            type="button"
            className="add-to-line"
            title={playlist.title}
            onClick={() => {
              onPick(playlist);
            }}
          >
            {playlist.title}
          </button>
        ))}
        {state.status === 'loaded' && shown.length === 0 && (
          <p>{wanted === '' ? t('Тут з’являтимуться ваші плейлисти.') : t('Нічого не знайдено')}</p>
        )}
      </div>
    </div>
  );
}
