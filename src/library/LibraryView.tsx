import { History, Play, Plus, Shuffle } from 'lucide-react';
import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactElement,
} from 'react';

import { commands, type Item, type LibraryPage, type LibrarySection } from '../bindings';
import type { PageStore } from '../catalog/pageStore';
import { CardGrid, RowList } from '../catalog/ShelfView';
import { LoadError, MoreFooter, Skeleton } from '../catalog/states';
import { useOptionalPage, usePage } from '../catalog/usePage';
import { FilterField } from '../entity/FilterField';
import { matches } from '../entity/filter';
import { TrackList } from '../entity/TrackList';
import { usePlayerStore } from '../player/context';
import { requestOfWatch } from '../player/items';
import { usePlaylistPrompts } from '../playlists/context';
import { useStored } from '../useStored';
import { isLiked, likedBrowseId, likedMusic, likedPlaylistId, likedTitle } from './liked';
import { stillListed } from './listed';
import { localOrders, ordered, reorder } from './order';
import { isLibrarySection, librarySectionInfo, librarySections } from './sections';
import type { LibraryRequest } from './source';
import { t } from '../i18n';

type Store = PageStore<LibraryRequest, LibraryPage>;

function Tabs({
  section,
  onSection,
}: {
  readonly section: LibrarySection;
  readonly onSection: (section: LibrarySection) => void;
}): ReactElement {
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.ctrlKey || event.altKey) return;
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const count = librarySections.length;
    const next = librarySections[(librarySections.indexOf(section) + step + count) % count];
    if (next === undefined) return;
    onSection(next);
    event.currentTarget.querySelector<HTMLElement>(`#library-tab-${next}`)?.focus();
  }
  return (
    <div
      className="tabs library-tabs"
      role="tablist"
      aria-label={t('Бібліотека')}
      onKeyDown={onKeyDown}
    >
      {librarySections.map((each) => (
        <button
          key={each}
          id={`library-tab-${each}`}
          type="button"
          role="tab"
          aria-selected={each === section}
          aria-controls="library-panel"
          tabIndex={each === section ? 0 : -1}
          onClick={() => {
            onSection(each);
          }}
        >
          {librarySectionInfo[each].title}
        </button>
      ))}
    </div>
  );
}

