import type { ReactElement } from 'react';

import type { BrowseTarget, Page } from '../bindings';
import { ChipRow } from './ChipRow';
import {
  canOpen,
  chartsPage,
  explorePage,
  homePage,
  moodPage,
  moodsPage,
  newReleasesPage,
} from './items';
import type { PageStore } from './pageStore';
import { ShelfView } from './ShelfView';
import type { BrowseRequest } from './sources';
import { Empty, LoadError, MoreFooter, Skeleton } from './states';
import { usePage } from './usePage';

interface Words {
  readonly error: string;
  readonly empty: string;
  readonly hint: string;
}

function words(browseId: string): Words {
  switch (browseId) {
    case homePage:
      return {
        error: 'Не вдалося завантажити головну',
        empty: 'Ваша головна сторінка порожня',
        hint: 'Увімкніть кілька пісень, і тут з’являться рекомендації.',
      };
    case explorePage:
      return {
        error: 'Не вдалося завантажити огляд',
        empty: 'Наразі нічого переглядати',
        hint: 'Тут з’являтимуться новинки, чарти й настрої. Спробуйте пізніше.',
      };
    case chartsPage:
      return {
        error: 'Не вдалося завантажити чарти',
        empty: 'Для цієї країни немає чартів',
        hint: 'Виберіть іншу країну вгорі.',
      };
    case newReleasesPage:
      return {
        error: 'Не вдалося завантажити нові релізи',
        empty: 'Наразі немає новинок',
        hint: 'Нові альбоми й сингли з’являтимуться тут, щойно вийдуть.',
      };
    case moodsPage:
    case moodPage:
      return {
        error:
          browseId === moodsPage
            ? 'Не вдалося завантажити настрої та жанри'
            : 'Не вдалося завантажити категорію',
        empty: 'У цій категорії поки нічого немає',
        hint: 'Тут з’являться добірки для цього настрою.',
      };
    default:
      return {
        error: 'Не вдалося завантажити сторінку',
        empty: 'Більше тут нічого немає',
        hint: 'У цьому списку поки немає елементів.',
      };
  }
}

function CountryPicker({
  page,
  onCountry,
}: {
  readonly page: Page;
  readonly onCountry: (code: string) => void;
}): ReactElement | null {
  if (page.countries.length === 0) return null;
  return (
    <label className="country">
      Країна
      <select
        value={page.country ?? ''}
        onChange={(event) => {
          onCountry(event.target.value);
        }}
      >
        {page.countries.map(({ code, name }) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

export interface BrowseActions {
  readonly onOpen: (target: BrowseTarget, title: string) => void;
  /** A filter of the home page was pressed; `null` takes the filter off. */
  readonly onChip: (params: string | null) => void;
  readonly onCountry: (code: string) => void;
}

interface Props extends BrowseActions {
  readonly store: PageStore<BrowseRequest, Page>;
  readonly request: BrowseRequest;
  /** Used when the page does not name itself. */
  readonly title: string | null;
}

export function BrowseView({
  store,
  request,
  title,
  onOpen,
  onChip,
  onCountry,
}: Props): ReactElement {
  const state = usePage(store, request);
  const text = words(request.target.browseId);
  const heading = (state.status === 'loaded' ? state.data.title : null) ?? title;

  return (
    <>
      {heading !== null && <h1>{heading}</h1>}
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'failed' && (
        <LoadError
          title={text.error}
          reason={state.reason}
          onRetry={() => {
            store.reload(request);
          }}
        />
      )}
      {state.status === 'loaded' && (
        <>
          <CountryPicker page={state.data} onCountry={onCountry} />
          {state.data.chips.length > 0 && (
            <ChipRow
              chips={state.data.chips.map((chip) => ({
                title: chip.title,
                selected: chip.selected,
                onSelect: () => {
                  onChip(chip.selected ? null : (chip.page.params ?? null));
                },
              }))}
            />
          )}
          {state.data.shelves.length === 0 ? (
            <Empty title={text.empty} message={text.hint} />
          ) : (
            state.data.shelves.map((shelf, index) => {
              const more = shelf.more ?? null;
              return (
                <ShelfView
                  key={`${String(index)}-${shelf.title ?? ''}`}
                  shelf={shelf}
                  onMore={
                    more !== null && canOpen(more)
                      ? () => {
                          onOpen(more, shelf.title ?? '');
                        }
                      : null
                  }
                  onOpen={onOpen}
                />
              );
            })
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
