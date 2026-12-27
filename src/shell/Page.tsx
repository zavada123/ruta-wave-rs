import type { ReactElement } from 'react';

import type {
  BrowseTarget,
  LibraryPage,
  Page as Catalogue,
  PodcastSection,
  SearchPage,
} from '../bindings';
import { BrowseView, type BrowseActions } from '../catalog/BrowseView';
import { chartsPage, entityKindOf, explorePage, homePage } from '../catalog/items';
import type { PageStore } from '../catalog/pageStore';
import { SearchView } from '../catalog/SearchView';
import type { BrowseRequest, SearchRequest } from '../catalog/sources';
import { Skeleton } from '../catalog/states';
import { EntityView } from '../entity/EntityView';
import type { EntityData } from '../entity/source';
import type { HistoryStore } from '../library/history';
import { HistoryView } from '../library/HistoryView';
import { LibraryView } from '../library/LibraryView';
import type { PodcastPart } from '../library/podcasts';
import { PodcastsView } from '../library/PodcastsView';
import type { LibraryRequest } from '../library/source';
import type { Route } from '../navigation';
import { sectionInfo, type Section } from '../sections';
import { t } from '../i18n';

interface Props extends BrowseActions {
  readonly section: Section;
  readonly route: Route | null;
  /** `false` until it is known whether someone is signed in. */
  readonly ready: boolean;
  readonly signedIn: boolean;
  readonly pages: PageStore<BrowseRequest, Catalogue>;
  readonly searches: PageStore<SearchRequest, SearchPage>;
  readonly entities: PageStore<BrowseTarget, EntityData>;
  readonly libraries: PageStore<LibraryRequest, LibraryPage>;
  readonly history: HistoryStore;
  readonly podcasts: PageStore<PodcastSection, PodcastPart>;
  readonly onHistory: () => void;
  readonly onBack: () => void;
  readonly homeFilter: string | null;
  readonly country: string | null;
  readonly onFilter: (params: string | null) => void;
  readonly onSearch: (query: string, filter: string | null) => void;
  readonly onSignIn: () => void;
}

function GuestScreen({
  message,
  onSignIn,
}: {
  readonly message: string;
  readonly onSignIn: () => void;
}): ReactElement {
  return (
    <div className="guest">
      <h1>{t('Насолоджуйтеся улюбленою музикою')}</h1>
      <p>{message}</p>
      <button type="button" className="pill" onClick={onSignIn}>
        {t('Увійти')}
      </button>
    </div>
  );
}

function target(browseId: string, params: string | null = null): BrowseTarget {
  return { browseId, params };
}

export function Page(props: Props): ReactElement {
  const { section, route, ready, signedIn, onSignIn } = props;
  const { title } = sectionInfo[section];

  function browse(page: BrowseTarget, name: string | null): ReactElement {
    return (
      <BrowseView
        store={props.pages}
        request={{ target: page, country: page.browseId === chartsPage ? props.country : null }}
        title={name}
        onChip={props.onChip}
        onCountry={props.onCountry}
      />
    );
  }

  const heading = <h1 className="hidden-title">{title}</h1>;
  const guestOnly = section === 'library' || section === 'podcasts';
  if (!ready && !(guestOnly && route === null)) return <Skeleton />;

  if (route !== null) {
    const kind = route.kind === 'browse' ? entityKindOf(route.target) : null;
    if (route.kind === 'browse' && kind !== null) {
      return (
        <EntityView
          key={route.target.browseId}
          store={props.entities}
          target={route.target}
          kind={kind}
          onBack={props.onBack}
        />
      );
    }
    if (route.kind === 'history') {
      return signedIn ? (
        <HistoryView store={props.history} />
      ) : (
        <GuestScreen
          message={t('Увійдіть, щоб бачити історію прослуховування.')}
          onSignIn={onSignIn}
        />
      );
    }
    return route.kind === 'search' ? (
      <SearchView
        store={props.searches}
        request={{ query: route.query, filter: route.filter }}
        onFilter={props.onFilter}
        onSearch={props.onSearch}
      />
    ) : (
      browse(route.target, route.title)
    );
  }

  switch (section) {
    case 'home':
      return (
        <>
          {heading}
          {browse(target(homePage, props.homeFilter), null)}
        </>
      );
    case 'explore':
      return (
        <>
          {heading}
          {browse(target(explorePage), null)}
        </>
      );
    case 'library':
    case 'podcasts':
      if (!signedIn) {
        return (
          <GuestScreen
            message={
              section === 'library'
                ? t('Увійдіть, щоб бачити плейлисти, пісні, альбоми та виконавців в одному місці.')
                : t('Увійдіть, щоб бачити збережені подкасти та епізоди на потім.')
            }
            onSignIn={onSignIn}
          />
        );
      }
      return section === 'library' ? (
        <LibraryView store={props.libraries} onHistory={props.onHistory} />
      ) : (
        <PodcastsView store={props.podcasts} />
      );
  }
}
