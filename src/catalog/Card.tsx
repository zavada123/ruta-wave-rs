import type { ReactElement } from 'react';

import type { Item } from '../bindings';
import { playRequestOf } from '../player/items';
import { PlayButton, PlayMark, useIndicator } from '../player/PlayMark';
import { Artwork, Explicit } from './Artwork';

export function Card({ item }: { readonly item: Item }): ReactElement {
  const artist = item.target.kind === 'artist';
  const track = item.target.kind === 'song' || item.target.kind === 'episode';
  const list = !track && playRequestOf(item) !== null;
  const state = useIndicator(item);
  const subtitle = item.subtitle ?? null;
  return (
    <li className="card-item" data-artist={artist} data-track={track}>
      <Artwork src={item.thumbnail ?? null} round={artist}>
        {(track || state !== 'idle') && <PlayMark state={state} />}
        {list && <PlayButton item={item} place="corner" state={state} />}
      </Artwork>
      <span className="title-line">
        <span className="title" title={item.title}>
          {item.title}
        </span>
        {item.explicit && <Explicit />}
      </span>
      {subtitle !== null && <span className="card-subtitle">{subtitle}</span>}
      {track && <PlayButton item={item} place="cover" state={state} />}
    </li>
  );
}
