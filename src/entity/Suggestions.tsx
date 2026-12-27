import type { ReactElement } from 'react';

import type { BrowseTarget, Item, Shelf } from '../bindings';
import type { PageStore } from '../catalog/pageStore';
import { usePlaylistPrompts } from '../playlists/context';
import type { EntityData } from './source';
import { TrackList } from './TrackList';
import { t } from '../i18n';

type Store = PageStore<BrowseTarget, EntityData>;

/** Songs the site offers for one's own playlist, each with a button that puts it there. */
export function Suggestions({
  store,
  target,
  shelf,
}: {
  readonly store: Store;
  readonly target: BrowseTarget;
  readonly shelf: Shelf;
}): ReactElement {
  const { append } = usePlaylistPrompts();
  function add(item: Item): void {
    if (item.target.kind !== 'song') return;
    const { videoId } = item.target;
    append(target.browseId.replace(/^VL/, ''), videoId, (setVideoId) => {
      const other = ({ target: at }: Item): boolean => at.kind !== 'song' || at.videoId !== videoId;
      store.update(target, ({ entity, related }) => ({
        entity:
          entity.kind === 'playlist' && setVideoId !== null
            ? { ...entity, tracks: [...entity.tracks, { ...item, setVideoId }] }
            : entity,
        related: related
          .map((each) => ({ ...each, items: each.items.filter(other) }))
          .filter((each) => each.items.length > 0),
      }));
    });
  }
  return (
    <section className="suggestions-shelf" aria-label={t('Пропозиції')}>
      <h2>{t('Пропозиції')}</h2>
      <TrackList
        items={shelf.items}
        density="detailed"
        art
        filter=""
        action={(item) => (
          <button
            type="button"
            className="pill row-action row-add"
            aria-label={t('Додати: {title}', { title: item.title })}
            onClick={() => {
              add(item);
            }}
          >
            {t('Додати')}
          </button>
        )}
      />
    </section>
  );
}
