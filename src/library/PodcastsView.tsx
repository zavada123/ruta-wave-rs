import type { ReactElement } from 'react';

import type { Item, PodcastSection } from '../bindings';
import type { PageState, PageStore } from '../catalog/pageStore';
import { itemKey } from '../catalog/items';
import { CardGrid, RowList } from '../catalog/ShelfView';
import { InlineError, LoadError, MoreFooter, SectionSkeleton } from '../catalog/states';
import { usePage } from '../catalog/usePage';
import { EpisodeRow } from '../entity/EpisodeRow';
import { podcastSections, type PodcastPart } from './podcasts';
import { t } from '../i18n';

type Store = PageStore<PodcastSection, PodcastPart>;

const parts: Readonly<
  Record<
    PodcastSection,
    {
      readonly title: string;
      readonly empty: string;
      readonly shape: 'cards' | 'rows';
      readonly list: (items: Item[]) => ReactElement;
    }
  >
> = {
  shows: {
    title: t('Збережені шоу'),
    empty: t('Тут з’являться подкасти, які ви збережете'),
    shape: 'cards',
    list: (items) => <CardGrid items={items} />,
  },
  episodes: {
    title: t('Епізоди на потім'),
    empty: t('Тут з’являться епізоди, які ви збережете на потім'),
    shape: 'rows',
    list: (items) => (
      <ul className="rows">
        {items.map((episode, index) => (
          <EpisodeRow key={itemKey(episode, index)} item={episode} />
        ))}
      </ul>
    ),
  },
  channels: {
    title: t('Канали'),
    empty: t('Тут з’являться канали, на які ви підписані'),
    shape: 'rows',
    list: (items) => <RowList items={items} density="detailed" />,
  },
};

function Part({
  store,
  section,
  page,
}: {
  readonly store: Store;
  readonly section: PodcastSection;
  readonly page: PageState<PodcastPart>;
}): ReactElement {
  const { title, empty, shape, list } = parts[section];
  const heading = `podcasts-${section}`;
  return (
    <section aria-labelledby={heading}>
      <h2 id={heading}>{title}</h2>
      {page.status === 'loading' && <SectionSkeleton shape={shape} />}
      {page.status === 'failed' && (
        <InlineError
          onRetry={() => {
            store.reload(section);
          }}
        />
      )}
      {page.status === 'loaded' && (
        <>
          {page.data.items.length > 0 && list(page.data.items)}
          {page.data.items.length === 0 && page.next === null && (
            <p className="empty-note">{empty}</p>
          )}
          <MoreFooter
            next={page.next}
            state={page.more}
            onMore={() => {
              store.loadMore(section);
            }}
          />
        </>
      )}
    </section>
  );
}

/** Saved shows, the episodes set aside and the channels subscribed to. */
export function PodcastsView({ store }: { readonly store: Store }): ReactElement {
  const shows = usePage(store, 'shows');
  const episodes = usePage(store, 'episodes');
  const channels = usePage(store, 'channels');
  const pages = { shows, episodes, channels };
  // One part failing leaves the others; only all of them failing takes the page.
  const failed =
    shows.status === 'failed' && episodes.status === 'failed' && channels.status === 'failed'
      ? shows.reason
      : null;
  return (
    <>
      <h1>{t('Подкасти')}</h1>
      {failed === null ? (
        <div className="podcasts">
          {podcastSections.map((section) => (
            <Part key={section} store={store} section={section} page={pages[section]} />
          ))}
        </div>
      ) : (
        <LoadError
          title={t('Не вдалося завантажити ваші подкасти')}
          reason={failed}
          onRetry={() => {
            for (const section of podcastSections) store.reload(section);
          }}
        />
      )}
    </>
  );
}
