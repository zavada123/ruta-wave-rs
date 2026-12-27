import type { ReactElement } from 'react';

import type { BrowseTarget } from '../bindings';
import { useOpen } from '../catalog/open';
import { ShelfView } from '../catalog/ShelfView';
import { LoadError } from '../catalog/states';
import { usePage } from '../catalog/usePage';
import { ExpandableText } from '../entity/ExpandableText';
import { PanelSkeleton } from './Panel';
import type { TrackStores } from './tracks';
import { t } from '../i18n';

export function RelatedTab({
  target,
  stores,
}: {
  readonly target: BrowseTarget;
  readonly stores: TrackStores;
}): ReactElement {
  const state = usePage(stores.related, target);
  const open = useOpen();
  const retry = (): void => {
    stores.related.reload(target);
  };
  if (state.status === 'loading') return <PanelSkeleton />;
  if (state.status === 'failed') {
    return (
      <LoadError title={t('Не вдалося завантажити схоже')} reason={state.reason} onRetry={retry} />
    );
  }
  const { shelves } = state.data;
  const about = state.data.about ?? null;
  // The site at times answers that there is nothing where there is, so it can be asked again.
  if (shelves.length === 0 && about === null) {
    return (
      <div className="guest">
        <h2>{t('Для цього треку немає схожого')}</h2>
        <button type="button" className="pill prominent" onClick={retry}>
          {t('Повторити')}
        </button>
      </div>
    );
  }
  return (
    <div className="related" key={target.browseId}>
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
      {about !== null && (
        <section className="shelf" aria-label={about.title ?? t('Про виконавця')}>
          <div className="shelf-header">
            <h2>{about.title ?? t('Про виконавця')}</h2>
          </div>
          <ExpandableText text={about.text} />
        </section>
      )}
    </div>
  );
}
