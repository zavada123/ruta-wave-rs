import { Radio, Shuffle } from 'lucide-react';
import type { ReactElement } from 'react';

import type { ArtistPage, BrowseTarget, Watch } from '../bindings';
import { useOpen } from '../catalog/open';
import { ShelfView } from '../catalog/ShelfView';
import { usePlayerStore } from '../player/context';
import { requestOfWatch } from '../player/items';
import { CopyLink } from './actions';
import { ExpandableText } from './ExpandableText';
import { FollowButton } from './FollowButton';
import { shareUrl } from './links';
import { t } from '../i18n';

interface Props {
  readonly artist: ArtistPage;
  readonly target: BrowseTarget;
}

export function ArtistView({ artist, target }: Props): ReactElement {
  const store = usePlayerStore();
  const open = useOpen();
  const share = shareUrl(target, { kind: 'artist', artist });
  const description = artist.description ?? null;
  const views = artist.views ?? null;
  const subscribers = artist.subscribers ?? null;
  const picture = artist.thumbnail ?? null;

  function button(
    label: string,
    watch: Watch | null | undefined,
    icon: ReactElement,
    main: boolean,
  ) {
    const request = requestOfWatch(watch);
    if (request === null) return null;
    return (
      <button
        type="button"
        className={main ? 'pill prominent' : 'pill'}
        onClick={() => {
          store.start(request, { title: artist.name, subtitle: null, artwork: picture });
        }}
      >
        {icon}
        {label}
      </button>
    );
  }

  return (
    <>
      <div className="hero">
        {picture !== null && (
          <img src={picture} alt="" referrerPolicy="no-referrer" draggable={false} />
        )}
        <h1>{artist.name}</h1>
      </div>
      <div className="entity-actions">
        {button(t('Перемішати'), artist.shuffle, <Shuffle aria-hidden />, true)}
        {button(t('Радіо'), artist.radio, <Radio aria-hidden />, false)}
        {artist.subscription && <FollowButton subscription={artist.subscription} />}
        {subscribers !== null && <span className="entity-line">{subscribers}</span>}
        {share !== null && <CopyLink url={share} />}
      </div>
      {artist.shelves.length === 0 && (
        <p className="empty-note">{t('Від цього виконавця поки нічого немає')}</p>
      )}
      {artist.shelves.map((shelf, index) => {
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
      {(description !== null || views !== null) && (
        <section className="shelf" aria-label={t('Про виконавця')}>
          <div className="shelf-header">
            <h2>{t('Про виконавця')}</h2>
          </div>
          {description !== null && <ExpandableText text={description} />}
          {views !== null && <p className="entity-line">{views}</p>}
        </section>
      )}
    </>
  );
}
