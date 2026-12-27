import { Check } from 'lucide-react';
import type { ReactElement } from 'react';

import type { Item } from '../bindings';
import { Artwork } from '../catalog/Artwork';
import { useContextMenu } from '../menu/context';
import { MoreButton } from '../menu/MoreButton';
import { PlayButton, PlayMark, useIndicator } from '../player/PlayMark';
import { t } from '../i18n';

/** How much of an episode has been heard. The bar below says where the playing one is. */
function Heard({ percent }: { readonly percent: number }): ReactElement | null {
  if (percent >= 100) {
    return (
      <span className="heard">
        <Check aria-hidden />
        {t('Прослухано')}
      </span>
    );
  }
  if (percent === 0) return null;
  return (
    <progress
      className="heard-part"
      max={100}
      value={percent}
      aria-label={t('Прослухано {percent}%', { percent })}
    />
  );
}

/** One click plays an episode. */
export function EpisodeRow({ item }: { readonly item: Item }): ReactElement {
  const state = useIndicator(item);
  const openMenu = useContextMenu();
  const subject = { item, place: 'plain' } as const;
  const subtitle = item.subtitle ?? null;
  const description = item.description ?? null;
  const duration = item.duration ?? null;
  const current = state === 'playing' || state === 'paused';
  return (
    <li
      className="track episode"
      data-unavailable={!item.available}
      data-selected={current}
      onContextMenu={(event) => {
        openMenu(subject, event);
      }}
    >
      <Artwork src={item.thumbnail ?? null} round={false}>
        {item.available && <PlayMark state={state} />}
      </Artwork>
      <span className="track-text">
        <span className="title" title={item.title}>
          {item.title}
        </span>
        {subtitle !== null && <span className="track-byline">{subtitle}</span>}
        {description !== null && <span className="episode-description">{description}</span>}
        {!current && <Heard percent={item.played ?? 0} />}
      </span>
      {duration !== null && <span className="track-duration">{duration}</span>}
      {item.available && <PlayButton item={item} place="cover" state={state} />}
      <MoreButton subject={subject} className="row-more" />
    </li>
  );
}
