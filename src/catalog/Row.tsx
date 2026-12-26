import type { ReactElement } from 'react';

import type { Item, Rank, Trend } from '../bindings';
import { playRequestOf } from '../player/items';
import { PlayButton, PlayMark, useIndicator } from '../player/PlayMark';
import { Artwork, Explicit } from './Artwork';
import { byline, type RowDensity } from './items';

const trends: Readonly<Record<Trend, { readonly mark: string; readonly label: string }>> = {
  up: { mark: '▲', label: 'Піднялася' },
  down: { mark: '▼', label: 'Опустилася' },
  same: { mark: '–', label: 'Без змін' },
};

function RankColumn({ rank }: { readonly rank: Rank }): ReactElement {
  const trend = rank.trend ?? null;
  return (
    <span className="rank">
      {rank.position}
      {trend !== null && (
        <span
          className="trend"
          data-trend={trend}
          role="img"
          aria-label={trends[trend].label}
          title={trends[trend].label}
        >
          {trends[trend].mark}
        </span>
      )}
    </span>
  );
}

export function Row({
  item,
  density,
}: {
  readonly item: Item;
  readonly density: RowDensity;
}): ReactElement {
  const rank = item.rank ?? null;
  const line = byline(item, density);
  const album = item.album?.name ?? null;
  const duration = item.duration ?? null;
  const state = useIndicator(item);
  const playable = playRequestOf(item) !== null;
  return (
    <li className="track" data-density={rank === null ? density : 'numbered'}>
      {rank !== null && <RankColumn rank={rank} />}
      <Artwork src={item.thumbnail ?? null} round={item.target.kind === 'artist'}>
        {playable && <PlayMark state={state} />}
      </Artwork>
      <span className="track-text">
        <span className="title-line">
          <span className="title" title={item.title}>
            {item.title}
          </span>
          {item.explicit && <Explicit />}
        </span>
        {line !== null && <span className="track-byline">{line}</span>}
      </span>
      {density === 'detailed' && <span className="track-album">{album}</span>}
      {duration !== null && <span className="track-duration">{duration}</span>}
      {playable && <PlayButton item={item} place="cover" state={state} />}
    </li>
  );
}
