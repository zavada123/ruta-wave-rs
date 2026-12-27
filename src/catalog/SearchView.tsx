import { useState, type ReactElement } from 'react';

import type {
  Item,
  SearchFilter,
  SearchKind,
  SearchPage,
  SearchSection,
  Subscription,
} from '../bindings';
import { playRequestOf } from '../player/items';
import { PlayButton, PlayMark, useIndicator } from '../player/PlayMark';
import { useContextMenu } from '../menu/context';
import { MoreButton } from '../menu/MoreButton';
import { Artwork, Explicit } from './Artwork';
import { ChipRow } from './ChipRow';
import { LinkedLine } from './Credits';
import { pageOf } from './items';
import { OpenButton } from './OpenButton';
import type { PageStore } from './pageStore';
import { CardGrid, RowList, ShelfView } from './ShelfView';
import type { SearchRequest } from './sources';
import { Empty, LoadError, MoreFooter, Skeleton } from './states';
import { TopActions } from './TopActions';
import { usePage } from './usePage';
import { t } from '../i18n';

const kindTitles: Readonly<Record<SearchKind, string>> = {
  songs: t('Пісні'),
  videos: t('Відео'),
  albums: t('Альбоми'),
  artists: t('Виконавці'),
  playlists: t('Плейлисти'),
  podcasts: t('Подкасти'),
  episodes: t('Епізоди'),
};

function TopResult({
  item,
  subscription,
}: {
  readonly item: Item;
  readonly subscription: Subscription | null;
}): ReactElement {
  const subtitle = item.subtitle ?? null;
  const state = useIndicator(item);
  const playable = playRequestOf(item) !== null;
  const page = pageOf(item);
  const openMenu = useContextMenu();
  const subject = { item, place: 'plain' } as const;
  return (
    <section className="shelf" aria-label={t('Найкращий результат')}>
      <div className="shelf-header">
        <h2>{t('Найкращий результат')}</h2>
      </div>
      <div
        className="top-result"
        onContextMenu={(event) => {
          openMenu(subject, event);
        }}
      >
        <Artwork src={item.thumbnail ?? null} round={item.target.kind === 'artist'}>
          {playable && page === null && <PlayMark state={state} />}
          {playable && page !== null && <PlayButton item={item} place="corner" state={state} />}
        </Artwork>
        <div className="top-text">
          <span className="title-line">
            <span className="top-title">{item.title}</span>
            {item.explicit && <Explicit />}
          </span>
          {subtitle !== null && (
            <p className="card-subtitle">
              <LinkedLine
                line={subtitle}
                credits={[...item.artists, ...(item.album ? [item.album] : [])]}
              />
            </p>
          )}
          <TopActions item={item} subscription={subscription} />
        </div>
        {page !== null ? (
          <OpenButton page={page} title={item.title} />
        ) : (
          playable && <PlayButton item={item} place="cover" state={state} />
        )}
        <MoreButton subject={subject} />
      </div>
    </section>
  );
}

function Section({
  section,
  onFilter,
}: {
  readonly section: SearchSection;
  readonly onFilter: (params: string) => void;
}): ReactElement {
  const more = section.more ?? null;
  const onMore =
    more === null
      ? null
      : () => {
          onFilter(more);
        };
  const title = kindTitles[section.kind];
  switch (section.kind) {
    case 'songs':
    case 'videos':
    case 'episodes':
      return (
        <section className="shelf" aria-label={title}>
          <div className="shelf-header">
            <h2>{title}</h2>
            {onMore !== null && (
              <button type="button" className="pill more" onClick={onMore}>
                {t('Показати всі')}
              </button>
            )}
          </div>
          <RowList items={section.items} density="detailed" />
        </section>
      );
    case 'albums':
    case 'artists':
    case 'playlists':
    case 'podcasts':
      return <ShelfView shelf={{ title, layout: 'cards', items: section.items }} onMore={onMore} />;
  }
}

/** A filtered list: rows when it holds tracks only, cards otherwise. */
function Filtered({ items }: { readonly items: readonly Item[] }): ReactElement {
  const tracks = items.every(
    (item) => item.target.kind === 'song' || item.target.kind === 'episode',
  );
  return tracks ? (
    <RowList items={[...items]} density="detailed" />
  ) : (
    <CardGrid items={[...items]} />
  );
}

function isEmpty({ top, results }: SearchPage): boolean {
  if (top !== null && top !== undefined) return false;
  return results.kind === 'grouped' ? results.sections.length === 0 : results.items.length === 0;
}

interface Props {
  readonly store: PageStore<SearchRequest, SearchPage>;
  readonly request: SearchRequest;
  /** A filter was chosen; `null` for all results. */
  readonly onFilter: (params: string | null) => void;
  readonly onSearch: (query: string, filter: string | null) => void;
}

export function SearchView({ store, request, onFilter, onSearch }: Props): ReactElement {
  const state = usePage(store, request);
  // Kept while another filter loads, so the chips do not jump.
  const [known, setKnown] = useState<{
    readonly query: string;
    readonly filters: readonly SearchFilter[];
  } | null>(null);
  if (state.status === 'loaded' && state.data.filters !== known?.filters) {
    setKnown({ query: request.query, filters: state.data.filters });
  }
  const filters = known?.query === request.query ? known.filters : [];

  return (
    <>
      <h1 className="hidden-title">{t('Пошук: {query}', { query: request.query })}</h1>
      {filters.length > 0 && (
        <ChipRow
          chips={[
            {
              title: t('Усі'),
              selected: request.filter === null,
              onSelect: () => {
                onFilter(null);
              },
            },
            ...filters.map((filter) => ({
              title: filter.title,
              selected: filter.params === request.filter,
              onSelect: () => {
                onFilter(filter.params === request.filter ? null : filter.params);
              },
            })),
          ]}
        />
      )}
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'failed' && (
        <LoadError
          title={t('Не вдалося завантажити результати пошуку')}
          reason={state.reason}
          onRetry={() => {
            store.reload(request);
          }}
        />
      )}
      {state.status === 'loaded' && (
        <>
          <Correction page={state.data} onSearch={onSearch} />
          {isEmpty(state.data) ? (
            <Empty
              title={t('Нічого не знайдено за запитом «{query}»', { query: request.query })}
              message={t('Перевірте правопис або спробуйте інші слова.')}
            />
          ) : (
            <>
              {state.data.top !== null && state.data.top !== undefined && (
                <TopResult
                  item={state.data.top}
                  subscription={state.data.topSubscription ?? null}
                />
              )}
              {state.data.results.kind === 'grouped' ? (
                state.data.results.sections.map((section) => (
                  <Section key={section.kind} section={section} onFilter={onFilter} />
                ))
              ) : (
                <Filtered items={state.data.results.items} />
              )}
            </>
          )}
          <MoreFooter
            next={state.next}
            state={state.more}
            onMore={() => {
              store.loadMore(request);
            }}
          />
        </>
      )}
    </>
  );
}

function Correction({
  page,
  onSearch,
}: {
  readonly page: SearchPage;
  readonly onSearch: (query: string, filter: string | null) => void;
}): ReactElement | null {
  const correction = page.correction ?? null;
  if (correction === null) return null;
  return (
    <div className="correction">
      <p>{t('Показано результати для {query}', { query: correction.corrected })}</p>
      <button
        type="button"
        className="text-button"
        onClick={() => {
          onSearch(correction.original, correction.originalParams ?? null);
        }}
      >
        {t('Шукати натомість {query}', { query: correction.original })}
      </button>
    </div>
  );
}
