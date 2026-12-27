import type { ReactElement } from 'react';

import type { Page } from '../bindings';
import { ChipRow } from './ChipRow';
import { chartsPage, explorePage, homePage, moodPage, moodsPage, newReleasesPage } from './items';
import { useOpen } from './open';
import type { PageStore } from './pageStore';
import { ShelfView } from './ShelfView';
import type { BrowseRequest } from './sources';
import { Empty, LoadError, MoreFooter, Skeleton } from './states';
import { usePage } from './usePage';
import { t } from '../i18n';

interface Words {
  readonly error: string;
  readonly empty: string;
  readonly hint: string;
}

function words(browseId: string): Words {
  switch (browseId) {
    case homePage:
      return {
        error: t('Не вдалося завантажити головну'),
        empty: t('Ваша головна сторінка порожня'),
        hint: t('Увімкніть кілька пісень, і тут з’являться рекомендації.'),
      };
    case explorePage:
      return {
        error: t('Не вдалося завантажити огляд'),
        empty: t('Наразі нічого переглядати'),
        hint: t('Тут з’являтимуться новинки, чарти й настрої. Спробуйте пізніше.'),
      };
    case chartsPage:
      return {
        error: t('Не вдалося завантажити чарти'),
        empty: t('Для цієї країни немає чартів'),
        hint: t('Виберіть іншу країну вгорі.'),
      };
    case newReleasesPage:
      return {
        error: t('Не вдалося завантажити нові релізи'),
        empty: t('Наразі немає новинок'),
        hint: t('Нові альбоми й сингли з’являтимуться тут, щойно вийдуть.'),
      };
    case moodsPage:
    case moodPage:
      return {
        error:
          browseId === moodsPage
            ? t('Не вдалося завантажити настрої та жанри')
            : t('Не вдалося завантажити категорію'),
        empty: t('У цій категорії поки нічого немає'),
        hint: t('Тут з’являться добірки для цього настрою.'),
      };
    default:
      return {
        error: t('Не вдалося завантажити сторінку'),
        empty: t('Більше тут нічого немає'),
        hint: t('У цьому списку поки немає елементів.'),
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
      {t('Країна')}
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

export function BrowseView({ store, request, title, onChip, onCountry }: Props): ReactElement {
  const state = usePage(store, request);
  const onOpen = useOpen();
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
                    more !== null
                      ? () => {
                          onOpen(more, shelf.title ?? '');
                        }
                      : null
                  }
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