function SortSelect({
  data,
  chosen,
  onChoose,
}: {
  readonly data: LibraryPage;
  readonly chosen: string | null;
  readonly onChoose: (chosen: string) => void;
}): ReactElement {
  const site = data.sorts.length > 0;
  const options = site
    ? data.sorts.map((sort) => ({ value: sort.title, title: sort.title }))
    : localOrders;
  const fallback = site ? data.sorts.find((sort) => sort.selected)?.title : 'default';
  const value = options.some((option) => option.value === chosen) ? chosen : fallback;
  return (
    <label className="country">
      {t('Сортувати')}
      <select
        value={value ?? ''}
        onChange={(event) => {
          onChoose(event.target.value);
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.title}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Plays all the liked songs, in order or shuffled. */
function SongActions(): ReactElement {
  const store = usePlayerStore();
  const chosen = { title: likedTitle, subtitle: null, artwork: null };
  function play(): void {
    store.start({ kind: 'list', playlistId: likedPlaylistId, params: null }, chosen);
  }
  function shuffle(): void {
    const failed = (): void => {
      store.notify(t('Не вдалося перемішати'));
    };
    // The page of the list knows how the site asks for it shuffled.
    commands.entity({ browseId: likedBrowseId, params: null }).then((reply) => {
      if (reply.kind !== 'loaded' || reply.entity.kind !== 'playlist') {
        failed();
        return;
      }
      const { header } = reply.entity;
      const request = requestOfWatch(header.shuffle) ?? requestOfWatch(header.play);
      if (request === null) failed();
      else store.start(request, chosen);
    }, failed);
  }
  return (
    <div className="entity-actions">
      <button type="button" className="pill prominent" onClick={play}>
        <Play aria-hidden />
        {t('Відтворити')}
      </button>
      <button type="button" className="pill" onClick={shuffle}>
        <Shuffle aria-hidden />
        {t('Перемішати')}
      </button>
    </div>
  );
}

function Contents({
  section,
  items,
  filter,
  complete,
}: {
  readonly section: LibrarySection;
  readonly items: readonly Item[];
  readonly filter: string;
  /** Whether there is nothing more to fetch. */
  readonly complete: boolean;
}): ReactElement {
  const { saves, deletions } = usePlaylistPrompts();
  const kept = useSyncExternalStore(saves.subscribe, saves.snapshot);
  const deleted = useSyncExternalStore(deletions.subscribe, deletions.snapshot);
  const listed = stillListed(items, kept, deleted);
  // The liked songs stay first among the playlists, whatever the order.
  const all =
    section === 'playlists'
      ? [likedMusic(listed), ...listed.filter((item) => !isLiked(item))]
      : listed;
  const shown = all.filter((item) => matches(item, filter));
  const nothing = shown.length === 0 && complete;
  const empty = all.length === 0 ? librarySectionInfo[section].empty : t('Нічого не знайдено');
  return (
    <>
      {section === 'songs' && items.length > 0 && <SongActions />}
      {section === 'songs' ? (
        <TrackList items={items} density="detailed" art filter={filter} />
      ) : section === 'artists' || section === 'subscriptions' ? (
        <RowList items={shown} density="detailed" />
      ) : (
        <CardGrid
          items={shown}
          lead={section === 'playlists' && filter.trim() === '' ? <NewPlaylistCard /> : null}
        />
      )}
      {nothing && <p className="empty-note">{empty}</p>}
    </>
  );
}

function Part({
  store,
  section,
}: {
  readonly store: Store;
  readonly section: LibrarySection;
}): ReactElement {
  const [chosen, choose] = useStored(`librarySort.${section}`, (value) => value !== '');
  const [filter, setFilter] = useState('');
  // The site's own order also says which other orders there are.
  const first = usePage(store, { section, sort: null });
  const picked = first.status === 'loaded' ? reorder(first.data.sorts, chosen) : null;
  const token = picked?.token ?? null;
  const request = useMemo<LibraryRequest>(() => ({ section, sort: token }), [section, token]);
  const reordered = useOptionalPage(store, picked === null ? null : request);
  const page = reordered ?? first;
  const next = page.status === 'loaded' ? page.next : null;
  // A filter looks through the whole list, so the rest of it is fetched.
  const fetchAll =
    filter.trim() !== '' && next !== null && page.status === 'loaded' && page.more === 'idle';
  useEffect(() => {
    if (fetchAll) store.loadMore(request);
  }, [fetchAll, store, request, next]);

  return (
    <div className="library-part" id="library-panel" role="tabpanel">
      <div className="library-tools">
        <FilterField value={filter} onChange={setFilter} />
        {first.status === 'loaded' && (
          <SortSelect data={first.data} chosen={chosen} onChoose={choose} />
        )}
      </div>
      {page.status === 'loading' && <Skeleton />}
      {page.status === 'failed' && (
        <LoadError
          title={t('Не вдалося завантажити бібліотеку')}
          reason={page.reason}
          onRetry={() => {
            store.reload(request);
          }}
        />
      )}
      {page.status === 'loaded' && (
        <>
          <Contents
            section={section}
            items={
              first.status === 'loaded' && first.data.sorts.length > 0
                ? page.data.items
                : ordered(page.data.items, chosen)
            }
            filter={filter}
            complete={page.next === null}
          />
          <MoreFooter
            next={page.next}
            state={page.more}
            onMore={() => {
              store.loadMore(request);
            }}
          />
        </>
      )}
    </div>
  );
}

/** The first card among the playlists. */
function NewPlaylistCard(): ReactElement {
  const prompts = usePlaylistPrompts();
  return (
    <li className="card-item new-card">
      <button
        type="button"
        onClick={() => {
          prompts.create([]);
        }}
      >
        <span className="new-card-art">
          <Plus aria-hidden />
        </span>
        <span className="title">{t('Новий плейлист')}</span>
      </button>
    </li>
  );
}

/** What the signed-in person keeps: playlists, songs, albums and artists. */
export function LibraryView({
  store,
  onHistory,
}: {
  readonly store: Store;
  readonly onHistory: () => void;
}): ReactElement {
  const [stored, setSection] = useStored('librarySection', isLibrarySection);
  const section = isLibrarySection(stored) ? stored : 'playlists';
  return (
    <>
      <div className="page-head">
        <h1>{t('Бібліотека')}</h1>
        <button type="button" className="pill" onClick={onHistory}>
          <History aria-hidden />
          {t('Історія')}
        </button>
      </div>
      <Tabs section={section} onSection={setSection} />
      <Part key={section} store={store} section={section} />
    </>
  );
}
